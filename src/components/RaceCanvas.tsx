import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Car, Track, AIDriver, SectorTime, RaceTelemetry } from "../types";
import { INITIAL_CARS } from "../data";
import { buildCarModel, BuiltCarModel } from "../utils/carModelBuilder";
import { buildRealisticTrack } from "../utils/trackBuilder";
import { samplePlayerRoad, stepPlayerSteering } from "../utils/playerSteering";
import { TeamRadioPlayer } from "../utils/teamRadio";
import {
  CollisionFXManager,
  CarImpactSpring,
  createImpactSpring,
  triggerImpactImpulse,
  stepImpactSpring,
} from "../utils/collisionEffects";
import { Play, Pause, RotateCcw, Volume2, VolumeX, Eye, Award, Compass, Sparkles, Rocket, Zap, Sun, Cloud, BatteryCharging, ChevronLeft, ChevronRight, Home, Video, Square, Download, Trash2 } from "lucide-react";
import {
  RecordedClip,
  pickSupportedMimeType,
  formatRecordingDuration,
  formatFileSize,
  buildRecordingFilename,
  downloadRecordedClip,
} from "../utils/raceRecorder";

interface RaceCanvasProps {
  currentCar: Car;
  currentTrack: Track;
  difficulty: "Rookie" | "Amateur" | "Pro" | "Legend";
  onRaceFinished: (data: { position: number; lapTimes: number[]; prizeEarned: number; speedRecord: number }) => void;
  onExit: () => void;
  onRestart?: () => void;
  onRecordingReady?: (clip: RecordedClip) => void;
}

// Key code mapping
const KEYS = {
  UP: ["ArrowUp", "w", "KeyW"],
  DOWN: ["ArrowDown", "s", "KeyS"],
  LEFT: ["ArrowLeft", "a", "KeyA"],
  RIGHT: ["ArrowRight", "d", "KeyD"],
  HANDBRAKE: ["Space", " "],
  SHIFT_UP: ["ShiftLeft", "ShiftRight", "Shift"],
  SHIFT_DOWN: ["ControlLeft", "ControlRight", "Control", "KeyX"],
  CAMERA: ["KeyC", "c"],
  FLIGHT: ["KeyF", "f", "F"],
  ASCEND: ["KeyE", "e", "E", "PageUp"],
  DESCEND: ["KeyQ", "q", "Q", "PageDown"],
  REJOIN: ["KeyR", "r", "R"]
};

// Simple pseudo-3D segment structure
interface RoadSegment {
  index: number;
  p1: { x: number; y: number; z: number; screenX: number; screenY: number; screenW: number };
  p2: { x: number; y: number; z: number; screenX: number; screenY: number; screenW: number };
  curve: number;
  pitch: number;
  sprite?: {
    type: "billboard" | "grandstand" | "tree" | "bridge";
    name: string;
    offsetX: number;
    color?: string;
  };
}

function createTrackSegments(track: Track, segmentLength: number): RoadSegment[] {
  const segments: RoadSegment[] = [];
  const complexity = track.turnComplexity;
  
  for (let i = 0; i < track.segmentCount; i++) {
    let curve = 0;
    let pitch = 0;
    
    if (track.id === "spa") {
      if (i > 250 && i < 350) { curve = -1.2 * complexity; pitch = 85; }
      else if (i >= 350 && i < 450) { curve = 1.4 * complexity; pitch = -35; }
      else if (i > 600 && i < 800) curve = 0.4 * complexity;
      else if (i > 1200 && i < 1400) curve = -1.8 * complexity;
      else if (i > 2000 && i < 2200) curve = -2.2 * complexity;
      else if (i > 3200 && i < 3400) curve = 1.6 * complexity;
      else if (i > 3800 && i < 4100) curve = -0.5 * complexity;
    } else if (track.id === "monza") {
      if (i > 400 && i < 460) curve = 3.5 * complexity;
      else if (i >= 460 && i < 520) curve = -3.5 * complexity;
      else if (i > 800 && i < 1100) curve = 0.5 * complexity;
      else if (i > 1500 && i < 1620) curve = -2.5 * complexity;
      else if (i > 2100 && i < 2400) curve = 1.2 * complexity;
      else if (i > 2700 && i < 3000) curve = 2.4 * complexity;
    } else if (track.id === "silverstone") {
      if (i > 200 && i < 400) curve = 1.8 * complexity;
      else if (i > 600 && i < 750) curve = -2.2 * complexity;
      else if (i >= 750 && i < 900) curve = 2.4 * complexity;
      else if (i >= 900 && i < 1050) curve = -1.5 * complexity;
      else if (i > 1600 && i < 1920) curve = 1.2 * complexity;
      else if (i > 2500 && i < 2800) curve = 2.0 * complexity;
    } else if (track.id === "bathurst") {
      if (i > 300 && i < 1000) { pitch = 140; curve = 0.8 * complexity; }
      if (i > 1000 && i < 1300) { curve = -3.0 * complexity; pitch = -20; }
      if (i > 1300 && i < 2000) { curve = 3.5 * complexity; pitch = -80; }
      if (i > 2400 && i < 3300) { curve = 0.2; pitch = 0; }
      if (i > 3500 && i < 3700) curve = 2.2 * complexity;
    } else if (track.id === "stuart_highway") {
      // Long sweeping Australian Outback Stuart Highway straights with gentle rolling desert crests
      if (i > 450 && i < 820) { curve = 0.75 * complexity; pitch = 24; }
      else if (i > 1250 && i < 1650) { curve = -0.65 * complexity; pitch = -20; }
      else if (i > 2200 && i < 2600) { curve = 0.85 * complexity; pitch = 28; }
      else if (i > 3150 && i < 3650) { curve = -0.55 * complexity; pitch = -22; }
    } else {
      // Smooth sinusoidal Suzuka S-Curves instead of abrupt square-wave flips
      if (i > 150 && i < 450) curve = Math.sin(((i - 150) / 300) * Math.PI * 5) * 1.65 * complexity;
      else if (i > 800 && i < 1100) curve = -2.0 * complexity;
      else if (i > 1700 && i < 1900) curve = 2.3 * complexity;
      else if (i > 2500 && i < 2800) curve = -1.6 * complexity;
      else if (i > 3200 && i < 3400) curve = 3.0 * complexity;
    }

    let sprite: RoadSegment["sprite"] = undefined;
    if (i % 70 === 0 && i > 30) {
      const side = i % 140 === 0 ? -1.8 : 1.8;
      const sponsors = ["Rolex", "Pirelli", "Tag Heuer", "Ferrari", "Porsche", "Mobil1", "Michelin", "RedBull"];
      sprite = {
        type: "billboard",
        name: sponsors[Math.floor((i / 70) % sponsors.length)],
        offsetX: side,
        color: (i / 70) % 2 === 0 ? "#111" : "#fff"
      };
    } else if (i % 150 === 20) {
      sprite = {
        type: "tree",
        name: i % 2 === 0 ? "Pine Tree" : "Oak Tree",
        offsetX: i % 300 === 0 ? -2.2 : 2.2
      };
    } else if (i % 300 === 180) {
      sprite = {
        type: "grandstand",
        name: "Main Grandstand",
        offsetX: -2.8,
        color: "#0f172a"
      };
    }

    segments.push({
      index: i,
      p1: { x: 0, y: 0, z: i * segmentLength, screenX: 0, screenY: 0, screenW: 0 },
      p2: { x: 0, y: 0, z: (i + 1) * segmentLength, screenX: 0, screenY: 0, screenW: 0 },
      curve,
      pitch,
      sprite
    });
  }

  // Multi-pass circular box smoothing creates real clothoid/Euler-spiral easements
  // into/out of every corner, chicane, hill crest, and the start/finish lap seam.
  const n = segments.length;
  const smoothCircular = (values: number[], radius: number, passes: number) => {
    let curr = values.slice();
    let next = new Array<number>(n);
    const inv = 1 / (radius * 2 + 1);
    for (let p = 0; p < passes; p++) {
      let runningSum = 0;
      for (let k = -radius; k <= radius; k++) {
        runningSum += curr[(k + n) % n];
      }
      for (let i = 0; i < n; i++) {
        next[i] = runningSum * inv;
        const removeIdx = (i - radius + n) % n;
        const addIdx = (i + radius + 1) % n;
        runningSum += curr[addIdx] - curr[removeIdx];
      }
      const tmp = curr;
      curr = next;
      next = tmp;
    }
    return curr;
  };

  const smoothCurves = smoothCircular(segments.map((s) => s.curve), 18, 4);
  const smoothPitches = smoothCircular(segments.map((s) => s.pitch), 24, 4);
  for (let i = 0; i < n; i++) {
    segments[i].curve = smoothCurves[i];
    segments[i].pitch = smoothPitches[i];
  }

  return segments;
}

export default function RaceCanvas({ currentCar, currentTrack, difficulty, onRaceFinished, onExit, onRestart, onRecordingReady }: RaceCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // Game states
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const isPausedRef = useRef<boolean>(false);
  const pauseStartedAtRef = useRef<number>(0);
  const [isCountdown, setIsCountdown] = useState<boolean>(true);
  const isCountdownRef = useRef<boolean>(true);
  const [countdownText, setCountdownText] = useState<string>("FORMATION READY");
  const [countdownLights, setCountdownLights] = useState<number>(1);
  const [cameraView, setCameraView] = useState<"chase" | "cockpit" | "hood">("chase");
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [transmissionMode, setTransmissionMode] = useState<"Auto" | "Manual">("Auto");
  const racePositionRef = useRef<number>(6);

  // Gameplay Video + Audio Recording state
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const isRecordingRef = useRef<boolean>(false);
  const [recordingSec, setRecordingSec] = useState<number>(0);
  const [recordedClip, setRecordedClip] = useState<RecordedClip | null>(null);
  const recordedClipRef = useRef<RecordedClip | null>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingElapsedMsRef = useRef<number>(0);
  const recordingSegmentStartRef = useRef<number>(0);
  const recordingHandOffRef = useRef<boolean>(false);
  const recordingAutoPauseRef = useRef<boolean>(true);
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const onRecordingReadyRef = useRef<((clip: RecordedClip) => void) | undefined>(onRecordingReady);
  onRecordingReadyRef.current = onRecordingReady;
  
  // VTOL Flight Mode for Tesla / Flying Cars & Vehicle Dynamics (starts grounded on track)
  const [isFlightMode, setIsFlightMode] = useState<boolean>(false);
  const isFlightModeRef = useRef<boolean>(false);
  const flightAltitudeRef = useRef<number>(0);
  const targetFlightAltitudeRef = useRef<number>(0);
  const carYawAngleRef = useRef<number>(0);
  const worldHeadingRef = useRef<number>(0);
  const steerInputRef = useRef<number>(0);
  const lateralVelRef = useRef<number>(0);
  const bodyRollRef = useRef<number>(0);
  const isRejoiningTrackRef = useRef<boolean>(false);
  const [isOffTrack, setIsOffTrack] = useState<boolean>(false);
  const [flightAltDisplay, setFlightAltDisplay] = useState<number>(0);
  const threeTeslaThrusterPlumesRef = useRef<THREE.Mesh[]>([]);
  const threeTeslaCanardsRef = useRef<THREE.Mesh[]>([]);
  const threeTeslaAuraRef = useRef<THREE.Mesh | null>(null);
  const threePlayerShadowRef = useRef<THREE.Mesh | null>(null);

  useEffect(() => {
    setIsFlightMode(false);
    isFlightModeRef.current = false;
    flightAltitudeRef.current = 0;
    targetFlightAltitudeRef.current = 0;
    setFlightAltDisplay(0);
  }, [currentCar]);

  // Race statistics
  const [racePosition, setRacePosition] = useState<number>(5);
  const [currentSector, setCurrentSector] = useState<1 | 2 | 3>(1);
  const [sectorTimes, setSectorTimes] = useState<SectorTime>({ sector1: null, sector2: null, sector3: null });
  const [liveLeaderboard, setLiveLeaderboard] = useState<Array<{ name: string; carName: string; progress: number; distanceLeft: number; finished: boolean }>>([]);
  const [speedRecord, setSpeedRecord] = useState<number>(0);
  const speedRecordRef = useRef<number>(0);
  
  // Audio state
  const audioContextRef = useRef<AudioContext | null>(null);
  const engineOscillatorRef = useRef<OscillatorNode | null>(null);
  const engineGainNodeRef = useRef<GainNode | null>(null);
  const screamerOscillatorRef = useRef<OscillatorNode | null>(null);
  const screamerGainNodeRef = useRef<GainNode | null>(null);
  const tireScreechNodeRef = useRef<OscillatorNode | null>(null);
  const tireScreechGainNodeRef = useRef<GainNode | null>(null);

  // Real voice team radio player (no on-screen text box)
  const teamRadioRef = useRef<TeamRadioPlayer | null>(null);
  const isMutedRef = useRef<boolean>(false);

  // World Solar Challenge energy simulation refs & throttled HUD snapshot
  const isSolarMode = !!(currentTrack.isSolarChallenge || currentCar.isSolarCar);
  const solarSocRef = useRef<number>(82); // % battery state of charge
  const solarModeRef = useRef<"eco" | "cruise" | "boost">("cruise");
  const solarLowBattRef = useRef<boolean>(false);
  const lastSolarHudUpdateRef = useRef<number>(0);
  const [solarHud, setSolarHud] = useState<{
    soc: number;
    irradiance: number;
    inKw: number;
    outKw: number;
    netKw: number;
    driveMode: "eco" | "cruise" | "boost";
    controlStop: string;
    lowBattery: boolean;
  }>({
    soc: 82,
    irradiance: 980,
    inKw: 1.42,
    outKw: 0,
    netKw: 1.42,
    driveMode: "cruise",
    controlStop: "Darwin Start",
    lowBattery: false,
  });

  // Screen shake HUD feedback ref/state
  const [screenShakeAmount, setScreenShakeAmount] = useState<number>(0);

  // Keyboard references for instant access in loop
  const keysPressedRef = useRef<{ [key: string]: boolean }>({});
  
  // Simulation variables (ref-based for high performance RAF loop)
  const trackPositionRef = useRef<number>(0); // how far player has driven along Z coordinate
  const playerXRef = useRef<number>(0); // -1 (left) to 1 (right)
  const speedRef = useRef<number>(0); // speed in km/h
  const rmpRef = useRef<number>(1000); // virtual engine RPM
  const gearRef = useRef<number>(1); // current gear 1-7
  const accelerationTimeRef = useRef<number>(0);
  const lapCountRef = useRef<number>(1);
  const lapTimesRef = useRef<number[]>([]);
  const currentLapStartTimeRef = useRef<number>(0);
  const currentSectorStartTimeRef = useRef<number>(0);
  const countdownTimerRef = useRef<number>(4); // count down triggers
  const completedLapsRef = useRef<number>(0);
  const totalLaps = 2; // Real Racing style quick Cup duel
  
  // Track geometry and dynamic scrolling values
  const segmentsRef = useRef<RoadSegment[]>([]);
  const roadWidth = 1333;
  const segmentLength = 200; // spacing between nodes
  const cameraHeight = 850;
  const drawDistance = 250; // visible segments ahead
  const centrifugalForce = 0.35; // corner slide multiplier
  
  // AI drivers configuration
  const aiDriversRef = useRef<AIDriver[]>([]);
  const totalTrackLengthZ = currentTrack.segmentCount * segmentLength;

  // Track the crew chief requests to throttle/avoid overload
  const lastRadioTriggerTimeRef = useRef<number>(0);

  // Three.js visual simulation refs
  const threeRendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const threeSceneRef = useRef<THREE.Scene | null>(null);
  const threeCameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const threePointsRef = useRef<THREE.Vector3[] | null>(null);
  const builtTrackRef = useRef<{ updateLapSeam: (playerWrappedZ: number) => void } | null>(null);
  const prevWrappedLapRef = useRef<number>(0);
  const threePlayerCarRef = useRef<THREE.Group | null>(null);
  const threeAICarsRef = useRef<THREE.Group[]>([]);
  const threeBrakeRefs = useRef<THREE.Mesh[]>([]);
  const threePlayerWheelsRef = useRef<THREE.Group[]>([]);
  const threeAIWheelsRef = useRef<THREE.Group[][]>([]);
  const threeSunLightRef = useRef<THREE.DirectionalLight | null>(null);
  const threeSkyGroupRef = useRef<THREE.Group | null>(null);
  const threeSparkGroupsRef = useRef<{
    pointsMesh: THREE.Points;
    velocities: { x: number; y: number; z: number }[];
    age: number;
    maxAge: number;
  }[]>([]);
  const collisionFXRef = useRef<CollisionFXManager | null>(null);
  const playerImpactRef = useRef<CarImpactSpring>(createImpactSpring());
  const aiImpactsRef = useRef<CarImpactSpring[]>([
    createImpactSpring(),
    createImpactSpring(),
    createImpactSpring(),
    createImpactSpring(),
    createImpactSpring(),
  ]);
  const cameraJoltRef = useRef<number>(0);
  const cameraFovPunchRef = useRef<number>(0);
  const cameraLookTargetRef = useRef<THREE.Vector3 | null>(null);
  const lastBarrierScrapeRef = useRef<number>(0);
  const lastClashTimeRef = useRef<number>(0);

  // Cockpit view steering wheel & telemetry refs
  const steeringWheelRef = useRef<HTMLDivElement | null>(null);
  const steerAngleRef = useRef<number>(0);
  const wheelGearRef = useRef<HTMLSpanElement | null>(null);
  const wheelSpeedRef = useRef<HTMLSpanElement | null>(null);
  const wheelRpmRef = useRef<HTMLSpanElement | null>(null);

  // Setup decoupled WebGL three.js context independently of frequent timing updates
  useEffect(() => {
    if (!isPlaying) {
      if (threeRendererRef.current) {
        threeRendererRef.current.dispose();
        threeRendererRef.current = null;
      }
      threeSceneRef.current = null;
      threeCameraRef.current = null;
      threePointsRef.current = null;
      threePlayerCarRef.current = null;
      threeAICarsRef.current = [];
      threeBrakeRefs.current = [];
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    const w = containerRef.current?.clientWidth || 1200;
    const h = containerRef.current?.clientHeight || 800;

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
      renderer.toneMappingExposure = 1.12;
      renderer.setSize(w, h, false);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap; // Stunning smooth shadows
      threeRendererRef.current = renderer;
    } catch (err) {
      console.warn("WebGLRenderer initialization failed in RaceCanvas:", err);
      return;
    }

    const handleResize = () => {
      const pCanvas = canvasRef.current;
      const pContainer = containerRef.current;
      const pCamera = threeCameraRef.current;
      const pRenderer = threeRendererRef.current;
      if (!pCanvas || !pContainer || !pCamera || !pRenderer) return;

      const newW = pContainer.clientWidth;
      const newH = pContainer.clientHeight;

      pCamera.aspect = newW / newH;
      pCamera.updateProjectionMatrix();

      pRenderer.setSize(newW, newH, false);
    };

    window.addEventListener("resize", handleResize);
    setTimeout(handleResize, 50);
    
    // Define stunning, bright daytime color gradients tailored to each track
    let daySkyStart = "#38bdf8"; // Default electric sky blue
    let daySkyEnd = "#bae6fd";   // Default light horizon blue
    let daySunColor = "#fef08a";  // Bright radiant sun yellow
    
    if (currentTrack.id === "spa") {
      daySkyStart = "#0ea5e9"; // Spa forest day blue
      daySkyEnd = "#f0fdf4";   // forest mist light green-white
    } else if (currentTrack.id === "monza") {
      daySkyStart = "#1d4ed8"; // Monza bright azure
      daySkyEnd = "#e0f2fe";   // warm white-blue
      daySunColor = "#fef9c3"; // brilliant hot sun
    } else if (currentTrack.id === "silverstone") {
      daySkyStart = "#4ea7fc"; // Silverstone wind-swept blue
      daySkyEnd = "#e2e8f0";   // silver grey misty horizon
    } else if (currentTrack.id === "bathurst") {
      daySkyStart = "#0284c7"; // Blue outback sky
      daySkyEnd = "#fff7ed";   // dusty warm orange-white horizon
      daySunColor = "#ffe082";
    } else if (currentTrack.id === "suzuka") {
      daySkyStart = "#4338ca"; // Japanese afternoon indigo elements
      daySkyEnd = "#fae8ff";   // lavender cyber haze
    } else if (currentTrack.id === "stuart_highway") {
      daySkyStart = "#0369a1"; // Blazing Australian Outback sky blue
      daySkyEnd = "#fde68a";   // Warm golden desert horizon haze
      daySunColor = "#fffbeb"; // Intense desert zenith sun
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(daySkyEnd);
    scene.fog = new THREE.FogExp2(daySkyEnd, 0.00015);
    threeSceneRef.current = scene;
    
    const camera = new THREE.PerspectiveCamera(52, w / h, 5, 45000);
    threeCameraRef.current = camera;

    // Create 3D Sky Dome system
    const skyGroup = new THREE.Group();
    
    // 1. Day Sky Dome sphere with canvas vertical gradient texture
    const skyCanvas = document.createElement("canvas");
    skyCanvas.width = 128;
    skyCanvas.height = 128;
    const skyCtx = skyCanvas.getContext("2d");
    if (skyCtx) {
      const grad = skyCtx.createLinearGradient(0, 0, 0, 128);
      grad.addColorStop(0, daySkyStart);
      grad.addColorStop(1, daySkyEnd);
      skyCtx.fillStyle = grad;
      skyCtx.fillRect(0, 0, 128, 128);
    }
    const skyTexture = new THREE.CanvasTexture(skyCanvas);
    skyTexture.colorSpace = THREE.SRGBColorSpace;

    const skyGeom = new THREE.SphereGeometry(38000, 32, 24);
    const skyMat = new THREE.MeshBasicMaterial({
      map: skyTexture,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false
    });
    const skyMesh = new THREE.Mesh(skyGeom, skyMat);
    skyGroup.add(skyMesh);

    // 2. High-performance beautiful fluffy white day clouds
    const cloudCount = 120;
    const cloudGeom = new THREE.BufferGeometry();
    const cloudPositions = new Float32Array(cloudCount * 3);
    for (let i = 0; i < cloudCount; i++) {
      const r = 24000 + Math.random() * 10000;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 0.7); // keep cloud particles in upper hemisphere
      cloudPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      cloudPositions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      cloudPositions[i * 3 + 2] = r * Math.cos(phi);
    }
    cloudGeom.setAttribute("position", new THREE.BufferAttribute(cloudPositions, 3));
    const cloudMat = new THREE.PointsMaterial({
      color: "#ffffff",
      size: 3200, // Large fluffy overlapping cloud-puffs
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.35,
      fog: false
    });
    const clouds = new THREE.Points(cloudGeom, cloudMat);
    skyGroup.add(clouds);

    // 3. Bright golden daylight sun orb and glow rings
    const celestialGeom = new THREE.SphereGeometry(2200, 24, 24);
    const celestialMat = new THREE.MeshBasicMaterial({
      color: daySunColor,
      fog: false
    });
    const celestialMesh = new THREE.Mesh(celestialGeom, celestialMat);
    celestialMesh.position.set(-8000, 15000, -25000);
    skyGroup.add(celestialMesh);

    const glowGeom = new THREE.RingGeometry(2200, 6800, 32);
    const glowMat = new THREE.MeshBasicMaterial({
      color: "#ffffff",
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.32,
      fog: false
    });
    const glowMesh = new THREE.Mesh(glowGeom, glowMat);
    glowMesh.position.copy(celestialMesh.position);
    glowMesh.lookAt(0, 0, 0);
    skyGroup.add(glowMesh);

    scene.add(skyGroup);
    threeSkyGroupRef.current = skyGroup;
    
    // Procedural studio environment reflections so car clearcoat paint & alloy rims shine brightly
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // Warm/cool outdoor racing daylight rig
    const hemiLight = new THREE.HemisphereLight(daySkyStart, "#334155", 0.95);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight("#fffbeb", 2.6); // Intense warm golden sunlight
    sunLight.position.set(2000, 4500, 1000);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 100;
    sunLight.shadow.camera.far = 16000;
    const shadowFrustum = 5000;
    sunLight.shadow.camera.left = -shadowFrustum;
    sunLight.shadow.camera.right = shadowFrustum;
    sunLight.shadow.camera.top = shadowFrustum;
    sunLight.shadow.camera.bottom = -shadowFrustum;
    sunLight.shadow.bias = -0.0003;
    scene.add(sunLight);
    threeSunLightRef.current = sunLight;

    const traceColor = currentTrack.curbColorPrimary.startsWith("#") ? currentTrack.curbColorPrimary : `#${currentTrack.curbColorPrimary}`;
    const spotLight = new THREE.DirectionalLight(traceColor, 0.45);
    spotLight.position.set(-1500, 2000, -500);
    scene.add(spotLight);
    
    // Construct 3D spline centerline representation from currentTrack geometry math
    const segments = createTrackSegments(currentTrack, segmentLength);
    segmentsRef.current = segments;

    const points: THREE.Vector3[] = [];
    
    // Pass 1: raw horizontal and vertical centerline coordinates accumulation starting at 0
    let rawCx = 0;
    let rawCy = 0;
    const rawCoords: { x: number; y: number }[] = [];
    rawCoords.push({ x: 0, y: 0 });

    for (let i = 1; i < segments.length; i++) {
      rawCx += segments[i - 1].curve * 17;
      rawCy += (segments[i - 1].pitch || 0) * 0.15;
      rawCoords.push({ x: rawCx, y: rawCy });
    }

    // Total accumulated deviation to linearly correct across track segments to close the loop
    const totalCxErr = rawCx + segments[segments.length - 1].curve * 17;
    const totalCyErr = rawCy + (segments[segments.length - 1].pitch || 0) * 0.15;

    // Pass 2: apply linear error correction so track starts and ends exactly at (0,0)
    for (let i = 0; i < segments.length; i++) {
      const correctionRatio = i / segments.length;
      const correctedX = rawCoords[i].x - totalCxErr * correctionRatio;
      const correctedY = rawCoords[i].y - totalCyErr * correctionRatio;
      points.push(new THREE.Vector3(correctedX, correctedY, i * segmentLength));
    }

    // Pass 3: circular Laplacian smoothing over X/Y centerline so corner entries, crests & lap wrap seam are silky smooth
    const len = segments.length;
    for (let pass = 0; pass < 3; pass++) {
      const prevX = points.map((p) => p.x);
      const prevY = points.map((p) => p.y);
      for (let i = 0; i < len; i++) {
        const iM = (i - 1 + len) % len;
        const iP = (i + 1) % len;
        points[i].x = prevX[iM] * 0.25 + prevX[i] * 0.5 + prevX[iP] * 0.25;
        points[i].y = prevY[iM] * 0.25 + prevY[i] * 0.5 + prevY[iP] * 0.25;
      }
    }
    // Re-anchor start/finish cleanly at (0, 0)
    const originX = points[0].x;
    const originY = points[0].y;
    for (let i = 0; i < len; i++) {
      points[i].x -= originX;
      points[i].y -= originY;
    }
    threePointsRef.current = points;

    // Helper to fetch any track coordinate (including wrap-arounds) as a continuous spiral/loop path
    const getTrackPoint = (idx: number): THREE.Vector3 => {
      let wrappedIdx = idx % len;
      if (wrappedIdx < 0) wrappedIdx += len;
      
      const basePoint = points[wrappedIdx];
      const lapOffset = Math.floor(idx / len);
      
      if (lapOffset === 0) {
        return basePoint;
      } else {
        const offsetPoint = basePoint.clone();
        offsetPoint.z += lapOffset * len * segmentLength;
        return offsetPoint;
      }
    };

    // Pre-calculate smooth boundary vectors using wider chord (±3 segments) to eliminate facet kinks
    const boundaryVectors: { right: THREE.Vector3; dir: THREE.Vector3 }[] = [];
    for (let i = 0; i < len; i++) {
      const pNext = getTrackPoint(i + 3);
      const pPrev = getTrackPoint(i - 3);
      
      const dir = new THREE.Vector3().subVectors(pNext, pPrev).normalize();
      const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
      boundaryVectors.push({ right, dir });
    }

    // High-fidelity procedural motorsport circuit (textured asphalt, curbs, gravel traps, barriers, gantry, grandstands, forest, hills)
    const builtTrack = buildRealisticTrack(
      scene,
      renderer,
      currentTrack,
      points,
      segments,
      boundaryVectors,
      roadWidth,
      segmentLength
    );
    builtTrackRef.current = builtTrack;
    
    // Player Car High-Fidelity Sculpted 3D Model (scaled from real-world meters to track coordinates)
    const CAR_SCALE = 90;
    const builtCarDisposers: BuiltCarModel[] = [];

    const pGroup = new THREE.Group();
    const builtPlayer = buildCarModel(currentCar);
    builtCarDisposers.push(builtPlayer);

    const carModel = builtPlayer.group;
    carModel.name = "carModel";
    carModel.rotation.y = 0; // +Z is front, matching Object3D.lookAt forward direction down the track
    carModel.scale.setScalar(CAR_SCALE);
    pGroup.add(carModel);

    // Move soft radial contact shadow onto pGroup so it stays flush on tarmac during VTOL flight hover
    builtPlayer.group.remove(builtPlayer.shadowPlate);
    builtPlayer.shadowPlate.scale.set(CAR_SCALE, CAR_SCALE, CAR_SCALE);
    builtPlayer.shadowPlate.position.y = 1.2;
    pGroup.add(builtPlayer.shadowPlate);
    threePlayerShadowRef.current = builtPlayer.shadowPlate;

    threeBrakeRefs.current = builtPlayer.brakeLightMeshes;
    threeTeslaThrusterPlumesRef.current = builtPlayer.thrusterPlumes;
    threeTeslaCanardsRef.current = builtPlayer.canardWings;
    threeTeslaAuraRef.current = builtPlayer.hoverAura;
    threePlayerWheelsRef.current = builtPlayer.wheelAssemblies;

    scene.add(pGroup);
    threePlayerCarRef.current = pGroup;

    // AI Opponent Cars — each built with its authentic vehicle silhouette from INITIAL_CARS
    const aiGroups: THREE.Group[] = [];
    const aiWheelsList: THREE.Group[][] = [];

    aiDriversRef.current.forEach((ai) => {
      const baseCar = INITIAL_CARS.find((c) => c.id === ai.carId) || INITIAL_CARS[0];
      const builtAI = buildCarModel(baseCar, { isAI: true, colorOverride: ai.color });
      builtCarDisposers.push(builtAI);

      const aiCGroup = new THREE.Group();
      builtAI.group.name = "aiModel";
      builtAI.group.rotation.y = 0; // +Z forward along track
      builtAI.group.scale.setScalar(CAR_SCALE);
      aiCGroup.add(builtAI.group);

      scene.add(aiCGroup);
      aiGroups.push(aiCGroup);
      aiWheelsList.push(builtAI.wheelAssemblies);
    });
    threeAICarsRef.current = aiGroups;
    threeAIWheelsRef.current = aiWheelsList;

    // Immediately place player car and camera on track centerline for frame 0
    const p0 = points[0] || new THREE.Vector3(0, 0, 0);
    const p1 = points[1] || new THREE.Vector3(0, 0, segmentLength);
    const forward0 = new THREE.Vector3().subVectors(p1, p0).normalize();
    pGroup.position.copy(p0);
    pGroup.lookAt(new THREE.Vector3().addVectors(p0, forward0));

    const initCamPos = p0.clone().sub(forward0.clone().multiplyScalar(360));
    initCamPos.y += 180;
    camera.position.copy(initCamPos);
    camera.lookAt(p0.x, p0.y + 45, p0.z);

    // Immediately place AI cars on starting grid slots ahead (interpolated to match painted grid boxes)
    aiDriversRef.current.forEach((ai, idx) => {
      const aiCGroup = aiGroups[idx];
      if (aiCGroup) {
        const segF = ai.position / segmentLength;
        const aiIdx = Math.floor(segF) % segments.length;
        const frac = segF - Math.floor(segF);
        const aiCur = points[aiIdx];
        const aiNxt = getTrackPoint(aiIdx + 1);
        const aiSlotPos = new THREE.Vector3().lerpVectors(aiCur, aiNxt, frac);
        const aiFwd = new THREE.Vector3().subVectors(aiNxt, aiCur).normalize();
        const aiRgt = new THREE.Vector3().crossVectors(aiFwd, new THREE.Vector3(0, 1, 0)).normalize();
        const aiPos = aiSlotPos.addScaledVector(aiRgt, ai.lane * roadWidth * 1.05);
        aiCGroup.position.copy(aiPos);
        aiCGroup.lookAt(new THREE.Vector3().addVectors(aiPos, aiFwd));
      }
    });
    
    const fxManager = new CollisionFXManager(scene);
    collisionFXRef.current = fxManager;

    renderer.render(scene, camera);
    containerRef.current?.setAttribute("data-scene-ready", "1");

    return () => {
      containerRef.current?.removeAttribute("data-scene-ready");
      window.removeEventListener("resize", handleResize);
      fxManager.dispose();
      collisionFXRef.current = null;
      builtTrackRef.current = null;
      builtTrack.dispose();
      builtCarDisposers.forEach((c) => c.dispose());
      envRT.dispose();
      if (threeRendererRef.current) {
        try {
          threeRendererRef.current.dispose();
        } catch (err) {}
        threeRendererRef.current = null;
      }
      threeSceneRef.current = null;
      threeCameraRef.current = null;
      threePointsRef.current = null;
      threePlayerCarRef.current = null;
      threeAICarsRef.current = [];
      threeBrakeRefs.current = [];
      threePlayerWheelsRef.current = [];
      threeAIWheelsRef.current = [];
      threeTeslaThrusterPlumesRef.current = [];
      threeTeslaCanardsRef.current = [];
      threeTeslaAuraRef.current = null;
      threePlayerShadowRef.current = null;
      threeSunLightRef.current = null;
      threeSkyGroupRef.current = null;
      threeSparkGroupsRef.current = [];
    };
  }, [isPlaying, currentTrack, currentCar]);

  // Initialize Track Data
  useEffect(() => {
    const segments = createTrackSegments(currentTrack, segmentLength);
    segmentsRef.current = segments;

    // Iconic staggered 2x2 starting grid formation (P1 pole front-left down to P6 player back-right)
    const racers = isSolarMode
      ? [
          { name: "Innoptus Solar", skill: 1.06, carId: "solar_nuna", carName: "Infinite Solar", color: "#0284c7", startZ: 1800, lane: -0.36 }, // P1
          { name: "Tokai Challenger", skill: 1.02, carId: "solar_sunswift", carName: "Tokai 2026", color: "#dc2626", startZ: 1440, lane: 0.36 }, // P2
          { name: "Michigan Solar", skill: 0.98, carId: "solar_nuna", carName: "Astrum", color: "#1e3a8a", startZ: 1080, lane: -0.36 },          // P3
          { name: "Agoria Solar", skill: 0.94, carId: "solar_sunswift", carName: "BluePoint", color: "#0f172a", startZ: 720, lane: 0.36 },      // P4
          { name: "Sunswift UNSW", skill: 0.91, carId: "solar_sunswift", carName: "Sunswift 7", color: "#eab308", startZ: 360, lane: -0.36 }   // P5
        ]
      : [
          { name: "M. Verstappen", skill: 1.15, carId: "aston_valkyrie", carName: "AMR Valkyrie", color: "#1e3a8a", startZ: 1800, lane: -0.36 }, // P1
          { name: "L. Hamilton", skill: 1.10, carId: "mclaren_p1", carName: "P1 GTR", color: "#f97316", startZ: 1440, lane: 0.36 },          // P2
          { name: "C. Leclerc", skill: 1.05, carId: "ferrari_laferrari", carName: "LaFerrari", color: "#ef4444", startZ: 1080, lane: -0.36 }, // P3
          { name: "S. Vettel", skill: 0.98, carId: "porsche_911", carName: "911 GT3 RS", color: "#22c55e", startZ: 720, lane: 0.36 },         // P4
          { name: "L. Norris", skill: 0.95, carId: "porsche_911", carName: "911 GT3 RS", color: "#eab308", startZ: 360, lane: -0.36 }         // P5
        ];

    // Reset solar challenge battery & drive mode on race init
    solarSocRef.current = 82;
    solarModeRef.current = "cruise";
    solarLowBattRef.current = false;

    aiDriversRef.current = racers.map(r => ({
      name: r.name,
      difficulty: r.skill,
      carId: r.carId,
      carName: r.carName,
      color: r.color,
      position: r.startZ,
      lane: r.lane,
      speed: 0,
      lap: 1,
      finished: false
    }));

    trackPositionRef.current = 0; // P6 (Row 3 Right)
    prevWrappedLapRef.current = 0;
    cameraLookTargetRef.current = null;
    playerXRef.current = 0.36;
    worldHeadingRef.current = 0;
    carYawAngleRef.current = 0;
    steerInputRef.current = 0;
    lateralVelRef.current = 0;
    bodyRollRef.current = 0;
    speedRef.current = 0;
    rmpRef.current = 1000;
    gearRef.current = 1;
    lapCountRef.current = 1;
    completedLapsRef.current = 0;
    lapTimesRef.current = [];
    currentLapStartTimeRef.current = Date.now();
    currentSectorStartTimeRef.current = Date.now();
  }, [currentTrack, currentCar]);

  // Initialize & dispose F1 team radio voice player
  useEffect(() => {
    const player = new TeamRadioPlayer();
    teamRadioRef.current = player;
    const unlockRadio = () => player.unlock();
    window.addEventListener("pointerdown", unlockRadio, { once: true });
    window.addEventListener("keydown", unlockRadio, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlockRadio);
      window.removeEventListener("keydown", unlockRadio);
      player.dispose();
      teamRadioRef.current = null;
    };
  }, []);

  // Audio Synthesizer Controls
  const toggleMute = () => {
    const nextMuted = !isMuted;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    if (nextMuted) {
      teamRadioRef.current?.stop();
      if (engineGainNodeRef.current) engineGainNodeRef.current.gain.value = 0;
      if (tireScreechGainNodeRef.current) tireScreechGainNodeRef.current.gain.value = 0;
    } else {
      teamRadioRef.current?.unlock();
      if (engineGainNodeRef.current) engineGainNodeRef.current.gain.value = 0.15;
    }
  };

  const setVirtualKey = (codes: string[], pressed: boolean) => {
    codes.forEach((k) => {
      keysPressedRef.current[k] = pressed;
    });
  };

  const discardRecordedClip = () => {
    const existing = recordedClipRef.current;
    if (existing) {
      URL.revokeObjectURL(existing.url);
    }
    recordedClipRef.current = null;
    setRecordedClip(null);
  };

  const stopRecording = (options?: { handOff?: boolean; pauseForPreview?: boolean }) => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    recordingHandOffRef.current = !!options?.handOff;
    recordingAutoPauseRef.current = options?.pauseForPreview !== false;

    if (recordingSegmentStartRef.current > 0) {
      recordingElapsedMsRef.current += Math.max(0, Date.now() - recordingSegmentStartRef.current);
      recordingSegmentStartRef.current = 0;
    }

    try {
      recorder.stop();
    } catch {
      isRecordingRef.current = false;
      setIsRecording(false);
    }
  };

  const startRecording = () => {
    const canvas = canvasRef.current as (HTMLCanvasElement & { captureStream?: (frameRate?: number) => MediaStream }) | null;
    if (!canvas || typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
      setRecordingError("Recording is not supported in this browser.");
      setTimeout(() => setRecordingError(null), 3500);
      return;
    }

    // Clear previous un-saved preview clip before starting a new take
    if (recordedClipRef.current) {
      discardRecordedClip();
    }

    try {
      const videoStream = canvas.captureStream(60);
      const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
      const audioDest = audioDestRef.current;
      if (audioDest && audioDest.stream) {
        tracks.push(...audioDest.stream.getAudioTracks());
      }
      const combined = new MediaStream(tracks);
      const mimeType = pickSupportedMimeType();
      const options: MediaRecorderOptions = mimeType
        ? { mimeType, videoBitsPerSecond: 6_000_000 }
        : { videoBitsPerSecond: 6_000_000 };

      const recorder = new MediaRecorder(combined, options);
      recordedChunksRef.current = [];
      recordingStreamRef.current = videoStream;
      recordingElapsedMsRef.current = 0;
      recordingSegmentStartRef.current = isPausedRef.current ? 0 : Date.now();
      recordingHandOffRef.current = false;
      recordingAutoPauseRef.current = true;
      setRecordingSec(0);
      setRecordingError(null);

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const chunks = recordedChunksRef.current;
        recordedChunksRef.current = [];
        const usedMime = recorder.mimeType || mimeType || "video/webm";

        // Stop only video tracks created by captureStream (leave live audio destination active)
        recordingStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
        recordingStreamRef.current = null;
        mediaRecorderRef.current = null;
        isRecordingRef.current = false;
        setIsRecording(false);

        const durationSec = Math.max(1, Math.round(recordingElapsedMsRef.current / 1000));
        if (chunks.length === 0) return;

        const blob = new Blob(chunks, { type: usedMime });
        const clip: RecordedClip = {
          url: URL.createObjectURL(blob),
          filename: buildRecordingFilename(currentTrack.name, currentCar.name, usedMime),
          mimeType: usedMime,
          sizeBytes: blob.size,
          durationSec,
          createdAt: Date.now(),
        };

        if (recordingHandOffRef.current && onRecordingReadyRef.current) {
          onRecordingReadyRef.current(clip);
          return;
        }

        recordedClipRef.current = clip;
        setRecordedClip(clip);

        // Pause simulation so player can preview safely without running off-track
        if (recordingAutoPauseRef.current && !isPausedRef.current) {
          isPausedRef.current = true;
          setIsPaused(true);
          pauseStartedAtRef.current = Date.now();
          keysPressedRef.current = {};
          if (engineGainNodeRef.current) engineGainNodeRef.current.gain.value = 0;
          if (tireScreechGainNodeRef.current) tireScreechGainNodeRef.current.gain.value = 0;
          if (screamerGainNodeRef.current) screamerGainNodeRef.current.gain.value = 0;
        }
      };

      recorder.onerror = () => {
        setRecordingError("Recording encountered an error.");
        setTimeout(() => setRecordingError(null), 3500);
        isRecordingRef.current = false;
        setIsRecording(false);
        mediaRecorderRef.current = null;
      };

      recorder.start(250);
      mediaRecorderRef.current = recorder;
      isRecordingRef.current = true;
      setIsRecording(true);
      if (isPausedRef.current && recorder.state === "recording") {
        recorder.pause();
      }
    } catch {
      setRecordingError("Could not start video recording.");
      setTimeout(() => setRecordingError(null), 3500);
    }
  };

  const toggleRecording = () => {
    if (isRecordingRef.current) {
      stopRecording({ handOff: false, pauseForPreview: true });
    } else {
      startRecording();
    }
  };

  // Update live REC timer while recording and unpaused
  useEffect(() => {
    if (!isRecording) return;
    const id = setInterval(() => {
      const liveMs =
        recordingElapsedMsRef.current +
        (recordingSegmentStartRef.current > 0 ? Math.max(0, Date.now() - recordingSegmentStartRef.current) : 0);
      setRecordingSec(Math.floor(liveMs / 1000));
    }, 250);
    return () => clearInterval(id);
  }, [isRecording]);

  // Ensure active recorder & un-handed-off Object URLs are cleaned up on unmount
  useEffect(() => {
    return () => {
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recordingAutoPauseRef.current = false;
        try {
          recorder.stop();
        } catch {}
      }
      recordingStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
      recordingStreamRef.current = null;
      if (recordedClipRef.current && !recordingHandOffRef.current) {
        URL.revokeObjectURL(recordedClipRef.current.url);
        recordedClipRef.current = null;
      }
    };
  }, []);

  const togglePause = () => {
    if (!isPlaying) return;
    const next = !isPausedRef.current;
    isPausedRef.current = next;
    setIsPaused(next);
    const recorder = mediaRecorderRef.current;
    if (next) {
      pauseStartedAtRef.current = Date.now();
      keysPressedRef.current = {};
      if (engineGainNodeRef.current) engineGainNodeRef.current.gain.value = 0;
      if (tireScreechGainNodeRef.current) tireScreechGainNodeRef.current.gain.value = 0;
      if (screamerGainNodeRef.current) screamerGainNodeRef.current.gain.value = 0;
      if (recorder && recorder.state === "recording") {
        try { recorder.pause(); } catch {}
        if (recordingSegmentStartRef.current > 0) {
          recordingElapsedMsRef.current += Math.max(0, Date.now() - recordingSegmentStartRef.current);
          recordingSegmentStartRef.current = 0;
        }
      }
    } else {
      const pausedMs = Math.max(0, Date.now() - pauseStartedAtRef.current);
      if (currentLapStartTimeRef.current > 0) currentLapStartTimeRef.current += pausedMs;
      if (currentSectorStartTimeRef.current > 0) currentSectorStartTimeRef.current += pausedMs;
      if (!isMutedRef.current && engineGainNodeRef.current) engineGainNodeRef.current.gain.value = 0.15;
      if (recorder && recorder.state === "paused") {
        try { recorder.resume(); } catch {}
        recordingSegmentStartRef.current = Date.now();
      }
    }
  };

  // Keyboard Event Listeners
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const gameKeys = ["Space", " ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyS", "KeyA", "KeyD"];
      if (gameKeys.includes(e.code) || gameKeys.includes(e.key)) {
        e.preventDefault();
      }

      if ((e.code === "Escape" || e.code === "KeyP" || e.key.toLowerCase() === "p") && !e.repeat) {
        if (recordedClipRef.current) {
          const clip = recordedClipRef.current;
          if (onRecordingReadyRef.current) {
            onRecordingReadyRef.current(clip);
          } else {
            URL.revokeObjectURL(clip.url);
          }
          recordedClipRef.current = null;
          setRecordedClip(null);
        }
        togglePause();
        return;
      }

      if ((e.code === "KeyV" || e.key.toLowerCase() === "v") && !e.repeat) {
        toggleRecording();
        return;
      }

      if (isPausedRef.current) return;

      keysPressedRef.current[e.code] = true;
      keysPressedRef.current[e.key.toLowerCase()] = true;

      // Handle manual gear shifts and views directly on keypress
      if (!e.repeat && (KEYS.SHIFT_UP.includes(e.code) || KEYS.SHIFT_UP.includes(e.key))) {
        if (transmissionMode === "Manual" && gearRef.current < 7) {
          gearRef.current += 1;
          rmpRef.current = Math.max(2500, rmpRef.current - 3500); // realistic drop in rpm on higher gear ratio
        }
      }
      if (!e.repeat && (KEYS.SHIFT_DOWN.includes(e.code) || KEYS.SHIFT_DOWN.includes(e.key))) {
        if (transmissionMode === "Manual" && gearRef.current > 1) {
          gearRef.current -= 1;
          rmpRef.current = Math.min(8400, rmpRef.current + 3200); // realistic rise in rpm on downshift
        }
      }
      if (!e.repeat && KEYS.CAMERA.includes(e.key)) {
        setCameraView(prev => {
          if (prev === "chase") return "cockpit";
          if (prev === "cockpit") return "hood";
          return "chase";
        });
      }
      if (!e.repeat && (KEYS.FLIGHT.includes(e.code) || KEYS.FLIGHT.includes(e.key))) {
        if (currentCar.isFlyingCar) {
          setIsFlightMode(prev => {
            const next = !prev;
            isFlightModeRef.current = next;
            targetFlightAltitudeRef.current = next ? 80 : 0;
            return next;
          });
        }
      }
      if (!e.repeat && (KEYS.REJOIN.includes(e.code) || KEYS.REJOIN.includes(e.key))) {
        isRejoiningTrackRef.current = true;
      }
      if (!e.repeat && isSolarMode && (e.code === "KeyB" || e.key.toLowerCase() === "b")) {
        const order: Array<"eco" | "cruise" | "boost"> = ["eco", "cruise", "boost"];
        const nextMode = order[(order.indexOf(solarModeRef.current) + 1) % order.length];
        solarModeRef.current = nextMode;
        setSolarHud((prev) => ({ ...prev, driveMode: nextMode }));
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keysPressedRef.current[e.code] = false;
      keysPressedRef.current[e.key.toLowerCase()] = false;
    };

    const handleBlur = () => {
      keysPressedRef.current = {};
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, [transmissionMode, currentCar, isPlaying, isSolarMode]);

  // Launch HTML5 Web Audio Synthesizer
  const initSynth = () => {
    try {
      if (audioContextRef.current && audioContextRef.current.state !== "closed") {
        cleanupSynth();
      }
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      
      const ctx = new AudioCtx();
      audioContextRef.current = ctx;

      // Tap Web Audio stream so gameplay recordings include engine, screech, crash & start beeps
      try {
        audioDestRef.current = ctx.createMediaStreamDestination();
      } catch {
        audioDestRef.current = null;
      }
      const audioDest = audioDestRef.current;

      const isTesla = currentCar.isFlyingCar || currentCar.brand === "Tesla" || isSolarMode;

      // 1. Core Engine Oscillator Setup (Lower register mechanical roar / Electric turbine hum)
      const engineOsc = ctx.createOscillator();
      engineOsc.type = isTesla ? "sine" : "sawtooth";
      
      const engineGain = ctx.createGain();
      engineGain.gain.value = isMuted ? 0 : 0.10;

      // Low pass filter
      const filter = ctx.createBiquadFilter();
      filter.type = isTesla ? "bandpass" : "lowpass";
      filter.frequency.value = isTesla ? 1200 : 850;

      engineOsc.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(ctx.destination);
      if (audioDest) engineGain.connect(audioDest);
      
      engineOsc.start();
      engineOscillatorRef.current = engineOsc;
      engineGainNodeRef.current = engineGain;

      // 1b. HIGH-PITCHED SCREAMER HARMONIC (F1 scream / SpaceX plasma thruster roar)
      const screamerOsc = ctx.createOscillator();
      screamerOsc.type = isTesla ? "sawtooth" : "triangle";
      
      const screamerGain = ctx.createGain();
      screamerGain.gain.value = 0; // Ramps up on throttle / RPM

      const screamerFilter = ctx.createBiquadFilter();
      screamerFilter.type = "highpass";
      screamerFilter.frequency.value = isTesla ? 500 : 350;

      screamerOsc.connect(screamerFilter);
      screamerFilter.connect(screamerGain);
      screamerGain.connect(ctx.destination);
      if (audioDest) screamerGain.connect(audioDest);

      screamerOsc.start();
      screamerOscillatorRef.current = screamerOsc;
      screamerGainNodeRef.current = screamerGain;

      // 2. Tire Screech setup
      const screechOsc = ctx.createOscillator();
      screechOsc.type = "triangle";
      screechOsc.frequency.value = 580;

      const screechGain = ctx.createGain();
      screechGain.gain.value = 0; // standard off
      
      screechOsc.connect(screechGain);
      screechGain.connect(ctx.destination);
      if (audioDest) screechGain.connect(audioDest);
      screechOsc.start();
      
      tireScreechNodeRef.current = screechOsc;
      tireScreechGainNodeRef.current = screechGain;
    } catch (e) {
      console.warn("Failed to host web audio context", e);
    }
  };

  // Close Synth safely without unhandled 'Context is closed' rejections
  const cleanupSynth = () => {
    const engineOsc = engineOscillatorRef.current;
    const screamerOsc = screamerOscillatorRef.current;
    const screechOsc = tireScreechNodeRef.current;
    const ctx = audioContextRef.current;

    engineOscillatorRef.current = null;
    screamerOscillatorRef.current = null;
    tireScreechNodeRef.current = null;
    engineGainNodeRef.current = null;
    screamerGainNodeRef.current = null;
    tireScreechGainNodeRef.current = null;
    audioDestRef.current = null;
    audioContextRef.current = null;

    if (engineOsc) {
      try { engineOsc.stop(); } catch {}
    }
    if (screamerOsc) {
      try { screamerOsc.stop(); } catch {}
    }
    if (screechOsc) {
      try { screechOsc.stop(); } catch {}
    }
    if (ctx && ctx.state !== "closed") {
      try {
        ctx.close().catch(() => {});
      } catch {}
    }
  };

  // Synthesize harsh grinding impact collision crash sound purely from Web Audio context
  const playClashSynthAudio = () => {
    const ctx = audioContextRef.current;
    if (!ctx || ctx.state === "closed" || isMuted) return;
    try {
      const crashOsc = ctx.createOscillator();
      crashOsc.type = "sawtooth";
      crashOsc.frequency.setValueAtTime(140, ctx.currentTime);
      crashOsc.frequency.exponentialRampToValueAtTime(10, ctx.currentTime + 0.35);

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(260, ctx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(50, ctx.currentTime + 0.35);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.32, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);

      crashOsc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      if (audioDestRef.current) gain.connect(audioDestRef.current);

      crashOsc.start();
      crashOsc.stop(ctx.currentTime + 0.38);
    } catch (err) {
      console.warn("Impact audio synth error:", err);
    }
  };

  // Helper to resolve exact world coordinates & track orientation
  const getWorldTrackFrame = (targetZ: number, targetLane: number) => {
    const points = threePointsRef.current;
    const segments = segmentsRef.current;
    if (!points || !segments || segments.length === 0) return null;
    const len = segments.length;
    const wrappedZ = ((targetZ % (len * segmentLength)) + len * segmentLength) % (len * segmentLength);
    const pIdx = Math.floor(wrappedZ / segmentLength) % len;
    const pRatio = (wrappedZ % segmentLength) / segmentLength;
    const pCurrent = points[pIdx];
    let pNext = points[(pIdx + 1) % len];
    if (!pCurrent || !pNext) return null;
    if (pIdx === len - 1) {
      pNext = pNext.clone();
      pNext.z += len * segmentLength;
    }
    const forwardDir = new THREE.Vector3().subVectors(pNext, pCurrent).normalize();
    const rightDir = new THREE.Vector3().crossVectors(forwardDir, new THREE.Vector3(0, 1, 0)).normalize();
    const pos = new THREE.Vector3().lerpVectors(pCurrent, pNext, pRatio);
    pos.addScaledVector(rightDir, targetLane * roadWidth * 1.05);
    return { pos, forwardDir, rightDir };
  };

  // Emit layered 3D collision animation (flash, shockwave, sparks, tumbling debris, smoke)
  const spawn3DClashSparks = (
    targetZ: number,
    targetLane: number,
    severity = 1.0,
    pushSign = 1,
    opponentColor = "#ef4444"
  ) => {
    const fx = collisionFXRef.current;
    if (!fx) return;
    const frame = getWorldTrackFrame(targetZ, targetLane);
    if (!frame) return;
    frame.pos.y += 38;
    const lateralNormal = frame.rightDir.clone().multiplyScalar(pushSign);
    fx.spawnCollision(frame.pos, lateralNormal, frame.forwardDir, severity, currentCar.color, opponentColor);
  };

  // Call Team Crew Chief server endpoint and play real voice over F1 team radio
  const requestCrewChiefRadio = async (eventType: string) => {
    if (isMutedRef.current) return;
    const now = Date.now();
    const isPriority = eventType === "won race" || eventType === "crashed";
    const coolDown = isPriority ? 5000 : 15000;
    if (now - lastRadioTriggerTimeRef.current < coolDown) return;
    lastRadioTriggerTimeRef.current = now;

    try {
      const payload = {
        trackName: currentTrack.name,
        carName: currentCar.brand + " " + currentCar.name,
        speed: Math.round(speedRef.current),
        sector: currentSector,
        lap: lapCountRef.current,
        trackPosition: `${racePosition} / 6`,
        eventType,
        lapTimes: lapTimesRef.current,
        upgrades: currentCar.upgrades,
        tts: true
      };

      const res = await fetch("/api/race-engineer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      const spokenText = String(data.spokenText || data.feedback || "").trim();
      if (!spokenText || isMutedRef.current) return;

      await teamRadioRef.current?.playMessage({
        spokenText,
        audioBase64: data.audioBase64,
        audioMimeType: data.audioMimeType,
        muted: isMutedRef.current,
        priority: isPriority
      });
    } catch {
      // Silently ignore transient radio failures without cluttering HUD
    }
  };

  // Authentic Formula 1 sequential 5-red-lights-out start — all 6 cars hold their staggered grid boxes until lights out
  useEffect(() => {
    if (!isPlaying) return;

    initSynth();

    const playStartBeep = (isGo: boolean) => {
      const ctx = audioContextRef.current;
      if (!ctx || ctx.state === "closed" || isMuted) return;
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = isGo ? "triangle" : "sine";
        osc.frequency.setValueAtTime(isGo ? 880 : 440, ctx.currentTime);
        gain.gain.setValueAtTime(0.16, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (isGo ? 0.45 : 0.18));
        osc.connect(gain);
        gain.connect(ctx.destination);
        if (audioDestRef.current) gain.connect(audioDestRef.current);
        osc.start();
        osc.stop(ctx.currentTime + (isGo ? 0.47 : 0.2));
      } catch {}
    };

    const gridPositions = [1800, 1440, 1080, 720, 360];
    const gridLanes = [-0.36, 0.36, -0.36, 0.36, -0.36];

    isCountdownRef.current = true;
    setIsCountdown(true);
    setCountdownText("P6 • F1 GRID");
    setCountdownLights(1);
    speedRef.current = 0;
    trackPositionRef.current = 0;
    prevWrappedLapRef.current = 0;
    playerXRef.current = 0.36;
    worldHeadingRef.current = 0;
    aiDriversRef.current.forEach((ai, idx) => {
      ai.speed = 0;
      ai.position = gridPositions[idx] ?? 0;
      ai.lane = gridLanes[idx] ?? 0;
    });
    playStartBeep(false);

    let elapsed = 0;
    let lastTick = Date.now();
    let firedLight = 1;
    let firedGo = false;
    let firedClear = false;

    const interval = setInterval(() => {
      const now = Date.now();
      const step = now - lastTick;
      lastTick = now;
      if (isPausedRef.current) return;
      elapsed += step;

      const nextLight = Math.min(5, Math.floor(elapsed / 650) + 1);
      if (nextLight > firedLight) {
        firedLight = nextLight;
        setCountdownLights(nextLight);
        setCountdownText(nextLight === 5 ? "HOLD..." : "P6 • F1 GRID");
        playStartBeep(false);
      }

      if (!firedGo && elapsed >= 3450) {
        firedGo = true;
        isCountdownRef.current = false;
        setIsCountdown(false);
        setCountdownLights(0);
        setCountdownText("LIGHTS OUT!");
        currentLapStartTimeRef.current = Date.now();
        currentSectorStartTimeRef.current = Date.now();
        playStartBeep(true);
        requestCrewChiefRadio("setup advice");
      }

      if (!firedClear && elapsed >= 4600) {
        firedClear = true;
        setCountdownText("");
        clearInterval(interval);
      }
    }, 50);

    return () => {
      clearInterval(interval);
      cleanupSynth();
    };
  }, [isPlaying, currentTrack, currentCar]);

  // Main high-performance simulation and rendering game loop (stays live during countdown!)
  useEffect(() => {
    if (!isPlaying) return;

    let animId: number;
    let lastTime = performance.now();

    if (import.meta.env.DEV) {
      (window as any).__game = {
        get state() {
          const pts = threePointsRef.current;
          const road = pts && pts.length > 0
            ? samplePlayerRoad(pts, trackPositionRef.current, segmentLength)
            : { x: 0, heading: 0, rightX: -1 };
          return {
            position: trackPositionRef.current,
            lateral: playerXRef.current,
            heading: worldHeadingRef.current,
            worldX: road.x + road.rightX * playerXRef.current * roadWidth * 1.05,
          };
        },
        setDrivingState(position: number, speed: number, heading: number) {
          trackPositionRef.current = position;
          prevWrappedLapRef.current = Math.floor(position / totalTrackLengthZ);
          speedRef.current = speed;
          worldHeadingRef.current = heading;
          playerXRef.current = 0;
          steerInputRef.current = 0;
          lateralVelRef.current = 0;
          bodyRollRef.current = 0;
          isRejoiningTrackRef.current = false;
        },
      };
    }

    const loop = (time: number) => {
      const dt = Math.min(0.1, (time - lastTime) / 1000); // delta time capped to bypass slow frames
      lastTime = time;

      if (isPausedRef.current) {
        const renderer = threeRendererRef.current;
        const scene = threeSceneRef.current;
        const camera = threeCameraRef.current;
        if (renderer && scene && camera) {
          renderer.render(scene, camera);
        }
        animId = requestAnimationFrame(loop);
        return;
      }

      // 1. UPDATE PHYSICS & KEY INPUTS
      const speed = speedRef.current;
      const baseStats = currentCar.currentSpecs;
      const topSpeedCap = baseStats.topSpeed; 
      
      // Determine controllers active
      const throttle = KEYS.UP.some(k => keysPressedRef.current[k]);
      const brake = KEYS.DOWN.some(k => keysPressedRef.current[k]) || KEYS.HANDBRAKE.some(k => keysPressedRef.current[k]);
      const steeringLeft = KEYS.LEFT.some(k => keysPressedRef.current[k]);
      const steeringRight = KEYS.RIGHT.some(k => keysPressedRef.current[k]);
      const offroad = Math.abs(playerXRef.current) > 1.08;
      const inGravel = offroad && Math.abs(playerXRef.current) <= 1.75;
      const isFlyingActive = !!(currentCar.isFlyingCar && isFlightModeRef.current);

      // Surface-dependent speed & acceleration caps (VTOL flight ignores ground surfaces)
      const surfaceTopSpeedMult = isFlyingActive || !offroad ? 1.0 : (inGravel ? 0.50 : 0.40);
      const surfaceAccelMult = isFlyingActive || !offroad ? 1.0 : (inGravel ? 0.42 : 0.35);

      // World Solar Challenge drive mode & low-battery limp cap
      const sMode = solarModeRef.current;
      const solarCapMult = !isSolarMode
        ? 1.0
        : solarLowBattRef.current
          ? 0.42
          : sMode === "eco"
            ? 0.72
            : sMode === "cruise"
              ? 0.88
              : 1.06;
      const effectiveTopSpeed = topSpeedCap * surfaceTopSpeedMult * solarCapMult;

      // High Performance Friction & Acceleration coefficient curves
      let accelPower = 0;
      if (throttle) {
        // Base Acceleration 0-100 time in seconds maps to power multiplier
        const accelerationFactor = 5.5 / baseStats.acceleration; 
        accelPower = 110 * accelerationFactor * surfaceAccelMult * (isSolarMode ? (sMode === "eco" ? 0.72 : sMode === "boost" ? 1.32 : 0.95) : 1.0); 
        // SpaceX Sub-Orbital Cold-Gas Rocket boost when in flight mode!
        if (currentCar.isFlyingCar && isFlightModeRef.current) {
          accelPower *= 1.25;
        }
      }

      let deceleration = 18; // passive air resistance friction
      if (brake) {
        // Upgraded brakes reduce stopping distance (baseStats.braking maps values like 22.0 to braking force)
        const brakeFactor = 35 / baseStats.braking;
        deceleration = 320 * brakeFactor;
      }

      if (offroad) {
        if (isFlyingActive) {
          // Anti-gravity VTOL sky flight completely frictionless!
          deceleration += 0;
        } else {
          // Realistic gravel trap & grass rolling resistance drag (heavily sluggish without stranding car at 0 km/h)
          deceleration += inGravel ? 28 : 34;
          if (speedRef.current > 70 && Math.random() < 0.005) {
            requestCrewChiefRadio("running wide");
          }
        }
      }
      if (offroad !== isOffTrack) {
        setIsOffTrack(offroad);
      }

      const inCountdown = isCountdownRef.current;

      // Compute Speed updates with smooth drag down to off-track top speed limit (locked at 0 during countdown)
      let newSpeed = inCountdown ? 0 : speed + (accelPower - deceleration) * dt;
      if (newSpeed < 0) newSpeed = 0;
      if (newSpeed > topSpeedCap) newSpeed = topSpeedCap;
      if (newSpeed > effectiveTopSpeed) {
        const excessDrop = (newSpeed - effectiveTopSpeed) * Math.min(1, 2.2 * dt);
        newSpeed = Math.max(effectiveTopSpeed, newSpeed - excessDrop - 45 * dt);
      }
      speedRef.current = newSpeed;

      // World Solar Challenge real-time solar irradiance, cloud waves, v³ aero draw & regen braking
      if (isSolarMode && !inCountdown) {
        const elapsedSec = time * 0.001;
        // Smooth outback sun cycle drifting between full desert sun (1030 W/m²) and passing cloud bands (440 W/m²)
        const cloudWave = 0.5 + 0.5 * Math.sin(elapsedSec * 0.14 + 0.6) * Math.cos(elapsedSec * 0.07);
        const irradiance = Math.round(440 + cloudWave * 590);
        const peakArrayKw = currentCar.solarArrayKw ?? 1.4;
        const packKwh = currentCar.batteryKwh ?? 5.0;
        const cdFactor = (currentCar.dragCoeff ?? 0.09) / 0.09;

        const inKw = (irradiance / 1000) * peakArrayKw;
        const speedNorm = newSpeed / 120;
        // Real aero power scales with v³; braking recovers energy via regenerative motor
        const driveDraw = throttle ? (0.45 + Math.pow(speedNorm, 2.75) * 1.45 * cdFactor) * (sMode === "eco" ? 0.78 : sMode === "boost" ? 1.42 : 1.0) : 0.12;
        const regenKw = brake && newSpeed > 15 ? Math.min(1.6, newSpeed * 0.012) : 0;
        const outKw = Math.max(0, driveDraw - regenKw);
        const netKw = inKw - outKw;

        // Scaled time acceleration so battery strategy visibly matters within a 2-lap stage
        const deltaSoc = (netKw / packKwh) * dt * 100 * 0.18;
        solarSocRef.current = THREE.MathUtils.clamp(solarSocRef.current + deltaSoc, 0, 100);
        if (solarSocRef.current <= 0.1) solarLowBattRef.current = true;
        else if (solarSocRef.current >= 8) solarLowBattRef.current = false;

        if (time - lastSolarHudUpdateRef.current > 160) {
          lastSolarHudUpdateRef.current = time;
          const totalPct = THREE.MathUtils.clamp(trackPositionRef.current / (totalTrackLengthZ * totalLaps), 0, 1);
          const stopIdx = Math.min(5, Math.floor(totalPct * 6));
          const stops = ["Darwin Start", "Katherine", "Tennant Creek", "Alice Springs", "Coober Pedy", "Adelaide Finish"];
          setSolarHud({
            soc: Math.round(solarSocRef.current),
            irradiance,
            inKw: Number(inKw.toFixed(2)),
            outKw: Number(outKw.toFixed(2)),
            netKw: Number(netKw.toFixed(2)),
            driveMode: solarModeRef.current,
            controlStop: stops[stopIdx],
            lowBattery: solarLowBattRef.current,
          });
        }
      }

      if (newSpeed > speedRecordRef.current) {
        speedRecordRef.current = Math.round(newSpeed);
        setSpeedRecord(speedRecordRef.current);
      }

      // Manual steering torque (-1 = left, +1 = right). Releasing keys stops turning and NEVER auto-corrects heading.
      const rawSteer = (steeringRight ? 1 : 0) - (steeringLeft ? 1 : 0);
      if (rawSteer !== 0) {
        isRejoiningTrackRef.current = false;
      }
      const steerRate = rawSteer !== 0 ? 7.5 : 10.5;
      steerInputRef.current += (rawSteer - steerInputRef.current) * (1 - Math.exp(-steerRate * dt));
      if (Math.abs(steerInputRef.current) < 0.002 && rawSteer === 0) {
        steerInputRef.current = 0;
      }

      // Speed-sensitive manual turn rate (zero pivot when parked; softer response on gravel/grass)
      const gripFactor = baseStats.grip / 1.7;
      const lowSpeedRamp = isFlyingActive ? 1.0 : THREE.MathUtils.clamp(newSpeed / 36, 0, 1);
      const highSpeedScale = isFlyingActive ? 1.05 : Math.min(1.15, Math.max(0.68, 175 / (newSpeed + 50)));
      const surfaceGripMult = isFlyingActive || !offroad ? 1.0 : (inGravel ? 0.72 : 0.62);
      const maxTurnRate = 1.05 * gripFactor * highSpeedScale * lowSpeedRamp * surfaceGripMult;
      const turnRate = -steerInputRef.current * maxTurnRate; // positive = turning left (+X)

      // Drive forward along the car's world-relative heading using stepPlayerSteering (no auto-steering or curve correction)
      const forwardDist = (newSpeed / 3.6) * 100 * dt;
      const pts = threePointsRef.current;
      if (pts && pts.length > 0) {
        const nextState = stepPlayerSteering(
          pts,
          trackPositionRef.current,
          playerXRef.current,
          worldHeadingRef.current,
          forwardDist,
          turnRate,
          dt,
          segmentLength,
          roadWidth * 1.05
        );
        trackPositionRef.current = nextState.position;
        playerXRef.current = nextState.lateral;
        worldHeadingRef.current = THREE.MathUtils.clamp(nextState.heading, -1.22, 1.22);
      } else {
        trackPositionRef.current += forwardDist;
        worldHeadingRef.current = THREE.MathUtils.clamp(worldHeadingRef.current + turnRate * dt, -1.22, 1.22);
      }

      // Keep carYawAngleRef synced as relative visual offset for telemetry/compatibility
      lateralVelRef.current = -turnRate;
      carYawAngleRef.current = 0;

      // Realistic lateral G-force body roll (grounded cars lean OUTWARD; VTOL aircraft banks INTO turns)
      const targetRoll = isFlyingActive
        ? THREE.MathUtils.clamp(-turnRate * 0.24, -0.22, 0.22)
        : THREE.MathUtils.clamp(turnRate * 0.062, -0.055, 0.055);
      bodyRollRef.current += (targetRoll - bodyRollRef.current) * (1 - Math.exp(-8.0 * dt));

      // Voluntary track rejoin ONLY when explicitly requested via R key or HUD button
      if (isRejoiningTrackRef.current && pts && pts.length > 0) {
        const localRoad = samplePlayerRoad(pts, trackPositionRef.current, segmentLength);
        playerXRef.current += (0 - playerXRef.current) * Math.min(1, 4.5 * dt);
        worldHeadingRef.current += (localRoad.heading - worldHeadingRef.current) * Math.min(1, 4.0 * dt);
        if (Math.abs(playerXRef.current) < 0.04 && Math.abs(localRoad.heading - worldHeadingRef.current) < 0.02) {
          playerXRef.current = 0;
          worldHeadingRef.current = localRoad.heading;
          isRejoiningTrackRef.current = false;
        }
      }

      // VTOL Flight Altitude keyboard control (E / PageUp to ascend, Q / PageDown to descend)
      if (isFlyingActive) {
        const ascend = KEYS.ASCEND.some(k => keysPressedRef.current[k]);
        const descend = KEYS.DESCEND.some(k => keysPressedRef.current[k]);
        if (ascend) targetFlightAltitudeRef.current = Math.min(650, targetFlightAltitudeRef.current + 180 * dt);
        if (descend) targetFlightAltitudeRef.current = Math.max(15, targetFlightAltitudeRef.current - 180 * dt);
      }

      // Cockpit steering wheel angle synced directly with manual steering input
      const targetSteerAngle = steerInputRef.current * 85;
      steerAngleRef.current += (targetSteerAngle - steerAngleRef.current) * (1 - Math.exp(-16 * dt));

      if (steeringWheelRef.current) {
        steeringWheelRef.current.style.transform = `rotate(${steerAngleRef.current}deg)`;
      }
      if (wheelGearRef.current) {
        wheelGearRef.current.textContent = String(gearRef.current);
      }
      if (wheelSpeedRef.current) {
        wheelSpeedRef.current.textContent = String(Math.round(newSpeed));
      }
      if (wheelRpmRef.current) {
        wheelRpmRef.current.textContent = String(Math.round(rmpRef.current));
      }

      // Vast open landscape exploration limits (terrain field is 21,000 units wide)
      // Never force the car into the track! Soft boundary at the outer horizon limit
      const maxFieldLimit = 14.5; // ~19,300 units wide open landscape
      if (playerXRef.current < -maxFieldLimit) playerXRef.current = -maxFieldLimit;
      if (playerXRef.current > maxFieldLimit) playerXRef.current = maxFieldLimit;

      // Real Racing 3: Synthesized realistic RPM & Engine pitch controls
      let gear = gearRef.current;
      if (transmissionMode === "Auto") {
        // Seamless automatic shift gear ratios
        if (newSpeed < 65) gear = 1;
        else if (newSpeed < 120) gear = 2;
        else if (newSpeed < 185) gear = 3;
        else if (newSpeed < 250) gear = 4;
        else if (newSpeed < 310) gear = 5;
        else if (newSpeed < 370) gear = 6;
        else gear = 7;
        gearRef.current = gear;
      }

      // Map RPM curves based on how close speed is to upper bound of gear ratio
      const gearMinSpeed = gear === 1 ? 0 : [0, 60, 115, 180, 245, 305, 365][gear - 1];
      const gearMaxSpeed = [0, 75, 130, 195, 260, 320, 380, 550][gear];
      const speedSpan = gearMaxSpeed - gearMinSpeed;
      const speedFraction = (newSpeed - gearMinSpeed) / speedSpan;
      
      let rpm = 1200 + speedFraction * 7800;
      if (throttle) rpm += Math.random() * 200; // raw micro-vibration under acceleration
      if (rpm > 9000) rpm = 9000;
      if (rpm < 1100) rpm = 1100;
      rmpRef.current = Math.round(rpm);

      // Synthesize Live Oscillators
      const audioCtx = audioContextRef.current;
      if (audioCtx && audioCtx.state !== "closed" && engineOscillatorRef.current && !isMuted) {
        // Core hum frequency strictly mapped to RPM (realistic muscular whine)
        const baseFrequency = (rpm / 9000) * 190 + 35;
        engineOscillatorRef.current.frequency.setValueAtTime(baseFrequency, audioCtx.currentTime);
        
        // Secondary high-pitched screaming harmonic that multiplies with peak RPM intensity
        const screamerFrequency = baseFrequency * 2.85;
        if (screamerOscillatorRef.current) {
          screamerOscillatorRef.current.frequency.setValueAtTime(screamerFrequency, audioCtx.currentTime);
        }

        // Boost volumes subtly under acceleration and screaming redline thresholds
        if (engineGainNodeRef.current) {
          engineGainNodeRef.current.gain.setValueAtTime(throttle ? 0.14 : 0.07, audioCtx.currentTime);
        }
        if (screamerGainNodeRef.current) {
          // Volumetric projection of high-pitched exhaust notes peaks at redline!
          const screamerVol = (throttle ? 0.11 : 0.03) * (rpm / 9000);
          screamerGainNodeRef.current.gain.setValueAtTime(screamerVol, audioCtx.currentTime);
        }
      }

      // Corner screech simulator when tires slide sliding
      const isScreeching = (steeringLeft || steeringRight) && newSpeed > 100 && (Math.abs(playerXRef.current) > 0.85 || Math.random() < 0.2);
      if (audioCtx && audioCtx.state !== "closed" && tireScreechGainNodeRef.current && !isMuted) {
        tireScreechGainNodeRef.current.gain.setValueAtTime(isScreeching ? 0.06 : 0, audioCtx.currentTime);
      }

      // Track boundaries (Wall Scrapes) - sparks, dust & suspension recoil along guardrail!
      const barrierLane = currentTrack.id === "bathurst" ? 1.48 : 1.75;
      if (!isFlyingActive && Math.abs(Math.abs(playerXRef.current) - barrierLane) < 0.11 && newSpeed > 75) {
        const nowScrape = Date.now();
        if (nowScrape - lastBarrierScrapeRef.current > 75) {
          lastBarrierScrapeRef.current = nowScrape;
          const wallSide = Math.sign(playerXRef.current) || 1;
          const frame = getWorldTrackFrame(trackPositionRef.current, playerXRef.current + wallSide * 0.08);
          if (frame && collisionFXRef.current) {
            frame.pos.y += 32;
            const inward = frame.rightDir.clone().multiplyScalar(-wallSide);
            collisionFXRef.current.spawnBarrierScrape(frame.pos, inward, frame.forwardDir, newSpeed);
          }
          triggerImpactImpulse(playerImpactRef.current, -wallSide, 0.55, 0.35);
          cameraJoltRef.current = Math.max(cameraJoltRef.current, 6);
          setScreenShakeAmount(7);
        }
      }

      // 2. SECTORS AND LAP TRIGGERS
      const progressRatio = trackPositionRef.current / totalTrackLengthZ;
      const currentLapIndex = Math.floor(progressRatio) + 1;
      
      if (currentLapIndex !== lapCountRef.current) {
        // Crossed key start/finish line!
        const lapDoneTime = (Date.now() - currentLapStartTimeRef.current) / 1000;
        lapTimesRef.current.push(lapDoneTime);
        completedLapsRef.current += 1;
        
        currentLapStartTimeRef.current = Date.now();
        currentSectorStartTimeRef.current = Date.now();
        lapCountRef.current = Math.min(totalLaps, currentLapIndex);

        if (completedLapsRef.current >= totalLaps) {
          // Finished cup duel!
          if (isRecordingRef.current) {
            stopRecording({ handOff: true, pauseForPreview: false });
          }
          setIsPlaying(false);
          cleanupSynth();
          requestCrewChiefRadio("won race");

          // Determine final place
          const finalPos = racePositionRef.current || racePosition;
          const earnedCoins = Math.max(15000, 100000 - (finalPos - 1) * 15000);
          onRaceFinished({
            position: finalPos,
            lapTimes: lapTimesRef.current,
            prizeEarned: earnedCoins,
            speedRecord: Math.round(speedRecordRef.current)
          });
          return;
        } else {
          requestCrewChiefRadio("perfect apex cornering");
        }
      }

      // Split intermediate racetrack sectors
      const relativeProgress = ((progressRatio % 1.0) + 1.0) % 1.0;
      let sector: 1 | 2 | 3 = 1;
      if (relativeProgress > 0.66) sector = 3;
      else if (relativeProgress > 0.33) sector = 2;

      if (sector !== currentSector) {
        const sectorValue = (Date.now() - currentSectorStartTimeRef.current) / 1000;
        if (currentSector === 1) setSectorTimes(prev => ({ ...prev, sector1: sectorValue }));
        else if (currentSector === 2) setSectorTimes(prev => ({ ...prev, sector2: sectorValue }));
        else setSectorTimes(prev => ({ ...prev, sector3: sectorValue }));
        
        setCurrentSector(sector);
        currentSectorStartTimeRef.current = Date.now();
      }

      // 3. AI DRIVERS POSITION PROCESSING
      const aiDrivers = aiDriversRef.current;
      aiDrivers.forEach(ai => {
        if (ai.finished) return;

        const aiSegIdx = segmentsRef.current && segmentsRef.current.length > 0
          ? ((Math.floor(ai.position / segmentLength) % segmentsRef.current.length) + segmentsRef.current.length) % segmentsRef.current.length
          : -1;
        const aiSegment = aiSegIdx >= 0 ? segmentsRef.current[aiSegIdx] : null;

        // Base speed matching track difficulty curve complexity
        let curveFactor = aiSegment ? Math.abs(aiSegment.curve) : 0;
        let aiMaxSpeed = (1 - curveFactor * 0.12) * currentCar.maxSpecs.topSpeed * ai.difficulty * 0.82;
        
        // Hold every AI racer motionless on the grid until countdown lights go out
        if (inCountdown) {
          ai.speed = 0;
          return;
        }

        // accelerate towards limits
        ai.speed += (aiMaxSpeed - ai.speed) * 0.15 * dt * 50;
        ai.position += (ai.speed / 3.6) * 100 * dt;
        
        // Smooth AI racing line shift into/out of curves instead of sudden snapping
        if (aiSegment) {
          const targetAiLane = THREE.MathUtils.clamp(-aiSegment.curve * 0.36, -0.82, 0.82);
          ai.lane += (targetAiLane - ai.lane) * Math.min(1, 2.2 * dt);
        }

        // Track actual AI lap index cleanly across the finish line
        const aiLap = Math.floor(ai.position / totalTrackLengthZ) + 1;
        ai.lap = Math.min(totalLaps, aiLap);
        if (aiLap > totalLaps && !ai.finished) {
          ai.finished = true;
        }
      });

      // 3b. CAR-ON-CAR CLASH DYNAMICS SIMULATOR
      if (isPlaying && !inCountdown) {
        const pProgress = trackPositionRef.current;
        aiDrivers.forEach((ai, aiIdx) => {
          if (ai.finished) return;
          
          const dPos = pProgress - ai.position;
          const dLane = playerXRef.current - ai.lane;
          
          // Collision bounded container box (tightened to 0.26 so adjacent grid slots don't phantom-clash on launch)
          if (Math.abs(dPos) < 160 && Math.abs(dLane) < 0.26) {
            const now = Date.now();
            // cooldown to limit collision physics stuttering
            if (now - lastClashTimeRef.current > 180) {
              lastClashTimeRef.current = now;
              
              const laneOverlap = 0.26 - Math.abs(dLane);
              const pushSign = Math.sign(dLane) || (Math.random() < 0.5 ? -1 : 1);
              
              // Elastic rebound pushing vehicles laterally away
              playerXRef.current += pushSign * laneOverlap * 0.72;
              ai.lane -= pushSign * laneOverlap * 0.72;
              
              // Ensure physical track lane constraints for AI, wide landscape for player
              playerXRef.current = Math.max(-14.5, Math.min(14.5, playerXRef.current));
              ai.lane = Math.max(-1.8, Math.min(1.8, ai.lane));
              
              // Kinetic momentum deceleration drop
              const preSpeed = speedRef.current;
              const collisionPenalty = Math.max(12, Math.min(55, preSpeed * 0.16));
              speedRef.current = Math.max(20, preSpeed - collisionPenalty);
              const impactStrength = Math.max(0.65, Math.min(1.85, collisionPenalty / 26));
              const frontBack = dPos < 0 ? 1 : -1;
              
              // Transfer speed to the rammed vehicle
              ai.speed = Math.max(45, ai.speed + (dPos < 0 ? 15 : -10));
              
              // Play immersive grinding impact crunch sound
              playClashSynthAudio();
              
              // Spawn layered 3D collision animation (flash, shockwave, sparks, debris, smoke) at midpoint
              const contactZ = (pProgress + ai.position) * 0.5;
              const contactLane = (playerXRef.current + ai.lane) * 0.5;
              spawn3DClashSparks(contactZ, contactLane, impactStrength, pushSign, ai.color);
              
              // Physical recoil, suspension hop, roll & yaw fishtail on BOTH vehicles!
              triggerImpactImpulse(playerImpactRef.current, pushSign, impactStrength, frontBack);
              const aiSpring = aiImpactsRef.current[aiIdx];
              if (aiSpring) {
                triggerImpactImpulse(aiSpring, -pushSign, impactStrength * 1.15, -frontBack);
              }
              
              // Smooth 3D camera jolt & FOV punch
              cameraJoltRef.current = Math.min(28, 13 * impactStrength);
              cameraFovPunchRef.current = Math.min(9, 4.5 * impactStrength);
              setScreenShakeAmount(Math.min(18, Math.round(10 * impactStrength)));
              
              // Trigger pit wall audio telemetry criticism
              requestCrewChiefRadio("crashed");
            }
          }
        });
      }

      // Decay screen shake intensity slowly over frames
      setScreenShakeAmount((prev) => Math.max(0, prev - dt * 24));

      // Recalculate race ladder leaderboard sequence
      const playerProgress = trackPositionRef.current;
      const liveLadder = aiDrivers.map(ai => ({
        name: ai.name,
        carName: ai.carName,
        progress: ai.position,
        distanceLeft: Math.max(0, totalTrackLengthZ - ai.position),
        finished: ai.finished
      }));

      // Add player to the list
      liveLadder.push({
        name: "YOU",
        carName: currentCar.name,
        progress: playerProgress,
        distanceLeft: Math.max(0, totalTrackLengthZ - playerProgress),
        finished: false
      });

      // Sort by progress desc & compute live gap to leader across all laps
      liveLadder.sort((a, b) => b.progress - a.progress);
      const leaderProgress = liveLadder[0]?.progress ?? 0;
      const ladderWithGaps = liveLadder.map((entry) => ({
        ...entry,
        distanceLeft: Math.max(0, leaderProgress - entry.progress),
      }));
      setLiveLeaderboard(ladderWithGaps);

      const computedPos = ladderWithGaps.findIndex(x => x.name === "YOU") + 1;
      racePositionRef.current = computedPos;
      setRacePosition(computedPos);

      // 4. CHASE SCENIC 3D CAMERA PIPELINE WITH THREE.JS
      const points = threePointsRef.current;
      const renderer = threeRendererRef.current;
      const scene = threeSceneRef.current;
      const camera = threeCameraRef.current;
      const playerCar = threePlayerCarRef.current;
      const segments = segmentsRef.current;
      
      if (renderer && scene && camera) {
        if (points && playerCar && segments && segments.length > 0) {
          // 4a. Update Player Car 3D position
        const lenSeg = segments.length;
        const curWrappedLap = Math.floor(trackPositionRef.current / totalTrackLengthZ);
        const lapShift = curWrappedLap - prevWrappedLapRef.current;
        if (lapShift !== 0) {
          prevWrappedLapRef.current = curWrappedLap;
          const shiftZ = lapShift * totalTrackLengthZ;
          // Shift camera, look target, sun, and active spark meshes together so crossing start/finish is 100% invisible
          camera.position.z -= shiftZ;
          if (cameraLookTargetRef.current) {
            cameraLookTargetRef.current.z -= shiftZ;
          }
          if (threeSunLightRef.current) {
            threeSunLightRef.current.position.z -= shiftZ;
          }
          threeSparkGroupsRef.current.forEach((spark) => {
            spark.pointsMesh.position.z -= shiftZ;
          });
        }
        const playerWrappedZ = ((trackPositionRef.current % totalTrackLengthZ) + totalTrackLengthZ) % totalTrackLengthZ;
        builtTrackRef.current?.updateLapSeam(playerWrappedZ);

        const pIdx = ((Math.floor(trackPositionRef.current / segmentLength) % lenSeg) + lenSeg) % lenSeg;
        const pRatio = ((trackPositionRef.current % segmentLength) + segmentLength) % segmentLength / segmentLength;
        const getWrappedPt = (idx: number) => {
          const w = ((idx % lenSeg) + lenSeg) % lenSeg;
          const lapOff = Math.floor(idx / lenSeg);
          const bp = points[w];
          if (!bp) return null;
          if (lapOff === 0) return bp;
          const cp = bp.clone();
          cp.z += lapOff * lenSeg * segmentLength;
          return cp;
        };
        const pCurrent = getWrappedPt(pIdx);
        const pNext = getWrappedPt(pIdx + 1);
        const pPrev2 = getWrappedPt(pIdx - 2);
        const pNext3 = getWrappedPt(pIdx + 3);
        if (pCurrent && pNext && pPrev2 && pNext3) {
          // Smooth chord tangent for road surface placement only (NEVER turns the player)
          const forwardDir = new THREE.Vector3().subVectors(pNext3, pPrev2).normalize();
          const rightDir = new THREE.Vector3().crossVectors(forwardDir, new THREE.Vector3(0, 1, 0)).normalize();
          // True world-relative vehicle heading direction (holds angle without auto-correction)
          const headingDir = new THREE.Vector3(
            Math.sin(worldHeadingRef.current),
            forwardDir.y,
            Math.cos(worldHeadingRef.current)
          ).normalize();
          const player3DPos = new THREE.Vector3().lerpVectors(pCurrent, pNext, pRatio);
          const carLateralOffset = playerXRef.current * roadWidth * 1.05;
          player3DPos.addScaledVector(rightDir, carLateralOffset);

          const isFlying = !!(currentCar.isFlyingCar && isFlightModeRef.current);
          const targetAltitude = isFlying ? targetFlightAltitudeRef.current : 0;
          flightAltitudeRef.current += (targetAltitude - flightAltitudeRef.current) * Math.min(1, 6 * dt);
          setFlightAltDisplay(Math.round(flightAltitudeRef.current));

          const hoverBob = isFlying ? Math.sin((time / 1000) * 3.5) * 6 : 0;
          // Step player suspension impact spring for recoil, wobble & bounce animation
          const pImpact = playerImpactRef.current;
          stepImpactSpring(pImpact, dt);
          player3DPos.y += flightAltitudeRef.current + hoverBob + Math.max(-4, pImpact.bounceY * 0.55);
          
          playerCar.position.copy(player3DPos);
          playerCar.lookAt(new THREE.Vector3().addVectors(player3DPos, headingDir));
          
          // Smooth outward suspension roll + collision impact recoil applied to carModel child
          const carModel = playerCar.getObjectByName("carModel");
          if (carModel) {
            carModel.rotation.z = bodyRollRef.current + pImpact.roll * 0.55;
            carModel.rotation.x = pImpact.pitch * 0.35;
            carModel.rotation.y = pImpact.yaw * 0.42;
          }

          // Update sun light position relative to tracking player coordinates for crisp soft shadow projection
          const sunLight = threeSunLightRef.current;
          if (sunLight) {
            sunLight.position.set(player3DPos.x + 2000, player3DPos.y + 4500, player3DPos.z + 1000);
            sunLight.target = playerCar;
          }

          // Spin player wheels based on speed, and smoothly turn front wheels!
          const playerWheels = threePlayerWheelsRef.current;
          if (playerWheels && playerWheels.length > 0) {
            const spinDelta = speedRef.current * 0.0018;
            playerWheels.forEach((wGroup) => {
              const spinGroup = wGroup.getObjectByName("spin");
              if (spinGroup) {
                spinGroup.rotateX(spinDelta);
              }
              
              // Front wheels rotate smoothly in exact sync with progressive steering wheel input
              if (wGroup.name === "fl" || wGroup.name === "fr") {
                const targetSteerY = -steerInputRef.current * 0.36;
                wGroup.rotation.y += (targetSteerY - wGroup.rotation.y) * (1 - Math.exp(-14 * dt));
              }
            });

            // VTOL tilt, retractable delta wings, aura & thruster flares for flying car!
            if (currentCar.isFlyingCar) {
              const targetTilt = isFlightModeRef.current ? Math.PI / 2 : 0;
              playerWheels.forEach((wGroup, idx) => {
                const sign = idx % 2 === 0 ? 1 : -1;
                wGroup.rotation.z += ((targetTilt * sign) - wGroup.rotation.z) * Math.min(1, 8 * dt);
              });

              threeTeslaCanardsRef.current.forEach((wing, idx) => {
                const side = idx === 0 ? 1 : -1;
                const targetX = side * (isFlightModeRef.current ? 1.02 : 0.62);
                wing.position.x += (targetX - wing.position.x) * Math.min(1, 6 * dt);
              });

              if (threeTeslaAuraRef.current) {
                const auraS = isFlightModeRef.current ? 1.0 + Math.sin(time * 0.004) * 0.08 : 0.01;
                threeTeslaAuraRef.current.scale.setScalar(auraS);
              }

              // SpaceX Thruster plumes flare when throttle is held
              threeTeslaThrusterPlumesRef.current.forEach(plume => {
                const plumeScale = throttle ? (1.4 + Math.sin(time * 0.02) * 0.3) : 0.28;
                plume.scale.set(plumeScale * 0.85, plumeScale * 0.85, plumeScale * (throttle ? 1.35 : 0.55));
                (plume.material as THREE.MeshBasicMaterial).opacity = throttle ? 0.92 : 0.25;
              });

              // Keep ground contact shadow plate on tarmac
              const shPlate = threePlayerShadowRef.current;
              if (shPlate) {
                shPlate.position.y = -flightAltitudeRef.current - hoverBob + 1.2;
                const shScale = 90 * (1.0 + (flightAltitudeRef.current / 75) * 0.35);
                shPlate.scale.set(shScale, shScale, shScale);
                (shPlate.material as THREE.MeshBasicMaterial).opacity = Math.max(0.16, 0.72 - (flightAltitudeRef.current / 75) * 0.45);
              }
            }
          }
          
          // LED brake lamps glow toggle
          if (threeBrakeRefs.current.length > 0) {
            const glowColor = brake ? "#ff2222" : "#990b0b";
            threeBrakeRefs.current.forEach(mesh => {
              if (mesh && mesh.material) {
                (mesh.material as THREE.MeshBasicMaterial).color.set(glowColor);
              }
            });
          }
          
          // 4b. Update AI opponent car positions seamlessly across the start/finish lap seam
          aiDriversRef.current.forEach((ai, idx) => {
            const aiCGroup = threeAICarsRef.current[idx];
            if (aiCGroup) {
              // Shortest modular distance relative to player so cars crossing ahead remain ahead on the head/tail track clone
              const rawDiff = ai.position - trackPositionRef.current;
              const shiftedDiff = rawDiff + totalTrackLengthZ * 0.5;
              const wrappedDiff = (((shiftedDiff % totalTrackLengthZ) + totalTrackLengthZ) % totalTrackLengthZ) - totalTrackLengthZ * 0.5;
              const renderAiPos = playerWrappedZ + wrappedDiff;
              const aiSegFloat = renderAiPos / segmentLength;
              const aiIdxRaw = Math.floor(aiSegFloat);
              const aiRatio = aiSegFloat - aiIdxRaw;
              const aiIdx = ((aiIdxRaw % lenSeg) + lenSeg) % lenSeg;
              const aiCurrent = getWrappedPt(aiIdxRaw);
              const aiNext = getWrappedPt(aiIdxRaw + 1);
              if (aiCurrent && aiNext) {
                const aiForward = new THREE.Vector3().subVectors(aiNext, aiCurrent).normalize();
                const aiRight = new THREE.Vector3().crossVectors(aiForward, new THREE.Vector3(0, 1, 0)).normalize();
                
                const ai3DPos = new THREE.Vector3().lerpVectors(aiCurrent, aiNext, aiRatio);
                const aiLateralOffset = ai.lane * roadWidth * 1.05;
                ai3DPos.addScaledVector(aiRight, aiLateralOffset);
                
                const aiImpact = aiImpactsRef.current[idx];
                if (aiImpact) stepImpactSpring(aiImpact, dt);
                if (aiImpact) {
                  ai3DPos.y += Math.max(-4, aiImpact.bounceY * 0.6);
                }
                aiCGroup.position.copy(ai3DPos);
                aiCGroup.lookAt(new THREE.Vector3().addVectors(ai3DPos, aiForward));
                const aiModel = aiCGroup.getObjectByName("aiModel");
                if (aiModel && aiImpact) {
                  aiModel.rotation.z = aiImpact.roll * 0.65;
                  aiModel.rotation.x = aiImpact.pitch * 0.4;
                  aiModel.rotation.y = aiImpact.yaw * 0.5;
                }

                // AI opponent wheels spin & realistic dynamic turning steering angles!
                const aiWheelsList = threeAIWheelsRef.current;
                const aiWheels = aiWheelsList ? aiWheelsList[idx] : null;
                if (aiWheels && aiWheels.length > 0) {
                  const aiSpinDelta = ai.speed * 0.0018;
                  const aiSeg = segments[aiIdx];
                  const aiCurveSteer = aiSeg ? -aiSeg.curve * 0.12 : 0; // steer direction of road curves
                  
                  aiWheels.forEach((wGroup) => {
                    const spinGroup = wGroup.getObjectByName("spin");
                    if (spinGroup) {
                      spinGroup.rotateX(aiSpinDelta);
                    }
                    
                    // Steer AI front wheels along road curvatures
                    if (wGroup.name === "fl" || wGroup.name === "fr") {
                      wGroup.rotation.y += (aiCurveSteer - wGroup.rotation.y) * 0.18;
                    }
                  });
                }
              }
            }
          });
          
          // 4c. Interactive chase / cabin / bumper camera rigger positions
          if (cameraView === "chase") {
            const dist = isFlying ? 420 : 360;
            const height = isFlying ? 220 : 180;
            // Chase camera tracks the car's actual world heading with zero artificial straightening
            const camHeading = headingDir.clone().normalize();
            const targetCamPos = player3DPos.clone().sub(camHeading.multiplyScalar(dist));
            targetCamPos.y += height;
            
            // Bypass camera position lerping back across the full map duration to prevent wild visual jump during wrap-around transitions
            const targetLookAt = new THREE.Vector3(player3DPos.x, player3DPos.y + (isFlying ? 35 : 45), player3DPos.z);
            if (!cameraLookTargetRef.current || camera.position.distanceTo(targetCamPos) > totalTrackLengthZ * 0.4) {
              camera.position.copy(targetCamPos);
              cameraLookTargetRef.current = targetLookAt.clone();
            } else {
              // Frame-rate-independent exponential smoothing for silky chase-cam transitions
              const posLerp = 1 - Math.exp(-8.5 * dt);
              const lookLerp = 1 - Math.exp(-12 * dt);
              camera.position.lerp(targetCamPos, posLerp);
              cameraLookTargetRef.current.lerp(targetLookAt, lookLerp);
            }
            camera.lookAt(cameraLookTargetRef.current);
          } else if (cameraView === "cockpit") {
            const cameraOffset = headingDir.clone().multiplyScalar(12).add(new THREE.Vector3(0, 95, 0));
            const targetCamPos = new THREE.Vector3().addVectors(player3DPos, cameraOffset);
            camera.position.copy(targetCamPos);
            camera.lookAt(new THREE.Vector3().addVectors(player3DPos, headingDir.clone().multiplyScalar(1500)).add(new THREE.Vector3(0, -40, 0)));
          } else {
            // Hood POV Look in car heading direction
            const cameraOffset = headingDir.clone().multiplyScalar(170).add(new THREE.Vector3(0, 58, 0));
            const targetCamPos = new THREE.Vector3().addVectors(player3DPos, cameraOffset);
            camera.position.copy(targetCamPos);
            camera.lookAt(new THREE.Vector3().addVectors(player3DPos, headingDir.clone().multiplyScalar(1500)));
          }
          
          // Smooth 3D camera impact jolt & dynamic FOV punch
          if (cameraJoltRef.current > 0.05) {
            const j = cameraJoltRef.current;
            camera.position.x += (Math.random() - 0.5) * j * 1.4;
            camera.position.y += (Math.random() - 0.5) * j * 1.1;
            cameraJoltRef.current = Math.max(0, j - dt * 42);
          }
          const targetFov = 52 + cameraFovPunchRef.current;
          if (Math.abs(camera.fov - targetFov) > 0.05) {
            camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 16);
            camera.updateProjectionMatrix();
          }
          cameraFovPunchRef.current = Math.max(0, cameraFovPunchRef.current - dt * 18);

          // Align 3D sky group cleanly with moving camera coordinate for infinite parallax sky mapping!
          const skyGroup = threeSkyGroupRef.current;
          if (skyGroup) {
            skyGroup.position.copy(camera.position);
          }

          // Update layered 3D collision effects (flash, shockwave, sparks, debris, smoke)
          if (collisionFXRef.current) {
            collisionFXRef.current.update(dt);
          }

          // Update active 3D car clash spark groups!
          const activeSparks = threeSparkGroupsRef.current;
          for (let sIdx = activeSparks.length - 1; sIdx >= 0; sIdx--) {
            const spark = activeSparks[sIdx];
            spark.age += 1;
            
            if (spark.age >= spark.maxAge) {
              scene.remove(spark.pointsMesh);
              spark.pointsMesh.geometry.dispose();
              if (Array.isArray(spark.pointsMesh.material)) {
                spark.pointsMesh.material.forEach((m: any) => m.dispose());
              } else {
                spark.pointsMesh.material.dispose();
              }
              activeSparks.splice(sIdx, 1);
            } else {
              const geom = spark.pointsMesh.geometry;
              const posAttr = geom.getAttribute("position") as THREE.BufferAttribute;
              const velocities = spark.velocities;
              
              if (posAttr && velocities) {
                const array = posAttr.array as Float32Array;
                for (let i = 0; i < velocities.length; i++) {
                  const vel = velocities[i];
                  vel.y -= 14; // apply gravity subtly
                  
                  array[i * 3] += vel.x * dt;
                  array[i * 3 + 1] += vel.y * dt;
                  array[i * 3 + 2] += vel.z * dt;
                  
                  if (array[i * 3 + 1] < 2) {
                    array[i * 3 + 1] = 2;
                    vel.y = -vel.y * 0.4;
                  }
                }
                posAttr.needsUpdate = true;
              }
              
              const mat = spark.pointsMesh.material as THREE.PointsMaterial;
              if (mat) {
                mat.opacity = 0.95 * (1 - spark.age / spark.maxAge);
                if (spark.age / spark.maxAge > 0.4) {
                  mat.color.set(new THREE.Color("#ef4444"));
                } else if (spark.age / spark.maxAge > 0.15) {
                  mat.color.set(new THREE.Color("#eab308"));
                }
              }
            }
          }
        }
      }
      
      // Render the high fidelity 3D viewport
      renderer.render(scene, camera);
    }

    animId = requestAnimationFrame(loop);
  };

    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, [isPlaying, isCountdown, cameraView, currentCar, currentTrack, transmissionMode, isMuted, currentSector]);

  return (
    <div className="relative w-full h-screen bg-[#070b10] text-white select-none overflow-hidden">
      
      {/* Simulation Master Header Panel (Floating Dynamic Island HUD) */}
      <div className="absolute top-3 sm:top-5 left-1/2 transform -translate-x-1/2 w-[calc(100%-24px)] lg:w-[calc(100%-704px)] max-w-2xl z-30 flex items-center justify-between gap-2 px-3 sm:px-4 py-2 bg-[#070a0f]/75 backdrop-blur-md rounded-xl border border-slate-700/60 shadow-2xl">
        <div className="flex items-center gap-2 min-w-0">
          <div className={`p-1.5 rounded-lg border shrink-0 ${isSolarMode ? "bg-amber-500/10 text-amber-400 border-amber-500/25" : "bg-red-600/10 text-red-500 border-red-500/25"}`}>
            {isSolarMode ? <Sun className="w-4 h-4" /> : <Award className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <h1 className="text-xs sm:text-sm font-bold tracking-tight text-white uppercase truncate">{currentTrack.name}</h1>
            <p className="text-[10px] font-mono text-slate-400 truncate hidden sm:block">{currentTrack.location} • {isSolarMode ? "Solar Endurance" : `${currentTrack.corners} Corners`}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {currentCar.isFlyingCar && (
            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  setIsFlightMode(m => {
                    const next = !m;
                    isFlightModeRef.current = next;
                    targetFlightAltitudeRef.current = next ? 80 : 0;
                    return next;
                  });
                }}
                className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold border transition flex items-center gap-1 cursor-pointer ${
                  isFlightMode 
                    ? "bg-cyan-950/90 border-cyan-400 text-cyan-300 shadow-[0_0_12px_rgba(6,182,212,0.4)]" 
                    : "bg-slate-900 border-slate-700 hover:bg-slate-800 text-slate-300"
                }`}
                title="Toggle VTOL Flight Mode (F)"
                aria-label="Toggle VTOL Flight Mode"
              >
                <Rocket className={`w-3.5 h-3.5 ${isFlightMode ? "text-cyan-400 animate-pulse" : "text-slate-400"}`} />
                <span className="hidden md:inline">{isFlightMode ? "VTOL" : "FLY"} [F]</span>
              </button>

              {isFlightMode && (
                <div className="hidden sm:flex items-center gap-1 bg-cyan-950/80 border border-cyan-500/40 px-1.5 py-0.5 rounded text-[10px] font-mono text-cyan-300">
                  <span>{flightAltDisplay}m</span>
                  <button
                    onClick={() => { targetFlightAltitudeRef.current = Math.min(650, targetFlightAltitudeRef.current + 35); }}
                    className="px-1 py-0.5 bg-cyan-900/60 hover:bg-cyan-800 rounded font-bold text-white text-[9px] cursor-pointer"
                    title="Climb (E)"
                  >
                    ▲
                  </button>
                  <button
                    onClick={() => { targetFlightAltitudeRef.current = Math.max(15, targetFlightAltitudeRef.current - 35); }}
                    className="px-1 py-0.5 bg-cyan-900/60 hover:bg-cyan-800 rounded font-bold text-white text-[9px] cursor-pointer"
                    title="Descend (Q)"
                  >
                    ▼
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            onClick={() => { isRejoiningTrackRef.current = true; }}
            className="px-2 py-1 rounded-md text-[10px] font-mono font-bold border transition bg-slate-900/80 border-slate-700 hover:bg-slate-800 text-slate-200 cursor-pointer flex items-center gap-1"
            title="Rejoin track centerline (R)"
            aria-label="Rejoin track"
          >
            <RotateCcw className="w-3 h-3 text-amber-400" />
            <span className="hidden sm:inline">[R]</span>
          </button>

          <button
            onClick={() => setTransmissionMode(m => m === "Auto" ? "Manual" : "Auto")}
            className="px-2 py-1 rounded-md text-[10px] font-mono font-bold border transition bg-slate-900/80 border-slate-700 hover:bg-slate-800 text-slate-200 cursor-pointer"
            title="Toggle Auto / Manual Gearbox"
          >
            <span className={isSolarMode ? "text-amber-400" : "text-red-400"}>{transmissionMode === "Auto" ? "AT" : "MT"}</span>
          </button>

          <button
            onClick={toggleMute}
            className="p-1.5 rounded-md border border-slate-700 bg-slate-900/80 hover:bg-slate-800 text-slate-300 transition cursor-pointer"
            title={isMuted ? "Unmute Audio & Radio" : "Mute Audio & Radio"}
            aria-label={isMuted ? "Unmute Audio" : "Mute Audio"}
          >
            {isMuted ? <VolumeX className="w-3.5 h-3.5 text-red-400" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-400" />}
          </button>

          <button
            onClick={toggleRecording}
            className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold border transition flex items-center gap-1.5 cursor-pointer shrink-0 ${
              isRecording
                ? "border-red-400 bg-red-600/90 text-white shadow-[0_0_12px_rgba(239,68,68,0.55)]"
                : "border-slate-700 bg-slate-900/80 hover:bg-slate-800 text-slate-200"
            }`}
            title={isRecording ? "Stop Recording (V)" : "Record Race Video (V)"}
            aria-label={isRecording ? "Stop Recording" : "Start Recording"}
          >
            {isRecording ? (
              <>
                <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                <span>{formatRecordingDuration(recordingSec)}</span>
                <Square className="w-2.5 h-2.5 fill-current" />
              </>
            ) : (
              <>
                <Video className="w-3.5 h-3.5 text-red-400" />
                <span className="hidden sm:inline">REC</span>
              </>
            )}
          </button>

          <button
            onClick={togglePause}
            className={`p-1.5 rounded-md border transition cursor-pointer ${isPaused ? "border-yellow-400 bg-yellow-500/20 text-yellow-300" : "border-slate-700 bg-slate-900/80 hover:bg-slate-800 text-slate-200"}`}
            title="Pause Race (Esc / P)"
            aria-label="Pause Race"
          >
            {isPaused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={onExit}
            className="px-2.5 py-1 rounded-md text-[10px] font-bold tracking-wide uppercase border border-red-500/35 text-red-300 bg-red-950/30 hover:bg-red-600 hover:text-white transition cursor-pointer shrink-0"
            title="Exit to Lobby"
          >
            Exit
          </button>
        </div>
      </div>

      {/* Compact Responsive Telemetry Strip (Visible on Mobile / Tablet where sidebars are hidden) */}
      {isPlaying && (
        <div className="lg:hidden absolute top-[62px] left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-3.5 py-1.5 rounded-xl bg-[#070a0f]/75 border border-slate-700/60 backdrop-blur-md font-mono text-xs shadow-xl">
          <span className="font-black text-yellow-400">P{racePosition}</span>
          <span className="text-slate-600">|</span>
          <span className="text-slate-200 font-bold">L{lapCountRef.current}/{totalLaps}</span>
          <span className="text-slate-600">|</span>
          <span className={`font-black ${isSolarMode ? "text-amber-300" : "text-red-400"}`}>{Math.round(speedRef.current)} <span className="text-[9px] text-slate-400">KM/H</span></span>
          <span className="text-slate-600">|</span>
          <span className="text-slate-200 font-bold">G{gearRef.current}</span>
        </div>
      )}

      {/* Main Track, Leaderboard and Telemetry Layout split */}
      <div className="absolute inset-0 w-full h-full overflow-hidden">
        
        {/* Left Hand: Sector Times, Competitors list (Floating Overlay) */}
        <div className="absolute left-6 top-6 bottom-6 w-80 z-10 bg-transparent p-5 rounded-xl flex flex-col gap-5 overflow-y-auto hidden lg:flex pointer-events-auto">
          
          {/* Race Leaderboard */}
          <div className="flex flex-col gap-3">
            <h2 className="text-xs font-bold tracking-widest text-slate-400 uppercase flex items-center gap-2">
              <Compass className="w-4 h-4 text-red-500" /> TRACK GAP & POSITION
            </h2>
            <div className="flex flex-col gap-1.5">
              {liveLeaderboard.map((pos, idx) => (
                <div 
                  key={idx}
                  className={`flex items-center justify-between p-2.5 rounded border transition-all ${
                    pos.name === "YOU" 
                    ? "bg-red-600/10 border-red-500/40 text-white shadow-md shadow-red-950/10" 
                    : "bg-slate-900/60 border-slate-800/80 text-slate-300"
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-mono font-bold text-xs bg-slate-800 text-slate-300 px-1.5 py-0.5 rounded">
                      P{idx + 1}
                    </span>
                    <span className="font-semibold">{pos.name}</span>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-mono font-medium">{pos.carName}</p>
                    <p className="text-[10px] font-mono text-slate-400">
                      {pos.finished ? "FINISHED" : idx === 0 ? "LEADER" : `+${Math.round(pos.distanceLeft)}m`}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Sector Times Split Panel */}
          <div className="bg-slate-900/20 rounded-xl border border-slate-800/80 p-4 mt-auto">
            <h3 className="text-xs font-bold tracking-widest text-slate-400 uppercase mb-3 flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-blue-400" /> TIMING CHAINS (LAP {lapCountRef.current}/{totalLaps})
            </h3>
            <div className="flex flex-col gap-2 font-mono text-xs">
              <div className="flex justify-between border-b border-slate-800 pb-1.5">
                <span className="text-slate-400">SECTOR 1</span>
                <span className={sectorTimes.sector1 ? "text-emerald-400 font-bold" : "text-slate-500"}>
                  {sectorTimes.sector1 ? `${sectorTimes.sector1.toFixed(3)}s` : "--.---"}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-800 pb-1.5">
                <span className="text-slate-400">SECTOR 2</span>
                <span className={sectorTimes.sector2 ? "text-emerald-400 font-bold" : "text-slate-500"}>
                  {sectorTimes.sector2 ? `${sectorTimes.sector2.toFixed(3)}s` : "--.---"}
                </span>
              </div>
              <div className="flex justify-between pb-1">
                <span className="text-slate-400">SECTOR 3</span>
                <span className={sectorTimes.sector3 ? "text-emerald-400 font-bold" : "text-slate-500"}>
                  {sectorTimes.sector3 ? `${sectorTimes.sector3.toFixed(3)}s` : "--.---"}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 1. 3D Canvas Viewport - Truly Fullscreen Background */}
        <div className="absolute inset-0 w-full h-full bg-slate-950 group z-0" ref={containerRef}>
            {!isPlaying ? (
              // Landing lobby overlay to ignite engine
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/90 carbon-grid p-6 text-center">
                <div className="p-4 rounded-xl bg-red-600/10 text-red-500 border border-red-500/20 mb-4 animate-pulse">
                  <span className="text-4xl">🏎️</span>
                </div>
                <h3 className="text-2xl font-bold tracking-wide text-white uppercase mb-2">GRID POSITION SET • P6</h3>
                <p className="max-w-md text-sm text-slate-400 mb-6 font-mono leading-relaxed">
                  Real-world licensed track <span className="text-slate-200">{currentTrack.name}</span> is ready for competition. Your custom <span className="text-slate-200 font-bold">{currentCar.brand || "GT"} {currentCar.name}</span> hypercar telemetry is pre-loaded on the circuit telemetry board.
                </p>
                <button
                  id="btn-race-ignition"
                  onClick={() => setIsPlaying(true)}
                  className="px-8 py-3 rounded-xl bg-gradient-to-r from-red-600 to-red-500 text-white font-bold tracking-widest text-sm uppercase hover:from-red-500 hover:to-red-400 cursor-pointer shadow-red-950/20 transition-all font-sans"
                >
                  IGNITE POWERPLANT (START)
                </button>
              </div>
            ) : null}

            {/* Canvas Target Element */}
            <canvas
              key={currentTrack.id}
              ref={canvasRef}
              width={750}
              height={500}
              className="w-full h-full object-cover block animate-view-fade"
              style={{
                transform: screenShakeAmount > 0 
                  ? `translate(${(Math.random() - 0.5) * screenShakeAmount}px, ${(Math.random() - 0.5) * screenShakeAmount}px)`
                  : 'none'
              }}
            />

            {/* Transient recording error toast */}
            {recordingError && (
              <div className="absolute top-[74px] left-1/2 -translate-x-1/2 z-40 px-3.5 py-2 rounded-lg bg-red-950/90 border border-red-500/60 text-red-200 text-xs font-mono shadow-xl backdrop-blur-md">
                {recordingError}
              </div>
            )}

            {/* Recorded Clip Preview & Download Modal */}
            {isPlaying && recordedClip && (
              <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 sm:p-6">
                <div className="w-full max-w-2xl bg-[#0c0e14]/98 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-mono uppercase tracking-widest text-red-400 font-bold flex items-center gap-1.5">
                        <Video className="w-3.5 h-3.5" /> Recording Ready
                      </p>
                      <h2 className="text-lg font-black uppercase tracking-wide text-white italic">
                        {currentTrack.name} • {currentCar.name}
                      </h2>
                      <p className="text-[11px] font-mono text-slate-400">
                        {formatRecordingDuration(recordedClip.durationSec)} • {formatFileSize(recordedClip.sizeBytes)}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl overflow-hidden bg-black border border-slate-800 aspect-video">
                    <video
                      src={recordedClip.url}
                      controls
                      playsInline
                      className="w-full h-full object-contain"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <button
                      onClick={discardRecordedClip}
                      className="px-3.5 py-2.5 rounded-xl bg-red-950/40 hover:bg-red-600 border border-red-500/40 text-red-300 hover:text-white font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Discard
                    </button>

                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => downloadRecordedClip(recordedClip)}
                        className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition"
                      >
                        <Download className="w-4 h-4" /> Download
                      </button>
                      <button
                        onClick={() => {
                          if (onRecordingReadyRef.current) {
                            onRecordingReadyRef.current(recordedClip);
                            recordedClipRef.current = null;
                          } else {
                            URL.revokeObjectURL(recordedClip.url);
                            recordedClipRef.current = null;
                          }
                          setRecordedClip(null);
                          if (isPausedRef.current) togglePause();
                        }}
                        className="px-4 py-2.5 rounded-xl bg-yellow-500 hover:bg-yellow-400 text-black font-black text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" /> Resume Race
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Pause Modal Overlay */}
            {isPlaying && isPaused && !recordedClip && (
              <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-6">
                <div className="w-full max-w-sm bg-[#0c0e14]/95 border border-slate-700/80 rounded-2xl p-6 shadow-2xl space-y-5 text-center">
                  <div>
                    <p className="text-[10px] font-mono uppercase tracking-widest text-yellow-400 font-bold">{currentTrack.name}</p>
                    <h2 className="text-2xl font-black uppercase tracking-wider text-white mt-1 italic">RACE PAUSED</h2>
                    <p className="text-xs font-mono text-slate-400 mt-1">P{racePosition} • Lap {lapCountRef.current}/{totalLaps} • {Math.round(speedRef.current)} km/h</p>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    <button
                      onClick={togglePause}
                      className="w-full py-3 rounded-xl bg-yellow-500 hover:bg-yellow-400 text-black font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition"
                    >
                      <Play className="w-4 h-4 fill-current" /> Resume Race
                    </button>
                    {onRestart && (
                      <button
                        onClick={onRestart}
                        className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Restart Race
                      </button>
                    )}
                    <button
                      onClick={onExit}
                      className="w-full py-3 rounded-xl bg-red-950/40 hover:bg-red-600 border border-red-500/40 text-red-300 hover:text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition"
                    >
                      <Home className="w-3.5 h-3.5" /> Exit to Garage
                    </button>
                  </div>
                  <p className="text-[10px] font-mono text-slate-500">Press <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-slate-300">Esc</kbd> or <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-slate-300">P</kbd> to resume</p>
                </div>
              </div>
            )}

            {/* Dynamic Off-Track / Flight Airspace Freedom Banner */}
            {isPlaying && isOffTrack && !isPaused && (
              <div id="offroad-hud-banner" className={`absolute ${isSolarMode ? "top-[164px] lg:top-[132px]" : "top-[106px] lg:top-[76px]"} left-1/2 transform -translate-x-1/2 z-20 flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-950/85 border border-emerald-500/50 text-emerald-300 shadow-2xl backdrop-blur-md font-mono text-[11px]`}>
                <Compass className="w-3.5 h-3.5 text-emerald-400 animate-pulse shrink-0" />
                <span className="font-bold whitespace-nowrap">
                  {isFlightMode ? "AIRSPACE" : "OFF-TRACK"}
                </span>
                <span className="text-[10px] text-slate-300 bg-slate-900 px-1.5 py-0.5 rounded border border-slate-700 whitespace-nowrap">
                  {Math.round(Math.abs(playerXRef.current) * 35)}m
                </span>
                <button
                  onClick={() => { isRejoiningTrackRef.current = true; }}
                  className="px-2 py-0.5 rounded bg-emerald-600/85 hover:bg-emerald-500 text-white font-bold text-[10px] uppercase cursor-pointer transition whitespace-nowrap"
                  title="Smoothly steer back to track centerline"
                >
                  Rejoin [R]
                </button>
              </div>
            )}

            {/* Authentic Formula 1 5-Red-Lights-Out Starting Gantry HUD */}
            {isPlaying && !isPaused && (isCountdown || countdownText === "LIGHTS OUT!") && (
              <div className={`pointer-events-none absolute ${isSolarMode ? "top-[29%]" : "top-[22%]"} left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2.5`}>
                <div className="flex items-center gap-3 px-5 py-2.5 rounded-xl bg-slate-950/92 border border-slate-700/80 shadow-2xl backdrop-blur-md">
                  {[1, 2, 3, 4, 5].map((n) => {
                    const isLit = countdownLights >= n;
                    const isGo = countdownText === "LIGHTS OUT!";
                    return (
                      <div key={n} className="flex flex-col gap-1.5">
                        <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-full border-2 bg-slate-900 border-slate-700" />
                        <div
                          className={`w-6 h-6 sm:w-8 sm:h-8 rounded-full border-2 transition-all duration-100 ${
                            isGo
                              ? "bg-emerald-400 border-emerald-200 shadow-[0_0_20px_rgba(52,211,153,0.95)]"
                              : isLit
                                ? "bg-red-500 border-red-300 shadow-[0_0_20px_rgba(239,68,68,0.95)]"
                                : "bg-slate-900 border-slate-700"
                          }`}
                        />
                      </div>
                    );
                  })}
                </div>
                <div
                  className={`text-2xl sm:text-4xl font-black tracking-widest uppercase drop-shadow-[0_4px_16px_rgba(0,0,0,0.9)] ${
                    countdownText === "LIGHTS OUT!" ? "text-emerald-400" : "text-white"
                  }`}
                >
                  {countdownText}
                </div>
              </div>
            )}

            {/* World Solar Challenge Live Energy & Control Stop HUD */}
            {isPlaying && isSolarMode && (
              <div className="absolute top-[102px] lg:top-[72px] left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-2.5 px-3.5 py-2 rounded-xl bg-slate-950/88 border border-amber-500/40 shadow-2xl backdrop-blur-md text-[11px] font-mono max-w-[calc(100%-24px)]">
                <div className="flex items-center gap-1.5 text-amber-300 font-bold">
                  {solarHud.irradiance >= 720 ? (
                    <Sun className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Cloud className="w-4 h-4 text-slate-300" />
                  )}
                  <span>{solarHud.irradiance} W/m²</span>
                </div>

                <div className="flex items-center gap-2 border-l border-slate-700 pl-3">
                  <BatteryCharging className={`w-4 h-4 ${solarHud.lowBattery ? "text-red-400 animate-pulse" : solarHud.soc < 25 ? "text-amber-400" : "text-emerald-400"}`} />
                  <div className="w-24 h-2.5 rounded-full bg-slate-800 overflow-hidden border border-slate-700">
                    <div
                      className={`h-full transition-all duration-150 ${solarHud.lowBattery ? "bg-red-500" : solarHud.soc < 25 ? "bg-amber-400" : "bg-emerald-400"}`}
                      style={{ width: `${solarHud.soc}%` }}
                    />
                  </div>
                  <span className={`font-black ${solarHud.lowBattery ? "text-red-400" : "text-white"}`}>{solarHud.soc}%</span>
                </div>

                <div className="flex items-center gap-2 border-l border-slate-700 pl-3 text-[11px]">
                  <span className="text-amber-300">+{solarHud.inKw.toFixed(1)} kW</span>
                  <span className="text-slate-500">|</span>
                  <span className="text-sky-300">-{solarHud.outKw.toFixed(1)} kW</span>
                  <span className={`font-bold ${solarHud.netKw >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                    ({solarHud.netKw >= 0 ? "+" : ""}{solarHud.netKw.toFixed(1)})
                  </span>
                </div>

                <div className="flex items-center gap-1 border-l border-slate-700 pl-3">
                  {(["eco", "cruise", "boost"] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => {
                        solarModeRef.current = m;
                        setSolarHud((prev) => ({ ...prev, driveMode: m }));
                      }}
                      className={`px-2 py-0.5 rounded text-[10px] font-black uppercase cursor-pointer transition ${
                        solarHud.driveMode === m
                          ? m === "boost"
                            ? "bg-amber-500 text-black"
                            : m === "eco"
                              ? "bg-emerald-500 text-black"
                              : "bg-sky-500 text-black"
                          : "bg-slate-800 text-slate-400 hover:text-white"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                <div className="hidden sm:flex items-center gap-1 border-l border-slate-700 pl-3 text-[10px] font-bold text-amber-200/90 uppercase tracking-wider">
                  <span>{solarHud.controlStop}</span>
                </div>
              </div>
            )}

            {/* F1 / GT Cockpit Dashboard & Animated Steering Wheel Overlay */}
            {cameraView === "cockpit" && (
              <div className="absolute inset-0 pointer-events-none z-20 flex flex-col justify-end overflow-hidden">
                {/* Windshield A-Pillar accents for cockpit framing */}
                <div className="absolute top-0 left-0 bottom-0 w-12 sm:w-20 bg-gradient-to-r from-black/85 via-slate-950/60 to-transparent border-r border-slate-800/30" />
                <div className="absolute top-0 right-0 bottom-0 w-12 sm:w-20 bg-gradient-to-l from-black/85 via-slate-950/60 to-transparent border-l border-slate-800/30" />

                {/* Dashboard Cowl Base */}
                <div className="absolute bottom-0 left-0 right-0 h-28 sm:h-36 bg-gradient-to-t from-black via-slate-950/95 to-transparent border-t border-slate-800/40 shadow-2xl" />

                {/* F1 Steering Wheel Assembly */}
                <div className="relative mx-auto mb-[-25px] sm:mb-[-15px] w-[300px] sm:w-[400px] md:w-[460px] h-[210px] sm:h-[260px] flex items-center justify-center">
                  
                  {/* Rotating Wheel Frame Container */}
                  <div
                    ref={steeringWheelRef}
                    className="relative w-full h-full bg-[#0d111a] rounded-[44px] border-4 border-slate-800 shadow-[0_20px_50px_rgba(0,0,0,0.9)] flex flex-col items-center justify-between p-3 sm:p-4 overflow-hidden origin-[50%_75%]"
                    style={{
                      backgroundImage: "radial-gradient(circle at 50% 50%, #1a2333 0%, #090d16 100%)",
                    }}
                  >
                    {/* Left Paddle Shifter (-) */}
                    <div className="absolute top-6 left-1 w-9 h-24 bg-slate-800 rounded-l-2xl border-l-2 border-red-500/80 shadow-lg transform -rotate-6 flex items-center justify-center text-xs font-mono font-bold text-slate-300">
                      -
                    </div>
                    {/* Right Paddle Shifter (+) */}
                    <div className="absolute top-6 right-1 w-9 h-24 bg-slate-800 rounded-r-2xl border-r-2 border-emerald-500/80 shadow-lg transform rotate-6 flex items-center justify-center text-xs font-mono font-bold text-slate-300">
                      +
                    </div>

                    {/* Leather Grips Left/Right */}
                    <div className="absolute top-0 bottom-0 left-0 w-11 sm:w-14 bg-gradient-to-r from-neutral-900 via-neutral-800 to-neutral-950 rounded-l-[40px] border-r-2 border-slate-700/60 flex flex-col justify-between py-5 items-center">
                      <div className="w-1.5 h-10 bg-red-600/90 rounded-full" />
                      <div className="w-1.5 h-10 bg-slate-700/80 rounded-full" />
                    </div>
                    <div className="absolute top-0 bottom-0 right-0 w-11 sm:w-14 bg-gradient-to-l from-neutral-900 via-neutral-800 to-neutral-950 rounded-r-[40px] border-l-2 border-slate-700/60 flex flex-col justify-between py-5 items-center">
                      <div className="w-1.5 h-10 bg-emerald-600/90 rounded-full" />
                      <div className="w-1.5 h-10 bg-slate-700/80 rounded-full" />
                    </div>

                    {/* Top Shift Lights Bar (RPM sequential LEDs) */}
                    <div className="w-full max-w-[220px] sm:max-w-[280px] h-5 sm:h-6 bg-slate-950 rounded-full border border-slate-800 flex items-center justify-between px-2.5 z-10 shadow-inner">
                      {Array.from({ length: 10 }).map((_, idx) => {
                        const currentRpm = isPlaying ? rmpRef.current : 0;
                        const ratio = currentRpm / 9000;
                        const threshold = (idx + 1) / 10;
                        const isActive = ratio >= threshold;
                        let colorClass = "bg-slate-800";
                        if (isActive) {
                          if (idx < 4) colorClass = "bg-emerald-500 shadow-[0_0_8px_#10b981]";
                          else if (idx < 7) colorClass = "bg-yellow-400 shadow-[0_0_8px_#facc15]";
                          else colorClass = "bg-red-600 animate-pulse shadow-[0_0_10px_#dc2626]";
                        }
                        return (
                          <div
                            key={idx}
                            className={`w-3 sm:w-3.5 h-3 sm:h-3.5 rounded-full transition-all duration-75 ${colorClass}`}
                          />
                        );
                      })}
                    </div>

                    {/* Integrated OLED Digital Telemetry Display */}
                    <div className="w-full max-w-[200px] sm:max-w-[260px] h-[80px] sm:h-[100px] bg-black/95 rounded-xl border-2 border-cyan-500/50 p-2 flex flex-col justify-between z-10 shadow-[0_0_15px_rgba(6,182,212,0.2)] font-mono">
                      <div className="flex justify-between items-center text-[9px] sm:text-[10px] text-cyan-400 font-bold border-b border-cyan-900/60 pb-1">
                        <span className="flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                          TELEMETRY
                        </span>
                        <span className="text-yellow-400">DRS READY</span>
                      </div>

                      <div className="flex justify-between items-center px-1">
                        {/* Gear */}
                        <div className="flex flex-col items-center">
                          <span className="text-[8px] sm:text-[9px] text-slate-400 uppercase">GEAR</span>
                          <span ref={wheelGearRef} className="text-xl sm:text-2xl font-black text-white glow-blue">
                            {isPlaying ? gearRef.current : 1}
                          </span>
                        </div>

                        {/* Speed */}
                        <div className="flex flex-col items-center">
                          <span className="text-[8px] sm:text-[9px] text-slate-400 uppercase">SPEED</span>
                          <div className="flex items-baseline gap-0.5">
                            <span ref={wheelSpeedRef} className="text-xl sm:text-2xl font-black text-red-500 glow-red">
                              {isPlaying ? Math.round(speedRef.current) : 0}
                            </span>
                            <span className="text-[8px] text-slate-400">KM/H</span>
                          </div>
                        </div>

                        {/* RPM */}
                        <div className="flex flex-col items-center">
                          <span className="text-[8px] sm:text-[9px] text-slate-400 uppercase">RPM</span>
                          <span ref={wheelRpmRef} className="text-xs sm:text-sm font-bold text-emerald-400">
                            {isPlaying ? Math.round(rmpRef.current) : 0}
                          </span>
                        </div>
                      </div>

                      {/* Mode status bar */}
                      <div className="flex justify-between text-[8px] sm:text-[9px] font-bold text-slate-400 bg-slate-900/90 px-1.5 py-0.5 rounded border border-slate-800">
                        <span className="text-emerald-400">STRAT 1</span>
                        <span className="text-cyan-300">{transmissionMode.toUpperCase()}</span>
                        <span className="text-purple-400">MIX 3</span>
                      </div>
                    </div>

                    {/* Wheel Control Buttons & Center F1 Badge */}
                    <div className="w-full max-w-[220px] sm:max-w-[280px] flex justify-between items-center z-10 pt-1">
                      {/* Left Dial Buttons */}
                      <div className="flex gap-1">
                        <div className="w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-red-600 border border-red-400 flex items-center justify-center text-[7px] font-bold text-white shadow">
                          RAD
                        </div>
                        <div className="w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-yellow-500 border border-yellow-300 flex items-center justify-center text-[7px] font-bold text-black shadow">
                          DRS
                        </div>
                      </div>

                      {/* Center Brand Badge */}
                      <div className={`px-2 py-0.5 rounded bg-gradient-to-r text-white font-black text-[8px] sm:text-[9px] tracking-widest uppercase border shadow ${isSolarMode ? "from-amber-600 to-amber-800 border-amber-400" : "from-red-600 to-red-800 border-red-500"}`}>
                        {isSolarMode ? "SOLAR • WSC" : "F1 • PRO"}
                      </div>

                      {/* Right Dial Buttons */}
                      <div className="flex gap-1">
                        <div className="w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-blue-600 border border-blue-400 flex items-center justify-center text-[7px] font-bold text-white shadow">
                          PIT
                        </div>
                        <div className="w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-emerald-600 border border-emerald-400 flex items-center justify-center text-[7px] font-bold text-white shadow">
                          SOC
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Viewport Camera Changer Overlay */}
            {isPlaying && !isPaused && (
              <div className="absolute bottom-24 lg:bottom-5 left-1/2 transform -translate-x-1/2 flex items-center gap-1.5 p-1 rounded-xl bg-slate-950/75 border border-slate-700/60 backdrop-blur-md z-30 shadow-xl">
                {(["chase", "cockpit", "hood"] as const).map((view) => (
                  <button
                    key={view}
                    onClick={() => setCameraView(view)}
                    className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-[10px] sm:text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer uppercase ${
                      cameraView === view
                        ? isSolarMode
                          ? "bg-amber-500 text-black shadow"
                          : "bg-red-600 text-white shadow"
                        : "text-slate-300 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <Eye className="w-3 h-3" /> {view}
                  </button>
                ))}
                <span className="hidden sm:inline text-[9px] font-mono text-slate-400 px-1.5 border-l border-slate-700">[C]</span>
              </div>
            )}

            {/* Responsive Touch Steering & Pedals (Mobile / Tablet only) */}
            {isPlaying && !isPaused && (
              <div className="lg:hidden absolute inset-x-4 bottom-4 z-30 flex items-end justify-between pointer-events-none select-none">
                <div className="flex gap-2.5 pointer-events-auto">
                  <button
                    type="button"
                    aria-label="Steer Left"
                    onPointerDown={(e) => { e.preventDefault(); setVirtualKey(KEYS.LEFT, true); }}
                    onPointerUp={() => setVirtualKey(KEYS.LEFT, false)}
                    onPointerLeave={() => setVirtualKey(KEYS.LEFT, false)}
                    onPointerCancel={() => setVirtualKey(KEYS.LEFT, false)}
                    className="w-16 h-16 rounded-2xl bg-slate-950/75 active:bg-white/25 border border-slate-600/70 backdrop-blur-md flex items-center justify-center text-white shadow-xl touch-none"
                  >
                    <ChevronLeft className="w-8 h-8" />
                  </button>
                  <button
                    type="button"
                    aria-label="Steer Right"
                    onPointerDown={(e) => { e.preventDefault(); setVirtualKey(KEYS.RIGHT, true); }}
                    onPointerUp={() => setVirtualKey(KEYS.RIGHT, false)}
                    onPointerLeave={() => setVirtualKey(KEYS.RIGHT, false)}
                    onPointerCancel={() => setVirtualKey(KEYS.RIGHT, false)}
                    className="w-16 h-16 rounded-2xl bg-slate-950/75 active:bg-white/25 border border-slate-600/70 backdrop-blur-md flex items-center justify-center text-white shadow-xl touch-none"
                  >
                    <ChevronRight className="w-8 h-8" />
                  </button>
                </div>
                <div className="flex gap-2.5 pointer-events-auto">
                  <button
                    type="button"
                    aria-label="Brake"
                    onPointerDown={(e) => { e.preventDefault(); setVirtualKey(KEYS.DOWN, true); }}
                    onPointerUp={() => setVirtualKey(KEYS.DOWN, false)}
                    onPointerLeave={() => setVirtualKey(KEYS.DOWN, false)}
                    onPointerCancel={() => setVirtualKey(KEYS.DOWN, false)}
                    className="w-16 h-16 rounded-2xl bg-red-950/75 active:bg-red-600 border border-red-500/60 backdrop-blur-md flex items-center justify-center text-red-200 font-mono font-black text-[10px] tracking-wider shadow-xl touch-none"
                  >
                    BRK
                  </button>
                  <button
                    type="button"
                    aria-label="Throttle"
                    onPointerDown={(e) => { e.preventDefault(); setVirtualKey(KEYS.UP, true); }}
                    onPointerUp={() => setVirtualKey(KEYS.UP, false)}
                    onPointerLeave={() => setVirtualKey(KEYS.UP, false)}
                    onPointerCancel={() => setVirtualKey(KEYS.UP, false)}
                    className={`w-18 h-16 rounded-2xl border backdrop-blur-md flex items-center justify-center font-mono font-black text-[11px] tracking-wider shadow-xl touch-none ${
                      isSolarMode
                        ? "bg-amber-950/75 active:bg-amber-500 active:text-black border-amber-500/60 text-amber-200"
                        : "bg-emerald-950/75 active:bg-emerald-500 active:text-black border-emerald-500/60 text-emerald-200"
                    }`}
                  >
                    GAS
                  </button>
                </div>
              </div>
            )}
          </div>

        {/* Right Hand Side: Digital Dashboard Instrument console (Floating Overlay) */}
        <div className="absolute right-6 top-6 bottom-6 w-80 z-10 bg-transparent p-5 rounded-xl flex flex-col justify-between hidden lg:flex pointer-events-auto overflow-y-auto">
          
          {/* Compact Keycap Controls */}
          <div className="p-4 rounded-xl bg-slate-900/40 border border-slate-800/60">
            <h3 className="text-[11px] font-bold tracking-widest text-slate-300 uppercase mb-3 flex items-center gap-1.5">
              CONTROLS
            </h3>
            <div className="flex flex-col gap-2 text-[11px] font-mono">
              <div className="flex items-center justify-between gap-2">
                <span className="flex gap-1"><kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-white border border-slate-600">W</kbd><kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-white border border-slate-600">S</kbd></span>
                <span className="text-slate-400">Throttle / Brake</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex gap-1"><kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-white border border-slate-600">A</kbd><kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-white border border-slate-600">D</kbd></span>
                <span className="text-slate-400">Steer (Arrows ok)</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-white border border-slate-600">R</kbd>
                <span className="text-slate-400">Rejoin Track</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-white border border-slate-600">C</kbd>
                <span className="text-slate-400">Switch Camera</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex gap-1"><kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-white border border-slate-600">Esc</kbd><kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-white border border-slate-600">P</kbd></span>
                <span className="text-slate-400">Pause Race</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <kbd className={`px-1.5 py-0.5 rounded border ${isRecording ? "bg-red-600 text-white border-red-400" : "bg-slate-800 text-white border-slate-600"}`}>V</kbd>
                <span className={isRecording ? "text-red-400 font-bold" : "text-slate-400"}>
                  {isRecording ? `Stop Rec (${formatRecordingDuration(recordingSec)})` : "Record Clip"}
                </span>
              </div>

              {isSolarMode && (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-amber-500/25">
                  <kbd className="px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/50">B</kbd>
                  <span className="text-amber-300">Eco / Cruise / Boost</span>
                </div>
              )}

              {transmissionMode === "Manual" && (
                <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-white border border-slate-600">Shift</kbd>
                    <span className="text-red-300">Gear Up</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-white border border-slate-600">Ctrl / X</kbd>
                    <span className="text-red-300">Gear Down</span>
                  </div>
                </div>
              )}

              {currentCar.isFlyingCar && (
                <div className="flex flex-col gap-1.5 pt-2 border-t border-cyan-800/60">
                  <div className="flex items-center justify-between gap-2">
                    <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 border border-cyan-500/50">F</kbd>
                    <span className="text-cyan-300">Toggle VTOL Flight</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex gap-1"><kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 border border-cyan-500/50">E</kbd><kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 border border-cyan-500/50">Q</kbd></span>
                    <span className="text-cyan-300">Climb / Descend</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Core Telemetry Gauge Box */}
          <div className="flex flex-col gap-3 mt-auto pt-4">
            <h2 className="text-[11px] font-bold tracking-widest text-slate-300 uppercase flex items-center gap-1.5">
              <Zap className={`w-3.5 h-3.5 ${isSolarMode ? "text-amber-400" : "text-red-400"}`} />
              {isSolarMode ? "SOLAR TELEMETRY" : "LIVE INSTRUMENTS"}
            </h2>

            <div className="p-4 rounded-xl bg-slate-900/40 border border-slate-800 flex flex-col gap-4 text-center">
              {/* Massive digital velocity meter */}
              <div className="flex flex-col">
                <span className={`text-5xl font-extrabold font-mono leading-none ${isSolarMode ? "text-amber-400" : "text-red-500 glow-red"}`}>
                  {isPlaying ? Math.round(speedRef.current) : 0}
                </span>
                <span className="text-[10px] font-mono tracking-widest text-slate-400 uppercase mt-1">KM/H</span>
              </div>

              {/* Dynamic RPM / Drive Output gauge */}
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-[11px] font-mono text-slate-400 font-semibold px-0.5">
                  <span>{isSolarMode ? "MOTOR OUTPUT" : "RPM"}</span>
                  <span className={rmpRef.current > 7800 ? "text-red-400 font-bold" : "text-slate-200"}>
                    {isPlaying ? (isSolarMode ? `${solarHud.outKw.toFixed(1)} kW` : rmpRef.current) : (isSolarMode ? "0.0 kW" : 0)}
                  </span>
                </div>
                {/* Visual bar gradient */}
                <div className="h-3.5 w-full bg-slate-800 rounded border border-slate-700 overflow-hidden flex">
                  {Array.from({ length: 40 }).map((_, idx) => {
                    const activeRatio = isSolarMode
                      ? Math.min(1, solarHud.outKw / 9)
                      : (isPlaying ? rmpRef.current : 0) / 9000;
                    const segmentRatio = idx / 40;
                    const isActive = segmentRatio <= activeRatio;
                    return (
                      <div
                        key={idx}
                        className={`h-full flex-1 border-r border-slate-900/40 transition-all ${
                          isActive
                            ? idx < 20
                              ? "bg-emerald-500"
                              : idx < 32
                              ? "bg-amber-400"
                              : "bg-red-500 animate-pulse"
                            : "bg-slate-800/40"
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Grid with Gear ratio and Lateral Gs */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="p-2.5 bg-slate-950/60 rounded-lg border border-slate-800">
                  <p className="text-[10px] font-mono text-slate-400 uppercase">GEAR</p>
                  <p className="text-2xl font-bold font-mono text-slate-100 glow-blue">
                    {isPlaying ? gearRef.current : 1}
                  </p>
                </div>
                <div className="p-2.5 bg-slate-950/60 rounded-lg border border-slate-800">
                  <p className="text-[10px] font-mono text-slate-400 uppercase">{isSolarMode ? "SOLAR SOC" : "LATERAL G"}</p>
                  <p className={`text-base font-bold font-mono mt-1 ${isSolarMode ? (solarHud.lowBattery ? "text-red-400" : "text-emerald-400") : "text-slate-100"}`}>
                    {isSolarMode
                      ? `${solarHud.soc}%`
                      : `${isPlaying ? (1.0 + (speedRef.current / currentCar.currentSpecs.topSpeed) * (currentCar.currentSpecs.grip - 1.0)).toFixed(2) : "0.00"} G`}
                  </p>
                </div>
              </div>

              {/* VTOL Altimeter & SpaceX Thruster Status */}
              {currentCar.isFlyingCar && (
                <div className="p-3 bg-cyan-950/40 rounded-xl border border-cyan-500/50 flex flex-col gap-1.5 text-left">
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] font-mono font-bold text-cyan-400 uppercase flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${isFlightMode ? "bg-cyan-400 animate-ping" : "bg-slate-600"}`} />
                      VTOL ALTIMETER
                    </span>
                    <span className="text-xs font-mono font-black text-white">
                      {isFlightMode ? `${((flightAltitudeRef.current || 70) / 5).toFixed(1)} M` : "GROUND"}
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-800 rounded overflow-hidden flex">
                    <div 
                      className="h-full bg-cyan-400 transition-all duration-150" 
                      style={{ width: isFlightMode ? "85%" : "0%" }}
                    />
                  </div>
                  <div className="flex justify-between text-[9px] font-mono text-cyan-300/80">
                    <span>{isFlightMode ? "ANTI-GRAV GLIDE: BYPASS" : "WHEELS DOWN"}</span>
                    <span>SPACEX BOOST: READY</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
