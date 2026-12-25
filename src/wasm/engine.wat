(module
  ;; 8 pages = 512 KB contiguous linear memory (zero runtime heap allocations)
  ;; Memory Map:
  ;;   0      .. 10239   : Obstacles (max 512 * 20 bytes: kind:i32, x:f32, y:f32, p1:f32, p2:f32)
  ;;   10240  .. 10431   : POI pads (max 16 * 12 bytes: x:f32, y:f32, radius:f32)
  ;;   12288  .. 14335   : Enemies (max 64 * 32 bytes: x, y, speed, damage, health, state:i32, timer:i32, flags:i32)
  ;;   16384  .. 212991  : Terrain vertex positions output (max 16384 * 3 * f32)
  ;;   229376 .. 425983  : Terrain vertex colors output (linear RGB, max 16384 * 3 * f32)
  (memory (export "memory") 8)

  (global $obstacleCount (mut i32) (i32.const 0))
  (global $poiCount (mut i32) (i32.const 0))
  (global $worldCenter (mut f32) (f32.const 40.0))
  (global $playableRadius (mut f32) (f32.const 36.5))

  (func (export "setObstacleCount") (param $n i32)
    (global.set $obstacleCount (local.get $n))
  )

  (func (export "setPoiCount") (param $n i32)
    (global.set $poiCount (local.get $n))
  )

  (func (export "setWorldParams") (param $center f32) (param $radius f32)
    (global.set $worldCenter (local.get $center))
    (global.set $playableRadius (local.get $radius))
  )

  ;; Fast range-reduced minimax sine approximation (max err < 1e-6)
  (func $fastSin (param $x f32) (result f32)
    (local $k f32)
    (local $r f32)
    (local $r2 f32)
    (local $poly f32)
    ;; k = nearest(x / (2*PI))
    (local.set $k (f32.nearest (f32.mul (local.get $x) (f32.const 0.15915494))))
    ;; r = x - k * (2*PI) in [-PI, PI]
    (local.set $r (f32.sub (local.get $x) (f32.mul (local.get $k) (f32.const 6.2831853))))
    ;; Fold into [-PI/2, PI/2]
    (if (f32.gt (local.get $r) (f32.const 1.5707963))
      (then
        (local.set $r (f32.sub (f32.const 3.1415927) (local.get $r)))
      )
      (else
        (if (f32.lt (local.get $r) (f32.const -1.5707963))
          (then
            (local.set $r (f32.sub (f32.const -3.1415927) (local.get $r)))
          )
        )
      )
    )
    (local.set $r2 (f32.mul (local.get $r) (local.get $r)))
    ;; Horner polynomial: 1 - r2*(1/6 - r2*(1/120 - r2*(1/5040 - r2/362880)))
    (local.set $poly (f32.sub (f32.const 0.0001984127) (f32.mul (local.get $r2) (f32.const 0.0000027557319))))
    (local.set $poly (f32.sub (f32.const 0.008333334) (f32.mul (local.get $r2) (local.get $poly))))
    (local.set $poly (f32.sub (f32.const 0.16666667) (f32.mul (local.get $r2) (local.get $poly))))
    (f32.mul (local.get $r) (f32.sub (f32.const 1.0) (f32.mul (local.get $r2) (local.get $poly))))
  )

  (func $fastCos (param $x f32) (result f32)
    (call $fastSin (f32.add (local.get $x) (f32.const 1.5707963)))
  )

  (func $smoothstep (param $edge0 f32) (param $edge1 f32) (param $x f32) (result f32)
    (local $t f32)
    (local.set $t
      (f32.div
        (f32.sub (local.get $x) (local.get $edge0))
        (f32.sub (local.get $edge1) (local.get $edge0))
      )
    )
    (local.set $t (f32.max (f32.const 0.0) (f32.min (f32.const 1.0) (local.get $t))))
    (f32.mul
      (f32.mul (local.get $t) (local.get $t))
      (f32.sub (f32.const 3.0) (f32.mul (f32.const 2.0) (local.get $t)))
    )
  )

  ;; Shared deterministic rolling valley heightmap
  (func $terrainHeight (export "getTerrainHeight") (param $x f32) (param $y f32) (result f32)
    (local $h1 f32)
    (local $h2 f32)
    (local $h3 f32)
    (local $height f32)
    (local $i i32)
    (local $addr i32)
    (local $px f32)
    (local $py f32)
    (local $pr f32)
    (local $dx f32)
    (local $dy f32)
    (local $dist f32)
    (local $padOuter f32)
    (local $dCenter f32)
    (local $ridgeFactor f32)
    (local $peakNoise f32)
    (local $farRange f32)

    (local.set $h1
      (f32.mul
        (f32.mul
          (call $fastSin (f32.mul (local.get $x) (f32.const 0.085)))
          (call $fastCos (f32.mul (local.get $y) (f32.const 0.075)))
        )
        (f32.const 1.15)
      )
    )
    (local.set $h2
      (f32.mul
        (f32.mul
          (call $fastSin (f32.add (f32.mul (local.get $x) (f32.const 0.16)) (f32.const 1.3)))
          (call $fastSin (f32.add (f32.mul (local.get $y) (f32.const 0.14)) (f32.const 0.7)))
        )
        (f32.const 0.45)
      )
    )
    (local.set $h3
      (f32.mul
        (call $fastCos (f32.mul (f32.add (local.get $x) (local.get $y)) (f32.const 0.055)))
        (f32.const 0.65)
      )
    )
    (local.set $height
      (f32.mul (f32.add (f32.add (local.get $h1) (local.get $h2)) (local.get $h3)) (f32.const 0.85))
    )

    ;; Flatten terrain smoothly around each POI pad
    (local.set $i (i32.const 0))
    (block $poiDone
      (loop $poiLoop
        (br_if $poiDone (i32.ge_u (local.get $i) (global.get $poiCount)))
        (local.set $addr (i32.add (i32.const 10240) (i32.mul (local.get $i) (i32.const 12))))
        (local.set $px (f32.load (local.get $addr)))
        (local.set $py (f32.load (i32.add (local.get $addr) (i32.const 4))))
        (local.set $pr (f32.load (i32.add (local.get $addr) (i32.const 8))))
        (local.set $dx (f32.sub (local.get $x) (local.get $px)))
        (local.set $dy (f32.sub (local.get $y) (local.get $py)))
        (local.set $dist (f32.sqrt (f32.add (f32.mul (local.get $dx) (local.get $dx)) (f32.mul (local.get $dy) (local.get $dy)))))
        (local.set $padOuter (f32.add (local.get $pr) (f32.const 8.5)))
        (if (f32.lt (local.get $dist) (local.get $padOuter))
          (then
            (local.set $height
              (f32.mul
                (local.get $height)
                (call $smoothstep (f32.add (local.get $pr) (f32.const 2.2)) (local.get $padOuter) (local.get $dist))
              )
            )
          )
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $poiLoop)
      )
    )

    ;; Cross-road flattening
    (if
      (i32.or
        (i32.and
          (f32.lt (f32.abs (f32.sub (local.get $x) (f32.const 40.0))) (f32.const 3.2))
          (i32.and (f32.gt (local.get $y) (f32.const 12.0)) (f32.lt (local.get $y) (f32.const 68.0)))
        )
        (i32.and
          (f32.lt (f32.abs (f32.sub (local.get $y) (f32.const 40.0))) (f32.const 3.2))
          (i32.and (f32.gt (local.get $x) (f32.const 13.0)) (f32.lt (local.get $x) (f32.const 67.0)))
        )
      )
      (then
        (local.set $height (f32.mul (local.get $height) (f32.const 0.35)))
      )
    )

    ;; Perimeter mountain ridges
    (local.set $dx (f32.sub (local.get $x) (global.get $worldCenter)))
    (local.set $dy (f32.sub (local.get $y) (global.get $worldCenter)))
    (local.set $dCenter (f32.sqrt (f32.add (f32.mul (local.get $dx) (local.get $dx)) (f32.mul (local.get $dy) (local.get $dy)))))
    (if (f32.gt (local.get $dCenter) (f32.sub (global.get $playableRadius) (f32.const 2.0)))
      (then
        (local.set $ridgeFactor
          (call $smoothstep
            (f32.sub (global.get $playableRadius) (f32.const 2.0))
            (f32.add (global.get $playableRadius) (f32.const 26.0))
            (local.get $dCenter)
          )
        )
        (local.set $peakNoise
          (f32.add
            (f32.add
              (f32.mul
                (f32.abs
                  (call $fastSin
                    (f32.add
                      (f32.mul (local.get $x) (f32.const 0.11))
                      (f32.mul (call $fastCos (f32.mul (local.get $y) (f32.const 0.09))) (f32.const 1.4))
                    )
                  )
                )
                (f32.const 9.0)
              )
              (f32.mul
                (f32.abs
                  (call $fastCos
                    (f32.sub (f32.mul (local.get $y) (f32.const 0.13)) (f32.mul (local.get $x) (f32.const 0.05)))
                  )
                )
                (f32.const 5.5)
              )
            )
            (f32.const 4.0)
          )
        )
        (local.set $farRange
          (f32.mul
            (call $smoothstep (f32.add (global.get $playableRadius) (f32.const 22.0)) (f32.const 115.0) (local.get $dCenter))
            (f32.const 16.0)
          )
        )
        (local.set $height (f32.add (local.get $height) (f32.add (f32.mul (local.get $ridgeFactor) (local.get $peakNoise)) (local.get $farRange))))
      )
    )

    (f32.max (f32.const -0.5) (local.get $height))
  )

  (func $roadFactor (export "getRoadFactor") (param $x f32) (param $y f32) (result f32)
    (local $dx f32)
    (local $dy f32)
    (local $dBase f32)
    (local $road f32)
    (local $d f32)

    (local.set $dx (f32.sub (local.get $x) (f32.const 40.0)))
    (local.set $dy (f32.sub (local.get $y) (f32.const 40.0)))
    (local.set $dBase (f32.sqrt (f32.add (f32.mul (local.get $dx) (local.get $dx)) (f32.mul (local.get $dy) (local.get $dy)))))
    (if (f32.lt (local.get $dBase) (f32.const 5.5))
      (then
        (return (f32.sub (f32.const 1.0) (call $smoothstep (f32.const 4.0) (f32.const 5.5) (local.get $dBase))))
      )
    )

    (local.set $road (f32.const 0.0))
    (if (i32.and (f32.ge (local.get $y) (f32.const 13.0)) (f32.le (local.get $y) (f32.const 67.0)))
      (then
        (local.set $d
          (f32.abs
            (f32.sub
              (local.get $x)
              (f32.add (f32.const 40.0) (f32.mul (call $fastSin (f32.mul (local.get $y) (f32.const 0.08))) (f32.const 1.1)))
            )
          )
        )
        (local.set $road (f32.max (local.get $road) (f32.sub (f32.const 1.0) (call $smoothstep (f32.const 1.1) (f32.const 2.8) (local.get $d)))))
      )
    )
    (if (i32.and (f32.ge (local.get $x) (f32.const 14.0)) (f32.le (local.get $x) (f32.const 66.0)))
      (then
        (local.set $d
          (f32.abs
            (f32.sub
              (local.get $y)
              (f32.add (f32.const 40.0) (f32.mul (call $fastCos (f32.mul (local.get $x) (f32.const 0.08))) (f32.const 1.1)))
            )
          )
        )
        (local.set $road (f32.max (local.get $road) (f32.sub (f32.const 1.0) (call $smoothstep (f32.const 1.1) (f32.const 2.8) (local.get $d)))))
      )
    )
    (local.get $road)
  )

  ;; Contiguous obstacle collision scan (cylinder + AABB) inside linear memory
  (func $hitObstacle (param $x f32) (param $y f32) (param $entityRadius f32) (result i32)
    (local $i i32)
    (local $addr i32)
    (local $kind i32)
    (local $ox f32)
    (local $oy f32)
    (local $p1 f32)
    (local $p2 f32)
    (local $dx f32)
    (local $dy f32)
    (local $r f32)

    (local.set $i (i32.const 0))
    (block $done
      (loop $loop
        (br_if $done (i32.ge_u (local.get $i) (global.get $obstacleCount)))
        (local.set $addr (i32.mul (local.get $i) (i32.const 20)))
        (local.set $kind (i32.load (local.get $addr)))
        (local.set $ox (f32.load (i32.add (local.get $addr) (i32.const 4))))
        (local.set $oy (f32.load (i32.add (local.get $addr) (i32.const 8))))
        (local.set $p1 (f32.load (i32.add (local.get $addr) (i32.const 12))))
        (local.set $dx (f32.sub (local.get $x) (local.get $ox)))
        (local.set $dy (f32.sub (local.get $y) (local.get $oy)))

        (if (i32.eqz (local.get $kind))
          (then
            ;; Cylinder
            (local.set $r (f32.add (local.get $p1) (local.get $entityRadius)))
            (if (f32.lt
                  (f32.add (f32.mul (local.get $dx) (local.get $dx)) (f32.mul (local.get $dy) (local.get $dy)))
                  (f32.mul (local.get $r) (local.get $r))
                )
              (then (return (i32.const 1)))
            )
          )
          (else
            ;; Box
            (local.set $p2 (f32.load (i32.add (local.get $addr) (i32.const 16))))
            (if (i32.and
                  (f32.lt (f32.abs (local.get $dx)) (f32.add (local.get $p1) (local.get $entityRadius)))
                  (f32.lt (f32.abs (local.get $dy)) (f32.add (local.get $p2) (local.get $entityRadius)))
                )
              (then (return (i32.const 1)))
            )
          )
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $loop)
      )
    )
    (i32.const 0)
  )

  (func $checkCollision (export "checkCollision") (param $x f32) (param $y f32) (param $entityRadius f32) (result i32)
    (local $dx f32)
    (local $dy f32)
    (local $limit f32)
    (local.set $dx (f32.sub (local.get $x) (global.get $worldCenter)))
    (local.set $dy (f32.sub (local.get $y) (global.get $worldCenter)))
    (local.set $limit (f32.sub (global.get $playableRadius) (local.get $entityRadius)))
    (if (f32.gt
          (f32.add (f32.mul (local.get $dx) (local.get $dx)) (f32.mul (local.get $dy) (local.get $dy)))
          (f32.mul (local.get $limit) (local.get $limit))
        )
      (then (return (i32.const 1)))
    )
    (call $hitObstacle (local.get $x) (local.get $y) (local.get $entityRadius))
  )

  ;; Entire raymarch line-of-sight executed inside WebAssembly (zero per-step JS crossings)
  (func (export "hasLineOfSight") (param $x1 f32) (param $y1 f32) (param $x2 f32) (param $y2 f32) (result i32)
    (local $dx f32)
    (local $dy f32)
    (local $dist f32)
    (local $steps i32)
    (local $s i32)
    (local $t f32)
    (local $px f32)
    (local $py f32)

    (local.set $dx (f32.sub (local.get $x2) (local.get $x1)))
    (local.set $dy (f32.sub (local.get $y2) (local.get $y1)))
    (local.set $dist (f32.sqrt (f32.add (f32.mul (local.get $dx) (local.get $dx)) (f32.mul (local.get $dy) (local.get $dy)))))
    (if (f32.lt (local.get $dist) (f32.const 0.4))
      (then (return (i32.const 1)))
    )

    (local.set $steps (i32.trunc_f32_s (f32.ceil (f32.div (local.get $dist) (f32.const 0.45)))))
    (if (i32.gt_s (local.get $steps) (i32.const 48))
      (then (local.set $steps (i32.const 48)))
    )

    (local.set $s (i32.const 1))
    (block $done
      (loop $stepLoop
        (br_if $done (i32.ge_s (local.get $s) (local.get $steps)))
        (local.set $t (f32.div (f32.convert_i32_s (local.get $s)) (f32.convert_i32_s (local.get $steps))))
        (local.set $px (f32.add (local.get $x1) (f32.mul (local.get $dx) (local.get $t))))
        (local.set $py (f32.add (local.get $y1) (f32.mul (local.get $dy) (local.get $t))))
        (if (call $hitObstacle (local.get $px) (local.get $py) (f32.const 0.0))
          (then (return (i32.const 0)))
        )
        (local.set $s (i32.add (local.get $s) (i32.const 1)))
        (br $stepLoop)
      )
    )
    (i32.const 1)
  )

  ;; Batch generate terrain vertex positions (wx, h, wz) and linear RGB biome vertex colors
  ;; Matches PlaneGeometry(size, size, segs, segs).rotateX(-PI/2) vertex order directly
  (func (export "generateTerrainBatch") (param $size f32) (param $segs i32)
    (local $ix i32)
    (local $iz i32)
    (local $count i32)
    (local $half f32)
    (local $step f32)
    (local $wx f32)
    (local $wz f32)
    (local $h f32)
    (local $patch f32)
    (local $road f32)
    (local $blend f32)
    (local $r f32)
    (local $g f32)
    (local $b f32)
    (local $outOff i32)
    (local $gridN i32)

    (local.set $half (f32.mul (local.get $size) (f32.const 0.5)))
    (local.set $step (f32.div (local.get $size) (f32.convert_i32_s (local.get $segs))))
    (local.set $gridN (i32.add (local.get $segs) (i32.const 1)))
    (local.set $count (i32.const 0))

    (local.set $iz (i32.const 0))
    (block $zDone
      (loop $zLoop
        (br_if $zDone (i32.ge_u (local.get $iz) (local.get $gridN)))
        (local.set $wz
          (f32.add
            (f32.sub (f32.mul (f32.convert_i32_s (local.get $iz)) (local.get $step)) (local.get $half))
            (global.get $worldCenter)
          )
        )
        (local.set $ix (i32.const 0))
        (block $xDone
          (loop $xLoop
            (br_if $xDone (i32.ge_u (local.get $ix) (local.get $gridN)))
            (local.set $wx
              (f32.add
                (f32.sub (f32.mul (f32.convert_i32_s (local.get $ix)) (local.get $step)) (local.get $half))
                (global.get $worldCenter)
              )
            )
            (local.set $h (call $terrainHeight (local.get $wx) (local.get $wz)))

            ;; Grass (#3c5138) lerped with Meadow (#4a5c3d) in linear RGB
            (local.set $patch
              (f32.add
                (f32.const 0.5)
                (f32.mul
                  (f32.const 0.5)
                  (f32.mul
                    (call $fastSin (f32.mul (local.get $wx) (f32.const 0.17)))
                    (call $fastCos (f32.mul (local.get $wz) (f32.const 0.15)))
                  )
                )
              )
            )
            (local.set $r (f32.add (f32.const 0.045186) (f32.mul (f32.const 0.023292) (local.get $patch))))
            (local.set $g (f32.add (f32.const 0.082283) (f32.mul (f32.const 0.024740) (local.get $patch))))
            (local.set $b (f32.add (f32.const 0.039546) (f32.mul (f32.const 0.007119) (local.get $patch))))

            ;; Dirt road blend (#63594a linear)
            (local.set $road (call $roadFactor (local.get $wx) (local.get $wz)))
            (if (f32.gt (local.get $road) (f32.const 0.01))
              (then
                (local.set $blend (f32.mul (local.get $road) (f32.const 0.9)))
                (local.set $r (f32.add (local.get $r) (f32.mul (f32.sub (f32.const 0.124772) (local.get $r)) (local.get $blend))))
                (local.set $g (f32.add (local.get $g) (f32.mul (f32.sub (f32.const 0.099899) (local.get $g)) (local.get $blend))))
                (local.set $b (f32.add (local.get $b) (f32.mul (f32.sub (f32.const 0.068478) (local.get $b)) (local.get $blend))))
              )
            )

            ;; Rocky cliff blend (#525864 linear)
            (if (f32.gt (local.get $h) (f32.const 1.8))
              (then
                (local.set $blend (f32.min (f32.const 1.0) (f32.div (f32.sub (local.get $h) (f32.const 1.8)) (f32.const 5.5))))
                (local.set $r (f32.add (local.get $r) (f32.mul (f32.sub (f32.const 0.084376) (local.get $r)) (local.get $blend))))
                (local.set $g (f32.add (local.get $g) (f32.mul (f32.sub (f32.const 0.097587) (local.get $g)) (local.get $blend))))
                (local.set $b (f32.add (local.get $b) (f32.mul (f32.sub (f32.const 0.127438) (local.get $b)) (local.get $blend))))
              )
            )

            ;; Alpine snow peaks blend (#cbd5e1 linear)
            (if (f32.gt (local.get $h) (f32.const 11.5))
              (then
                (local.set $blend (f32.mul (f32.min (f32.const 1.0) (f32.div (f32.sub (local.get $h) (f32.const 11.5)) (f32.const 6.5))) (f32.const 0.85)))
                (local.set $r (f32.add (local.get $r) (f32.mul (f32.sub (f32.const 0.597202) (local.get $r)) (local.get $blend))))
                (local.set $g (f32.add (local.get $g) (f32.mul (f32.sub (f32.const 0.665387) (local.get $g)) (local.get $blend))))
                (local.set $b (f32.add (local.get $b) (f32.mul (f32.sub (f32.const 0.752942) (local.get $b)) (local.get $blend))))
              )
            )

            (local.set $outOff (i32.mul (local.get $count) (i32.const 12)))
            ;; Position buffer at 16384
            (f32.store (i32.add (i32.const 16384) (local.get $outOff)) (local.get $wx))
            (f32.store (i32.add (i32.const 16388) (local.get $outOff)) (local.get $h))
            (f32.store (i32.add (i32.const 16392) (local.get $outOff)) (local.get $wz))
            ;; Color buffer at 229376
            (f32.store (i32.add (i32.const 229376) (local.get $outOff)) (local.get $r))
            (f32.store (i32.add (i32.const 229380) (local.get $outOff)) (local.get $g))
            (f32.store (i32.add (i32.const 229384) (local.get $outOff)) (local.get $b))

            (local.set $count (i32.add (local.get $count) (i32.const 1)))
            (local.set $ix (i32.add (local.get $ix) (i32.const 1)))
            (br $xLoop)
          )
        )
        (local.set $iz (i32.add (local.get $iz) (i32.const 1)))
        (br $zLoop)
      )
    )
  )

  ;; Batch enemy AI step inside WebAssembly (returns total damage dealt to player this tick)
  (func (export "stepEnemies") (param $count i32) (param $playerX f32) (param $playerY f32) (param $aggroRange f32) (result f32)
    (local $i i32)
    (local $addr i32)
    (local $ex f32)
    (local $ey f32)
    (local $speed f32)
    (local $dmg f32)
    (local $hp f32)
    (local $timer i32)
    (local $dx f32)
    (local $dy f32)
    (local $dist f32)
    (local $nextEx f32)
    (local $nextEy f32)
    (local $totalDamage f32)

    (local.set $totalDamage (f32.const 0.0))
    (local.set $i (i32.const 0))

    (block $done
      (loop $loop
        (br_if $done (i32.ge_u (local.get $i) (local.get $count)))
        (local.set $addr (i32.add (i32.const 12288) (i32.mul (local.get $i) (i32.const 32))))
        (local.set $hp (f32.load (i32.add (local.get $addr) (i32.const 16))))

        (if (f32.gt (local.get $hp) (f32.const 0.0))
          (then
            ;; Clear hit flash & attack flag bits
            (i32.store (i32.add (local.get $addr) (i32.const 28)) (i32.const 0))
            (local.set $ex (f32.load (local.get $addr)))
            (local.set $ey (f32.load (i32.add (local.get $addr) (i32.const 4))))
            (local.set $speed (f32.load (i32.add (local.get $addr) (i32.const 8))))
            (local.set $dmg (f32.load (i32.add (local.get $addr) (i32.const 12))))
            (local.set $timer (i32.load (i32.add (local.get $addr) (i32.const 24))))

            (local.set $dx (f32.sub (local.get $playerX) (local.get $ex)))
            (local.set $dy (f32.sub (local.get $playerY) (local.get $ey)))
            (local.set $dist (f32.sqrt (f32.add (f32.mul (local.get $dx) (local.get $dx)) (f32.mul (local.get $dy) (local.get $dy)))))

            (if (f32.lt (local.get $dist) (f32.const 0.6))
              (then
                ;; state = ATTACKING (2)
                (i32.store (i32.add (local.get $addr) (i32.const 20)) (i32.const 2))
                (local.set $timer (i32.add (local.get $timer) (i32.const 1)))
                (i32.store (i32.add (local.get $addr) (i32.const 24)) (local.get $timer))
                (if (i32.eqz (i32.rem_s (local.get $timer) (i32.const 35)))
                  (then
                    (local.set $totalDamage (f32.add (local.get $totalDamage) (local.get $dmg)))
                    (i32.store (i32.add (local.get $addr) (i32.const 28)) (i32.const 2))
                  )
                )
              )
              (else
                (if (f32.lt (local.get $dist) (local.get $aggroRange))
                  (then
                    ;; state = CHASING (1)
                    (i32.store (i32.add (local.get $addr) (i32.const 20)) (i32.const 1))
                    (local.set $nextEx (f32.add (local.get $ex) (f32.mul (f32.div (local.get $dx) (local.get $dist)) (local.get $speed))))
                    (local.set $nextEy (f32.add (local.get $ey) (f32.mul (f32.div (local.get $dy) (local.get $dist)) (local.get $speed))))

                    (if (i32.eqz (call $checkCollision (local.get $nextEx) (local.get $ey) (f32.const 0.38)))
                      (then
                        (local.set $ex (local.get $nextEx))
                        (f32.store (local.get $addr) (local.get $ex))
                      )
                    )
                    (if (i32.eqz (call $checkCollision (local.get $ex) (local.get $nextEy) (f32.const 0.38)))
                      (then
                        (local.set $ey (local.get $nextEy))
                        (f32.store (i32.add (local.get $addr) (i32.const 4)) (local.get $ey))
                      )
                    )
                  )
                  (else
                    ;; state = IDLE (0)
                    (i32.store (i32.add (local.get $addr) (i32.const 20)) (i32.const 0))
                  )
                )
              )
            )
          )
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $loop)
      )
    )

    (local.get $totalDamage)
  )
)
