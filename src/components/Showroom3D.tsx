import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Car } from "../types";
import { buildCarModel } from "../utils/carModelBuilder";
import { VolumeX, Rocket } from "lucide-react";

interface Showroom3DProps {
  car: Car;
}

export default function Showroom3D({ car }: Showroom3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const [webglError, setWebglError] = useState(false);
  const previousMousePosition = useRef({ x: 0, y: 0 });
  const carGroupRef = useRef<THREE.Group | null>(null);
  const wheelAssembliesRef = useRef<THREE.Group[]>([]);
  const thrusterPlumesRef = useRef<THREE.Mesh[]>([]);
  const canardWingsRef = useRef<THREE.Mesh[]>([]);
  const auraRingRef = useRef<THREE.Mesh | null>(null);

  // Flight mode toggle for flying cars
  const [isFlightMode, setIsFlightMode] = useState<boolean>(() => car.isFlyingCar ?? false);
  const isFlightModeRef = useRef<boolean>(car.isFlyingCar ?? false);

  useEffect(() => {
    const flight = car.isFlyingCar ?? false;
    setIsFlightMode(flight);
    isFlightModeRef.current = flight;
  }, [car]);

  // Web Audio engine idle sound synthesizer state & refs
  const audioContextRef = useRef<AudioContext | null>(null);
  const mainOscRef = useRef<OscillatorNode | null>(null);
  const subOscRef = useRef<OscillatorNode | null>(null);
  const filterRef = useRef<BiquadFilterNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const subHumRef = useRef<OscillatorNode | null>(null);
  const modOscRef = useRef<OscillatorNode | null>(null);
  
  const [isEngineSoundActive, setIsEngineSoundActive] = useState<boolean>(() => {
    const stored = localStorage.getItem("rr3_showroom_audio_active");
    return stored === null ? true : stored === "true";
  });
  const [audioFeedbackOn, setAudioFeedbackOn] = useState<boolean>(false);

  // Toggle synthesized engine sound activity
  const toggleEngineSound = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextVal = !isEngineSoundActive;
    setIsEngineSoundActive(nextVal);
    localStorage.setItem("rr3_showroom_audio_active", String(nextVal));

    if (!nextVal) {
      const ctx = audioContextRef.current;
      audioContextRef.current = null;
      if (mainOscRef.current) { try { mainOscRef.current.stop(); } catch {} mainOscRef.current = null; }
      if (subOscRef.current) { try { subOscRef.current.stop(); } catch {} subOscRef.current = null; }
      if (subHumRef.current) { try { subHumRef.current.stop(); } catch {} subHumRef.current = null; }
      if (modOscRef.current) { try { modOscRef.current.stop(); } catch {} modOscRef.current = null; }
      if (ctx && ctx.state !== "closed") {
        try { ctx.close().catch(() => {}); } catch {}
      }
      setAudioFeedbackOn(false);
    }
  };

  const toggleFlightMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = !isFlightMode;
    setIsFlightMode(next);
    isFlightModeRef.current = next;
  };

  // Synthesizer Audio Cycle Effect
  useEffect(() => {
    const isTesla = car.isFlyingCar || car.brand === "Tesla";
    // Tesla uses high frequency electric turbine and SpaceX cold gas thruster resonance
    const baseFreq = isTesla ? 82 : car.class === "S" ? 34 : car.class === "GT" ? 40 : 31;
    const harmonicFreq = isTesla ? 245 : baseFreq * 2;
    const subBassFreq = isTesla ? 55 : Math.round(baseFreq * 0.85);

    const setupAudio = () => {
      if (audioContextRef.current) return;
      if (!isEngineSoundActive) return;

      try {
        const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtxClass) return;

        const ctx = new AudioCtxClass();
        audioContextRef.current = ctx;

        const filter = ctx.createBiquadFilter();
        filter.type = isTesla ? "bandpass" : "lowpass";
        filter.frequency.setValueAtTime(isTesla ? 320 : 145, ctx.currentTime);
        filter.Q.setValueAtTime(isTesla ? 2.5 : 1.0, ctx.currentTime);
        filterRef.current = filter;

        const gainNode = ctx.createGain();
        gainNode.gain.setValueAtTime(0, ctx.currentTime);
        gainNodeRef.current = gainNode;

        const mainOsc = ctx.createOscillator();
        mainOsc.type = isTesla ? "sine" : "sawtooth";
        mainOsc.frequency.setValueAtTime(baseFreq, ctx.currentTime);
        mainOscRef.current = mainOsc;

        const subOsc = ctx.createOscillator();
        subOsc.type = isTesla ? "triangle" : "sawtooth";
        subOsc.frequency.setValueAtTime(harmonicFreq, ctx.currentTime);
        subOscRef.current = subOsc;

        const subHum = ctx.createOscillator();
        subHum.type = "sine";
        subHum.frequency.setValueAtTime(subBassFreq, ctx.currentTime);
        subHumRef.current = subHum;

        const pulseModNode = ctx.createOscillator();
        pulseModNode.type = isTesla ? "sine" : "sawtooth";
        pulseModNode.frequency.setValueAtTime(isTesla ? 6.5 : 2.2, ctx.currentTime);
        modOscRef.current = pulseModNode;

        const pulseModGain = ctx.createGain();
        pulseModGain.gain.setValueAtTime(isTesla ? 5.0 : 3.8, ctx.currentTime);

        pulseModNode.connect(pulseModGain);
        pulseModGain.connect(mainOsc.frequency);
        pulseModGain.connect(subOsc.frequency);

        mainOsc.connect(filter);
        subOsc.connect(filter);
        subHum.connect(filter);

        filter.connect(gainNode);
        gainNode.connect(ctx.destination);

        mainOsc.start();
        subOsc.start();
        subHum.start();
        pulseModNode.start();

        gainNode.gain.linearRampToValueAtTime(0.08, ctx.currentTime + 1.2);
        setAudioFeedbackOn(ctx.state === "running");
      } catch (e) {
        console.warn("Failed to construct Web Audio engine synthesizer context:", e);
      }
    };

    if (isEngineSoundActive) {
      setupAudio();
    }

    const handleUserInteractionStart = () => {
      const ctx = audioContextRef.current;
      if (ctx && ctx.state !== "closed") {
        if (ctx.state === "suspended") {
          ctx.resume().then(() => {
            setAudioFeedbackOn(true);
          }).catch(() => {});
        } else if (ctx.state === "running") {
          setAudioFeedbackOn(true);
        }
      } else if (isEngineSoundActive) {
        setupAudio();
      }
    };

    window.addEventListener("click", handleUserInteractionStart);
    window.addEventListener("pointerdown", handleUserInteractionStart);
    
    return () => {
      window.removeEventListener("click", handleUserInteractionStart);
      window.removeEventListener("pointerdown", handleUserInteractionStart);

      const ctx = audioContextRef.current;
      audioContextRef.current = null;
      if (mainOscRef.current) { try { mainOscRef.current.stop(); } catch {} mainOscRef.current = null; }
      if (subOscRef.current) { try { subOscRef.current.stop(); } catch {} subOscRef.current = null; }
      if (subHumRef.current) { try { subHumRef.current.stop(); } catch {} subHumRef.current = null; }
      if (modOscRef.current) { try { modOscRef.current.stop(); } catch {} modOscRef.current = null; }
      if (ctx && ctx.state !== "closed") {
        try { ctx.close().catch(() => {}); } catch {}
      }
      setAudioFeedbackOn(false);
    };
  }, [car, isEngineSoundActive]);


  useEffect(() => {
    const mountElem = mountRef.current;
    const canvasContainer = canvasMountRef.current;
    if (!mountElem || !canvasContainer) return;

    const width = mountElem.clientWidth || 500;
    const height = mountElem.clientHeight || 300;

    // Reset references
    wheelAssembliesRef.current = [];
    thrusterPlumesRef.current = [];
    canardWingsRef.current = [];
    auraRingRef.current = null;

    // Cleanly clear any previously attached canvas DOM node
    while (canvasContainer.firstChild) {
      canvasContainer.removeChild(canvasContainer.firstChild);
    }

    const canvas = document.createElement("canvas");
    canvas.className = "w-full h-full block";
    canvasContainer.appendChild(canvas);

    // 1. Scene setup
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#101218");
    scene.fog = new THREE.FogExp2("#101218", 0.065);

    // 2. Camera setup (low dramatic automotive 3/4 hero framing)
    const camera = new THREE.PerspectiveCamera(34, (width / height) || (16 / 9), 0.1, 100);
    camera.position.set(0, 1.38, 4.35);
    camera.lookAt(0, 0.42, 0);

    // 3. Renderer setup with ACES tone mapping & studio PBR
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      renderer.setSize(width, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      setWebglError(false);
    } catch (err) {
      console.warn("WebGLRenderer creation failed in Showroom3D:", err);
      setWebglError(true);
      return;
    }

    // Studio reflection environment map (RoomEnvironment) so clearcoat paint & chrome gleam
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // 4. Balanced 3-Point Warm/Cool Studio Lighting Rig
    const isTesla = car.isFlyingCar || car.brand === "Tesla";

    const hemiLight = new THREE.HemisphereLight("#dbeafe", "#1e1b18", 0.85);
    scene.add(hemiLight);

    // Warm primary key light casting crisp soft shadow
    const keyLight = new THREE.DirectionalLight(isTesla ? "#e0f2fe" : "#fff7ed", 2.4);
    keyLight.position.set(4.5, 6.5, 5.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -3.2;
    keyLight.shadow.camera.right = 3.2;
    keyLight.shadow.camera.top = 3.2;
    keyLight.shadow.camera.bottom = -3.2;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    // Cool rim backlight to carve out car silhouette & fender curves
    const rimLight = new THREE.DirectionalLight(isTesla ? "#00f0ff" : "#93c5fd", 1.8);
    rimLight.position.set(-4.0, 3.2, -3.5);
    scene.add(rimLight);

    // Accent fill light
    const accentLight = new THREE.DirectionalLight(isTesla ? "#00f0ff" : "#eab308", 0.8);
    accentLight.position.set(0, -1.5, 2.5);
    scene.add(accentLight);

    // 5. Create Exhibition Podium
    const podiumGroup = new THREE.Group();
    
    // Core base disk
    const podiumGeometry = new THREE.CylinderGeometry(2.0, 2.1, 0.15, 32);
    const podiumMaterial = new THREE.MeshStandardMaterial({
      color: "#16161a",
      roughness: 0.5,
      metalness: 0.8,
    });
    const podium = new THREE.Mesh(podiumGeometry, podiumMaterial);
    podium.receiveShadow = true;
    podiumGroup.add(podium);

    // Glowing neon rim border on podium
    const glowRingGeom = new THREE.CylinderGeometry(2.02, 2.02, 0.05, 32, 1, true);
    const glowRingMat = new THREE.MeshBasicMaterial({
      color: isTesla ? "#00f0ff" : "#eab308",
      side: THREE.BackSide,
    });
    const glowRing = new THREE.Mesh(glowRingGeom, glowRingMat);
    glowRing.position.y = 0.04;
    podiumGroup.add(glowRing);

    // Underbody anti-gravity hover projection aura (especially dramatic for Tesla flying car)
    if (isTesla) {
      const auraGeom = new THREE.RingGeometry(0.3, 1.3, 32);
      const auraMat = new THREE.MeshBasicMaterial({
        color: "#00f0ff",
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.45,
      });
      const aura = new THREE.Mesh(auraGeom, auraMat);
      aura.rotation.x = -Math.PI / 2;
      aura.position.y = 0.085;
      podiumGroup.add(aura);
      auraRingRef.current = aura;
    }

    scene.add(podiumGroup);

    // 6. Build High-Fidelity Sculpted 3D Car Model
    const builtCar = buildCarModel(car);
    const carGroup = new THREE.Group();
    carGroup.position.set(0, 0.075, 0);
    carGroup.rotation.y = Math.PI * 0.28; // Hero front 3/4 view angle on load
    builtCar.group.scale.setScalar(0.76);
    carGroup.add(builtCar.group);
    scene.add(carGroup);

    carGroupRef.current = carGroup;
    wheelAssembliesRef.current = builtCar.wheelAssemblies;
    thrusterPlumesRef.current = builtCar.thrusterPlumes;
    canardWingsRef.current = builtCar.canardWings;

    // 7. Animation Cycle & Interaction Loop
    let animationFrameId: number;
    const clock = new THREE.Clock();

    const animate = () => {
      const delta = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      // Automatically revolve car platform slowly if not dragging actively
      if (!isDraggingRef.current && carGroupRef.current) {
        carGroupRef.current.rotation.y += 0.36 * delta;
      }

      // Smoothly spin wheel rims/rotors inside wheel assemblies to showcase alloy spokes & brakes
      const flightActive = isFlightModeRef.current;
      wheelAssembliesRef.current.forEach((assembly, idx) => {
        const spinGroup = assembly.getObjectByName("spin");
        if (spinGroup && !isDraggingRef.current) {
          spinGroup.rotation.x += (isTesla && flightActive ? 6.0 : 0.65) * delta;
        }
        // VTOL tilt-rotor tilt interpolation for Tesla flying roadster
        if (isTesla) {
          const targetTilt = flightActive ? Math.PI / 2 : 0;
          const sign = idx % 2 === 0 ? 1 : -1;
          assembly.rotation.z += (targetTilt * sign - assembly.rotation.z) * Math.min(1, 8 * delta);
        }
      });

      // SpaceX plasma thruster plumes & retractable delta wings
      if (isTesla) {
        thrusterPlumesRef.current.forEach((plume) => {
          const pulse = flightActive ? Math.sin(elapsed * 14) * 0.22 + 1.15 : 0.18;
          plume.scale.set(pulse * 0.85, pulse * 0.85, pulse);
          (plume.material as THREE.MeshBasicMaterial).opacity = flightActive ? 0.9 : 0.18;
        });

        canardWingsRef.current.forEach((wing, idx) => {
          const side = idx === 0 ? 1 : -1;
          const targetX = side * (flightActive ? 1.02 : 0.62);
          wing.position.x += (targetX - wing.position.x) * Math.min(1, 6 * delta);
        });

        if (builtCar.hoverAura) {
          const s = flightActive ? 1.0 + Math.sin(elapsed * 3.5) * 0.08 : 0.01;
          builtCar.hoverAura.scale.setScalar(s);
        }
        if (auraRingRef.current) {
          auraRingRef.current.scale.setScalar(flightActive ? 1.0 + Math.sin(elapsed * 3) * 0.06 : 0.01);
        }
      }

      // Vertical hover bobbing vs grounded contact shadow
      if (carGroupRef.current) {
        const targetY = isTesla && flightActive
          ? 0.42 + Math.sin(elapsed * 2.8) * 0.04
          : 0.075;
        carGroupRef.current.position.y += (targetY - carGroupRef.current.position.y) * Math.min(1, 6 * delta);

        const liftHeight = carGroupRef.current.position.y - 0.075;
        builtCar.shadowPlate.position.y = -liftHeight / 0.76 + 0.012;
        (builtCar.shadowPlate.material as THREE.MeshBasicMaterial).opacity = Math.max(0.22, 0.72 - liftHeight * 1.1);
      }

      renderer.render(scene, camera);
      animationFrameId = requestAnimationFrame(animate);
    };

    animate();

    const resizeObserver = new ResizeObserver(() => {
      if (!mountElem || !renderer) return;
      const currentW = mountElem.clientWidth || width;
      const currentH = mountElem.clientHeight || height;
      if (currentW > 0 && currentH > 0) {
        camera.aspect = currentW / currentH;
        camera.updateProjectionMatrix();
        renderer.setSize(currentW, currentH);
      }
    });
    resizeObserver.observe(mountElem);

    return () => {
      cancelAnimationFrame(animationFrameId);
      resizeObserver.disconnect();

      builtCar.dispose();
      podiumGeometry.dispose();
      podiumMaterial.dispose();
      glowRingGeom.dispose();
      glowRingMat.dispose();
      if (auraRingRef.current) {
        auraRingRef.current.geometry.dispose();
        (auraRingRef.current.material as THREE.Material).dispose();
      }
      envRT.dispose();

      try {
        renderer.dispose();
      } catch (err) {}

      if (canvas.parentNode === canvasContainer) {
        canvasContainer.removeChild(canvas);
      }
    };
  }, [car]);

  const handlePointerDown = (e: React.PointerEvent) => {
    isDraggingRef.current = true;
    previousMousePosition.current = {
      x: e.clientX,
      y: e.clientY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingRef.current || !carGroupRef.current) return;

    const deltaMove = {
      x: e.clientX - previousMousePosition.current.x,
      y: e.clientY - previousMousePosition.current.y,
    };

    carGroupRef.current.rotation.y += deltaMove.x * 0.008;

    previousMousePosition.current = {
      x: e.clientX,
      y: e.clientY,
    };
  };

  const handlePointerUp = () => {
    isDraggingRef.current = false;
  };

  const isTesla = car.isFlyingCar || car.brand === "Tesla";

  return (
    <div
      ref={mountRef}
      className="w-full h-full relative cursor-grab active:cursor-grabbing select-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      <div ref={canvasMountRef} className="w-full h-full block" />

      {/* WebGL Fallback Card when hardware WebGL context is unavailable */}
      {webglError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0e0e11] p-4 text-center z-15">
          <div className="relative w-48 h-24 mb-2 flex items-center justify-center">
            {/* Glowing showroom stage podium disk */}
            <div 
              className="absolute bottom-0 w-44 h-8 rounded-[100%] border opacity-60"
              style={{
                borderColor: isTesla ? "#00f0ff" : "#eab308",
                backgroundColor: isTesla ? "rgba(0, 240, 255, 0.08)" : "rgba(234, 179, 8, 0.08)",
                boxShadow: isTesla ? "0 0 20px rgba(0, 240, 255, 0.25)" : "0 0 20px rgba(234, 179, 8, 0.25)"
              }}
            />
            {/* Isometric vehicle profile representation */}
            <svg viewBox="0 0 200 90" className="w-40 h-20 relative z-10 drop-shadow-[0_10px_10px_rgba(0,0,0,0.6)]">
              {/* Chassis body */}
              <path
                d="M 25 55 L 45 42 L 80 40 L 115 32 L 145 32 L 175 48 L 185 58 L 15 58 Z"
                fill={car.color.startsWith("#") ? car.color : `#${car.color}`}
              />
              {/* Glass Canopy */}
              <path
                d="M 75 40 L 95 33 L 135 33 L 155 42 L 75 42 Z"
                fill="#051528"
                opacity="0.85"
              />
              {/* Headlight LED / Cyber lightbar */}
              <rect x="180" y="52" width="4" height="4" fill="#e0f2fe" />
              {/* Taillight LED */}
              <rect x="15" y="52" width="3" height="4" fill="#ff1818" />
              {/* Wheels / VTOL Pods */}
              <circle cx="50" cy="62" r="14" fill="#161618" stroke="#333" strokeWidth="2" />
              <circle cx="50" cy="62" r="7" fill="#94a3b8" />
              <circle cx="150" cy="62" r="14" fill="#161618" stroke="#333" strokeWidth="2" />
              <circle cx="150" cy="62" r="7" fill="#94a3b8" />
              {isTesla && (
                <>
                  <circle cx="50" cy="62" r="3" fill="#00f0ff" />
                  <circle cx="150" cy="62" r="3" fill="#00f0ff" />
                </>
              )}
            </svg>
          </div>
          <h3 className="text-sm font-black font-sans uppercase text-white tracking-wider mb-0.5">
            {car.brand} {car.name}
          </h3>
          <p className="text-[10px] font-mono text-gray-400 max-w-xs mb-3 leading-snug">
            3D WebGL acceleration is initializing. Powertrain acoustics and vehicle telemetry are active.
          </p>
          <button
            type="button"
            onClick={() => setWebglError(false)}
            className="px-4 py-1 bg-yellow-500 hover:bg-yellow-400 text-black font-mono font-bold text-[10px] uppercase tracking-wider transition-colors cursor-pointer"
          >
            Refresh 3D View
          </button>
        </div>
      )}

      {/* VTOL FLIGHT MODE TOGGLE FOR TESLA FLYING CAR */}
      {isTesla && (
        <button
          type="button"
          onClick={toggleFlightMode}
          className={`absolute bottom-3 left-4 px-3 py-1.5 flex items-center gap-2 border transition-all z-20 cursor-pointer text-[10px] font-mono tracking-wider font-bold select-none ${
            isFlightMode
              ? "bg-cyan-950/80 text-cyan-400 border-cyan-400 shadow-[0_0_15px_rgba(6,182,212,0.4)] hover:bg-cyan-900"
              : "bg-black/75 text-gray-400 border-white/10 hover:bg-white/10 hover:text-white"
          }`}
          title="Toggle VTOL Flight Repulsor Thrusters"
        >
          <Rocket className={`w-3.5 h-3.5 ${isFlightMode ? "text-cyan-400 animate-pulse" : "text-gray-400"}`} />
          <span>{isFlightMode ? "VTOL FLIGHT: ENGAGED [HOVERING]" : "VTOL FLIGHT: OFF [WHEELS DOWN]"}</span>
        </button>
      )}
      
      {/* Dynamic Showroom Audio Equalizer / Mute Toggle Widget */}
      <button
        type="button"
        onClick={toggleEngineSound}
        className={`absolute top-4 right-4 px-3 py-1.5 flex items-center gap-2 border transition-all z-20 cursor-pointer text-[10px] font-mono tracking-wider select-none ${
          isEngineSoundActive && audioFeedbackOn
            ? isTesla
              ? "bg-cyan-950/90 text-cyan-400 border-cyan-500/60 shadow-[0_0_12px_rgba(6,182,212,0.3)] hover:bg-cyan-900"
              : "bg-black/80 text-yellow-500 border-yellow-500/50 shadow-[0_0_12px_rgba(234,179,8,0.2)] hover:bg-yellow-500 hover:text-black hover:border-yellow-400"
            : "bg-black/75 text-gray-500 border-white/10 hover:bg-white/5 hover:text-white hover:border-white/20"
        }`}
        title={isEngineSoundActive ? "Mute Powertrain Sound" : "Enable Powertrain Sound"}
      >
        <div className="flex gap-0.5 items-end justify-center h-3.5 w-4 shrink-0 pb-0.5">
          {isEngineSoundActive && audioFeedbackOn ? (
            <>
              <span className="w-0.5 bg-current animate-audio-bar-1"></span>
              <span className="w-0.5 bg-current animate-audio-bar-2"></span>
              <span className="w-0.5 bg-current animate-audio-bar-3"></span>
            </>
          ) : (
            <VolumeX className="w-3.5 h-3.5 text-current" />
          )}
        </div>
        <span>
          {isEngineSoundActive && audioFeedbackOn 
            ? isTesla
              ? "SPACEX PLASMA TURBINE ACTIVE"
              : `IDLE RUNNING (${car.class === "S" ? "720" : car.class === "GT" ? "840" : "680"} RPM)` 
            : isEngineSoundActive 
            ? "CLICK TO START POWERTRAIN" 
            : "POWERTRAIN MUTED"}
        </span>
      </button>

      <div className="absolute bottom-2 left-1/2 -translate-x-1/2 bg-black/60 border border-white/10 px-2 py-1 flex items-center gap-1.5 pointer-events-none text-[9px] font-mono tracking-widest text-gray-400 uppercase">
        <span>↔</span>
        <span>DRAG TO ROTATE 3D PLATFORM</span>
      </div>
    </div>
  );
}
