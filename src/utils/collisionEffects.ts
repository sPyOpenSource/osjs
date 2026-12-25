import * as THREE from "three";

export interface CarImpactSpring {
  roll: number;
  rollVel: number;
  pitch: number;
  pitchVel: number;
  yaw: number;
  yawVel: number;
  bounceY: number;
  bounceVel: number;
}

export function createImpactSpring(): CarImpactSpring {
  return {
    roll: 0,
    rollVel: 0,
    pitch: 0,
    pitchVel: 0,
    yaw: 0,
    yawVel: 0,
    bounceY: 0,
    bounceVel: 0,
  };
}

export function triggerImpactImpulse(
  s: CarImpactSpring,
  pushSign: number,
  intensity: number,
  frontBackSign = 1
) {
  const k = THREE.MathUtils.clamp(intensity, 0.35, 2.2);
  s.rollVel += pushSign * (3.2 + Math.random() * 1.1) * k;
  s.yawVel += -pushSign * (2.6 + Math.random() * 1.2) * k;
  s.pitchVel += frontBackSign * (2.1 + Math.random() * 0.8) * k;
  s.bounceVel += (120 + Math.random() * 55) * k;
}

export function stepImpactSpring(s: CarImpactSpring, dt: number) {
  const step = Math.min(dt, 0.05);
  // Crisp suspension spring constants
  const rotStiff = 58;
  const rotDamp = 6.2;
  const bounceStiff = 85;
  const bounceDamp = 8.4;

  s.rollVel += (-rotStiff * s.roll - rotDamp * s.rollVel) * step;
  s.roll += s.rollVel * step;

  s.pitchVel += (-rotStiff * s.pitch - rotDamp * s.pitchVel) * step;
  s.pitch += s.pitchVel * step;

  s.yawVel += (-rotStiff * 0.75 * s.yaw - rotDamp * 0.85 * s.yawVel) * step;
  s.yaw += s.yawVel * step;

  s.bounceVel += (-bounceStiff * s.bounceY - bounceDamp * s.bounceVel) * step;
  s.bounceY += s.bounceVel * step;

  // Clamp subtle resting snap to prevent micro-drift
  if (
    Math.abs(s.roll) < 0.0005 && Math.abs(s.rollVel) < 0.005 &&
    Math.abs(s.pitch) < 0.0005 && Math.abs(s.pitchVel) < 0.005 &&
    Math.abs(s.yaw) < 0.0005 && Math.abs(s.yawVel) < 0.005 &&
    Math.abs(s.bounceY) < 0.05 && Math.abs(s.bounceVel) < 0.5
  ) {
    s.roll = s.rollVel = s.pitch = s.pitchVel = s.yaw = s.yawVel = s.bounceY = s.bounceVel = 0;
  }
}

interface SparkBurst {
  points: THREE.Points;
  mat: THREE.PointsMaterial;
  velocities: THREE.Vector3[];
  age: number;
  maxAge: number;
  floorY: number;
}

interface DebrisShard {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
  maxAge: number;
  floorY: number;
}

interface SmokePuff {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  vel: THREE.Vector3;
  startScale: number;
  endScale: number;
  age: number;
  maxAge: number;
}

interface ShockRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  maxScale: number;
}

interface ImpactFlash {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  light: THREE.PointLight | null;
  age: number;
  maxAge: number;
  baseScale: number;
  baseLightIntensity: number;
}

function createSoftGlowTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(S / 2, S / 2, 1, S / 2, S / 2, S / 2);
  grad.addColorStop(0.0, "rgba(255,255,255,1)");
  grad.addColorStop(0.22, "rgba(255,235,175,0.95)");
  grad.addColorStop(0.55, "rgba(255,130,30,0.45)");
  grad.addColorStop(1.0, "rgba(255,60,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSmokeTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(S / 2, S / 2, 6, S / 2, S / 2, S / 2);
  grad.addColorStop(0.0, "rgba(225,228,235,0.75)");
  grad.addColorStop(0.45, "rgba(185,190,200,0.42)");
  grad.addColorStop(1.0, "rgba(120,125,135,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class CollisionFXManager {
  private scene: THREE.Scene;
  private glowTex: THREE.CanvasTexture;
  private smokeTex: THREE.CanvasTexture;
  private shardGeom: THREE.BoxGeometry;
  private ringGeom: THREE.RingGeometry;

  private sparks: SparkBurst[] = [];
  private debris: DebrisShard[] = [];
  private smoke: SmokePuff[] = [];
  private rings: ShockRing[] = [];
  private flashes: ImpactFlash[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.glowTex = createSoftGlowTexture();
    this.smokeTex = createSmokeTexture();
    this.shardGeom = new THREE.BoxGeometry(1, 0.28, 1);
    this.ringGeom = new THREE.RingGeometry(0.62, 1.0, 28);
  }

  public spawnCollision(
    contactPos: THREE.Vector3,
    lateralNormal: THREE.Vector3,
    forwardDir: THREE.Vector3,
    severity: number,
    playerColor: string,
    opponentColor: string
  ) {
    const k = THREE.MathUtils.clamp(severity, 0.5, 2.0);
    const floorY = Math.max(contactPos.y - 38, 2);

    // 1. Intense Impact Flash + Dynamic Point Light
    const flashMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: "#fff7ed",
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flashSprite = new THREE.Sprite(flashMat);
    flashSprite.position.copy(contactPos);
    flashSprite.scale.setScalar(120 * k);
    this.scene.add(flashSprite);

    const flashLight = new THREE.PointLight("#ffedd5", 8 * k, 1200, 1.8);
    flashLight.position.copy(contactPos).add(new THREE.Vector3(0, 45, 0));
    this.scene.add(flashLight);

    this.flashes.push({
      sprite: flashSprite,
      mat: flashMat,
      light: flashLight,
      age: 0,
      maxAge: 0.22,
      baseScale: 135 * k,
      baseLightIntensity: 8 * k,
    });

    // 2. Expanding Shockwave Ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: "#fde68a",
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(this.ringGeom, ringMat);
    ringMesh.position.copy(contactPos);
    ringMesh.lookAt(contactPos.clone().add(lateralNormal));
    ringMesh.scale.setScalar(18);
    this.scene.add(ringMesh);

    this.rings.push({
      mesh: ringMesh,
      mat: ringMat,
      age: 0,
      maxAge: 0.3,
      maxScale: 210 * k,
    });

    // 3. Soft High-Velocity Spark Shower
    this.emitSparks(contactPos, lateralNormal, forwardDir, Math.round(52 * k), 1.0 * k, floorY);

    // 4. Tumbling Carbon-Fiber, Chrome & Painted Body Debris Shards
    const shardColors = ["#0f172a", "#1e293b", "#cbd5e1", playerColor, opponentColor];
    const shardCount = Math.round(14 * k);
    for (let i = 0; i < shardCount; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: shardColors[i % shardColors.length],
        roughness: i % 5 === 2 ? 0.25 : 0.45,
        metalness: i % 5 === 2 ? 0.85 : 0.3,
      });
      const mesh = new THREE.Mesh(this.shardGeom, mat);
      const sx = 12 + Math.random() * 20;
      const sz = 10 + Math.random() * 24;
      mesh.scale.set(sx, 8 + Math.random() * 12, sz);
      mesh.position.copy(contactPos);
      mesh.position.x += (Math.random() - 0.5) * 40;
      mesh.position.y += (Math.random() - 0.5) * 28;
      mesh.position.z += (Math.random() - 0.5) * 40;
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.scene.add(mesh);

      const radial = (Math.random() - 0.5) * 2;
      const vel = new THREE.Vector3()
        .addScaledVector(lateralNormal, radial * (320 + Math.random() * 440) * k)
        .addScaledVector(forwardDir, (Math.random() * 420 - 160) * k);
      vel.y = (280 + Math.random() * 520) * k;

      const rotVel = new THREE.Vector3(
        (Math.random() - 0.5) * 18,
        (Math.random() - 0.5) * 18,
        (Math.random() - 0.5) * 18
      );

      this.debris.push({
        mesh,
        vel,
        rotVel,
        age: 0,
        maxAge: 0.95 + Math.random() * 0.55,
        floorY: floorY + 2,
      });
    }

    // 5. Billowing Tire & Impact Smoke Puffs
    const smokeCount = Math.round(10 * k);
    for (let i = 0; i < smokeCount; i++) {
      const sMat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        color: i % 3 === 0 ? "#cbd5e1" : "#94a3b8",
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(sMat);
      sprite.position.copy(contactPos);
      sprite.position.x += (Math.random() - 0.5) * 55;
      sprite.position.y += Math.random() * 18;
      sprite.position.z += (Math.random() - 0.5) * 55;
      const startScale = 55 + Math.random() * 35;
      sprite.scale.setScalar(startScale);
      this.scene.add(sprite);

      const vel = new THREE.Vector3()
        .addScaledVector(lateralNormal, (Math.random() - 0.5) * 180)
        .addScaledVector(forwardDir, (Math.random() - 0.5) * 140);
      vel.y = 55 + Math.random() * 105;

      this.smoke.push({
        sprite,
        mat: sMat,
        vel,
        startScale,
        endScale: startScale * (3.2 + Math.random() * 1.1),
        age: 0,
        maxAge: 0.65 + Math.random() * 0.45,
      });
    }
  }

  public spawnBarrierScrape(
    contactPos: THREE.Vector3,
    inwardNormal: THREE.Vector3,
    forwardDir: THREE.Vector3,
    speed: number
  ) {
    const k = THREE.MathUtils.clamp(speed / 260, 0.5, 1.3);
    const floorY = Math.max(contactPos.y - 30, 2);
    this.emitSparks(contactPos, inwardNormal, forwardDir, 18, 0.85 * k, floorY);

    // Subtle scrape dust puff
    const sMat = new THREE.SpriteMaterial({
      map: this.smokeTex,
      color: "#cbd5e1",
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(sMat);
    sprite.position.copy(contactPos);
    sprite.scale.setScalar(42);
    this.scene.add(sprite);
    this.smoke.push({
      sprite,
      mat: sMat,
      vel: new THREE.Vector3()
        .addScaledVector(inwardNormal, 85 + Math.random() * 60)
        .addScaledVector(forwardDir, -180)
        .add(new THREE.Vector3(0, 45, 0)),
      startScale: 42,
      endScale: 160,
      age: 0,
      maxAge: 0.42,
    });
  }

  private emitSparks(
    origin: THREE.Vector3,
    normal: THREE.Vector3,
    forwardDir: THREE.Vector3,
    count: number,
    intensity: number,
    floorY: number
  ) {
    const geom = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const velocities: THREE.Vector3[] = [];

    for (let i = 0; i < count; i++) {
      positions[i * 3] = origin.x + (Math.random() - 0.5) * 28;
      positions[i * 3 + 1] = origin.y + (Math.random() - 0.5) * 18;
      positions[i * 3 + 2] = origin.z + (Math.random() - 0.5) * 28;

      const spread = (Math.random() - 0.2) * 2.0;
      const v = new THREE.Vector3()
        .addScaledVector(normal, spread * (280 + Math.random() * 520) * intensity)
        .addScaledVector(forwardDir, (-180 + Math.random() * 560) * intensity);
      v.y = (160 + Math.random() * 440) * intensity;
      velocities.push(v);
    }

    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: this.glowTex,
      color: "#fef08a",
      size: 62,
      transparent: true,
      opacity: 1,
      sizeAttenuation: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const points = new THREE.Points(geom, mat);
    this.scene.add(points);

    this.sparks.push({
      points,
      mat,
      velocities,
      age: 0,
      maxAge: 0.58 + Math.random() * 0.22,
      floorY,
    });
  }

  public update(dt: number) {
    const step = Math.min(dt, 0.05);
    const gravity = 1450;

    // Sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sb = this.sparks[i];
      sb.age += step;
      const t = sb.age / sb.maxAge;
      if (t >= 1) {
        this.scene.remove(sb.points);
        sb.points.geometry.dispose();
        sb.mat.dispose();
        this.sparks.splice(i, 1);
        continue;
      }

      const attr = sb.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let p = 0; p < sb.velocities.length; p++) {
        const v = sb.velocities[p];
        v.y -= gravity * step;
        v.multiplyScalar(1 - 1.1 * step);
        arr[p * 3] += v.x * step;
        arr[p * 3 + 1] += v.y * step;
        arr[p * 3 + 2] += v.z * step;
        if (arr[p * 3 + 1] < sb.floorY) {
          arr[p * 3 + 1] = sb.floorY;
          v.y = -v.y * 0.45;
          v.x *= 0.78;
          v.z *= 0.78;
        }
      }
      attr.needsUpdate = true;

      sb.mat.opacity = 1 - t * t;
      sb.mat.size = 62 * (1 - t * 0.45);
      if (t > 0.55) sb.mat.color.set("#ef4444");
      else if (t > 0.22) sb.mat.color.set("#f97316");
    }

    // Debris Shards
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.age += step;
      const t = d.age / d.maxAge;
      if (t >= 1) {
        this.scene.remove(d.mesh);
        (d.mesh.material as THREE.Material).dispose();
        this.debris.splice(i, 1);
        continue;
      }

      d.vel.y -= gravity * 1.1 * step;
      d.mesh.position.addScaledVector(d.vel, step);
      d.mesh.rotation.x += d.rotVel.x * step;
      d.mesh.rotation.y += d.rotVel.y * step;
      d.mesh.rotation.z += d.rotVel.z * step;

      if (d.mesh.position.y < d.floorY) {
        d.mesh.position.y = d.floorY;
        d.vel.y = -d.vel.y * 0.38;
        d.vel.x *= 0.72;
        d.vel.z *= 0.72;
        d.rotVel.multiplyScalar(0.65);
      }

      if (t > 0.7) {
        const shrink = Math.max(0.01, 1 - (t - 0.7) / 0.3);
        d.mesh.scale.multiplyScalar(1 - (1 - shrink) * 0.14);
      }
    }

    // Smoke Puffs
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const s = this.smoke[i];
      s.age += step;
      const t = s.age / s.maxAge;
      if (t >= 1) {
        this.scene.remove(s.sprite);
        s.mat.dispose();
        this.smoke.splice(i, 1);
        continue;
      }
      s.vel.multiplyScalar(1 - 2.2 * step);
      s.sprite.position.addScaledVector(s.vel, step);
      const scale = THREE.MathUtils.lerp(s.startScale, s.endScale, Math.sqrt(t));
      s.sprite.scale.setScalar(scale);
      s.mat.opacity = 0.5 * (1 - t);
    }

    // Shockwave Rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += step;
      const t = r.age / r.maxAge;
      if (t >= 1) {
        this.scene.remove(r.mesh);
        r.mat.dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const ease = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(18 + r.maxScale * ease);
      r.mat.opacity = 0.85 * (1 - t);
    }

    // Impact Flash Sprites & Point Lights
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.age += step;
      const t = f.age / f.maxAge;
      if (t >= 1) {
        this.scene.remove(f.sprite);
        f.mat.dispose();
        if (f.light) this.scene.remove(f.light);
        this.flashes.splice(i, 1);
        continue;
      }
      const ease = 1 - Math.pow(1 - t, 2);
      f.sprite.scale.setScalar(f.baseScale * (1 + ease * 1.9));
      f.mat.opacity = Math.pow(1 - t, 1.8);
      if (f.light) {
        f.light.intensity = f.baseLightIntensity * (1 - t);
      }
    }
  }

  public dispose() {
    this.sparks.forEach((s) => {
      this.scene.remove(s.points);
      s.points.geometry.dispose();
      s.mat.dispose();
    });
    this.debris.forEach((d) => {
      this.scene.remove(d.mesh);
      (d.mesh.material as THREE.Material).dispose();
    });
    this.smoke.forEach((s) => {
      this.scene.remove(s.sprite);
      s.mat.dispose();
    });
    this.rings.forEach((r) => {
      this.scene.remove(r.mesh);
      r.mat.dispose();
    });
    this.flashes.forEach((f) => {
      this.scene.remove(f.sprite);
      f.mat.dispose();
      if (f.light) this.scene.remove(f.light);
    });
    this.sparks = [];
    this.debris = [];
    this.smoke = [];
    this.rings = [];
    this.flashes = [];
    this.shardGeom.dispose();
    this.ringGeom.dispose();
    this.glowTex.dispose();
    this.smokeTex.dispose();
  }
}
