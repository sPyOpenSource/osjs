import React, { useRef, useEffect, useState } from "react";
import * as THREE from "three";
import { Heart, Shield, Maximize2, Minimize2, Award, Sun, Moon, Sunrise, Sunset, Compass, Flag } from "lucide-react";
import { PlayerState, Enemy, Particle, LevelConfig, RemotePlayer, PowerupItem, TimeOfDay } from "../types";
import RadarMap from "./RadarMap";
import {
  playPumpAction,
  playWeaponSwitch,
  playShellEject,
  playReloadMechanical,
} from "../utils/audio";
import {
  buildPistol3D,
  buildShotgun3D,
  buildPlasma3D,
  Weapon3DInstance,
} from "../utils/weapon3DModels";
import {
  OPEN_WORLD_POIS,
  getOpenWorldZoneName,
  getTerrainHeight,
} from "../utils/openWorldGenerator";
import {
  OpenWorldSceneController,
  buildOpenWorldScene,
} from "../utils/openWorldScene";
import { findTargetUnderCrosshair } from "../utils/aimHelper";

interface RaycasterScreenProps {
  player: PlayerState;
  enemies: Enemy[];
  particles: Particle[];
  level: LevelConfig;
  scanlines: boolean;
  reticle: string;
  otherPlayers?: RemotePlayer[];
  powerups?: PowerupItem[];
  capturedPoiIds?: string[];
  timeOfDay?: TimeOfDay;
  onCycleTimeOfDay?: () => void;
  isSprinting?: boolean;
  onMouseLook?: (deltaYaw: number, deltaPitch: number) => void;
  playerAimRef?: React.MutableRefObject<PlayerState | null>;
  onFire?: () => void;
  onReload?: () => void;
  gameState?: "INTRO" | "PLAYING" | "GAMEOVER" | "LEVEL_COMPLETE" | "VICTORY_ALL";
  onAdvanceLevel?: () => void;
  onResetLevel?: () => void;
  onExitToIntro?: () => void;
  isReloading?: boolean;
}

export default function RaycasterScreen({
  player,
  enemies,
  particles,
  level,
  scanlines,
  reticle,
  otherPlayers = [],
  powerups = [],
  capturedPoiIds = [],
  timeOfDay = "dusk",
  onCycleTimeOfDay,
  isSprinting = false,
  onMouseLook,
  playerAimRef,
  onFire,
  onReload,
  gameState = "PLAYING",
  onAdvanceLevel,
  onResetLevel,
  onExitToIntro,
  isReloading = false,
}: RaycasterScreenProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Weapon Animation States & References
  const [isDrawing, setIsDrawing] = useState(false);
  const prevWeaponIdxRef = useRef(player.currentWeaponIndex);
  const [casings, setCasings] = useState<
    { id: string; type: "shotgun" | "pistol" | "plasma"; key: number }[]
  >([]);
  const prevFiringRef = useRef(player.isFiring);

  // Motion reference for 60fps walking bob & turn inertia sway
  const motionRef = useRef({
    lastX: player.x,
    lastY: player.y,
    lastAngle: player.angle,
    walkDist: 0,
    currBobX: 0,
    currBobY: 0,
    currSwayX: 0,
    currSwayRot: 0,
  });

  // Weapon switch draw sequence
  useEffect(() => {
    if (prevWeaponIdxRef.current !== player.currentWeaponIndex) {
      prevWeaponIdxRef.current = player.currentWeaponIndex;
      setIsDrawing(true);
      playWeaponSwitch();
      const timer = setTimeout(() => setIsDrawing(false), 360);
      return () => clearTimeout(timer);
    }
  }, [player.currentWeaponIndex]);

  // Keep latest weapon id available for reload sound effect without re-triggering on ammo updates
  const curWeaponIdRef = useRef<string>(player.weapons[player.currentWeaponIndex]?.id || "pistol");
  curWeaponIdRef.current = player.weapons[player.currentWeaponIndex]?.id || "pistol";

  // Audio synchronization for multi-stage reload animations
  useEffect(() => {
    if (isReloading) {
      const curW = curWeaponIdRef.current;
      playReloadMechanical("start");
      const t1 = setTimeout(() => {
        playReloadMechanical("insert");
      }, 500);
      const t2 = setTimeout(() => {
        if (curW === "shotgun") {
          playPumpAction();
        } else {
          playReloadMechanical("ready");
        }
      }, 1080);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
      };
    }
  }, [isReloading]);

  // Screen-space casing ejections & vapor
  useEffect(() => {
    if (!prevFiringRef.current && player.isFiring) {
      const curW = player.weapons[player.currentWeaponIndex]?.id || "pistol";
      const cid = `casing-${Date.now()}-${Math.random()}`;

      if (curW === "shotgun") {
        // Eject 12-gauge shell at 280ms when pump action racks back
        const pumpTimer = setTimeout(() => {
          playShellEject();
          setCasings((prev) => [...prev, { id: cid, type: "shotgun", key: Date.now() }]);
        }, 280);

        const cleanTimer = setTimeout(() => {
          setCasings((prev) => prev.filter((c) => c.id !== cid));
        }, 1100);

        return () => {
          clearTimeout(pumpTimer);
          clearTimeout(cleanTimer);
        };
      } else if (curW === "pistol") {
        // Instant Gauss cartridge eject
        playShellEject();
        setCasings((prev) => [...prev, { id: cid, type: "pistol", key: Date.now() }]);
        const cleanTimer = setTimeout(() => {
          setCasings((prev) => prev.filter((c) => c.id !== cid));
        }, 650);
        return () => clearTimeout(cleanTimer);
      } else if (curW === "plasma") {
        setCasings((prev) => [...prev, { id: cid, type: "plasma", key: Date.now() }]);
        const cleanTimer = setTimeout(() => {
          setCasings((prev) => prev.filter((c) => c.id !== cid));
        }, 550);
        return () => clearTimeout(cleanTimer);
      }
    }
    prevFiringRef.current = player.isFiring;
  }, [player.isFiring, player.currentWeaponIndex, player.weapons]);

  // Sync fullscreen state based on native browser fullscreen change events
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    document.addEventListener("mozfullscreenchange", handleFullscreenChange);
    document.addEventListener("MSFullscreenChange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
      document.removeEventListener("mozfullscreenchange", handleFullscreenChange);
      document.removeEventListener("MSFullscreenChange", handleFullscreenChange);
    };
  }, []);

  const toggleFullscreen = () => {
    const container = containerRef.current;
    if (!container) return;
    if (!document.fullscreenElement) {
      if (container.requestFullscreen) {
        container.requestFullscreen();
      } else if ((container as any).webkitRequestFullscreen) {
        (container as any).webkitRequestFullscreen();
      } else if ((container as any).msRequestFullscreen) {
        (container as any).msRequestFullscreen();
      }
    } else {
      if (typeof document.exitFullscreen === "function") {
        //document.exitFullscreen();
      } else if ((document as any).webkitExitFullscreen) {
        //(document as any).webkitExitFullscreen();
      } else if ((document as any).msExitFullscreen) {
        //(document as any).msExitFullscreen();
      }
    }
  };

  // Pointer Lock + free-mouse hover aiming state (zero-friction in browsers and iframes)
  const [isPointerLocked, setIsPointerLocked] = useState(false);
  const [isTargetLocked, setIsTargetLocked] = useState(false);
  const targetLockedRef = useRef(false);
  const hoverAimRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const mouseDownRef = useRef(false);
  const autoFireIntervalRef = useRef<number | null>(null);
  const onMouseLookRef = useRef(onMouseLook);
  const onFireRef = useRef(onFire);
  const onReloadRef = useRef(onReload);
  const gameStateRef = useRef(gameState);
  const playerLiveRef = useRef(playerAimRef);
  useEffect(() => {
    onMouseLookRef.current = onMouseLook;
    onFireRef.current = onFire;
    onReloadRef.current = onReload;
    gameStateRef.current = gameState;
    playerLiveRef.current = playerAimRef;
  }, [onMouseLook, onFire, onReload, gameState, playerAimRef]);

  const stopAutoFire = () => {
    mouseDownRef.current = false;
    if (autoFireIntervalRef.current !== null) {
      window.clearInterval(autoFireIntervalRef.current);
      autoFireIntervalRef.current = null;
    }
  };

  const startAutoFire = () => {
    if (gameStateRef.current !== "PLAYING" || !onFireRef.current) return;
    onFireRef.current();
    mouseDownRef.current = true;
    if (autoFireIntervalRef.current === null) {
      autoFireIntervalRef.current = window.setInterval(() => {
        if (!mouseDownRef.current || gameStateRef.current !== "PLAYING") {
          stopAutoFire();
          return;
        }
        onFireRef.current?.();
      }, 90);
    }
  };

  useEffect(() => {
    const handlePointerLockChange = () => {
      const locked = document.pointerLockElement === canvasRef.current;
      setIsPointerLocked(locked);
      if (locked) {
        hoverAimRef.current.active = false;
      } else {
        stopAutoFire();
      }
    };
    const handleMouseMove = (e: MouseEvent) => {
      if (!onMouseLookRef.current || gameStateRef.current !== "PLAYING") return;

      // Mode A: True unbounded 360° FPS Pointer Lock aim
      if (document.pointerLockElement === canvasRef.current) {
        const dx = e.movementX || 0;
        const dy = e.movementY || 0;
        if (dx !== 0 || dy !== 0) {
          onMouseLookRef.current(dx * 0.0028, -dy * 0.0022);
        }
        return;
      }

      // Mode B: Instant free-mouse hover aiming inside viewport (iframe-safe fallback)
      if (!hoverAimRef.current.active) return;
      const dx = e.clientX - hoverAimRef.current.lastX;
      const dy = e.clientY - hoverAimRef.current.lastY;
      hoverAimRef.current.lastX = e.clientX;
      hoverAimRef.current.lastY = e.clientY;
      if (dx !== 0 || dy !== 0) {
        // Ignore abnormal jump spikes when browser warps cursor
        const clampedDx = Math.max(-90, Math.min(90, dx));
        const clampedDy = Math.max(-90, Math.min(90, dy));
        onMouseLookRef.current(clampedDx * 0.0042, -clampedDy * 0.003);
      }
    };
    const handleWindowMouseDown = (e: MouseEvent) => {
      if (gameStateRef.current !== "PLAYING") return;
      if (document.pointerLockElement !== canvasRef.current) return;
      if (e.button === 0) {
        startAutoFire();
      } else if (e.button === 2) {
        e.preventDefault();
        stopAutoFire();
        onReloadRef.current?.();
      }
    };
    const handleWindowMouseUp = (e: MouseEvent) => {
      if (e.button === 0) {
        stopAutoFire();
      }
    };
    const handleContextMenu = (e: MouseEvent) => {
      if (document.pointerLockElement === canvasRef.current && gameStateRef.current === "PLAYING") {
        e.preventDefault();
      }
    };
    const handleWindowBlur = () => {
      stopAutoFire();
      hoverAimRef.current.active = false;
    };

    document.addEventListener("pointerlockchange", handlePointerLockChange);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mousedown", handleWindowMouseDown);
    window.addEventListener("mouseup", handleWindowMouseUp);
    window.addEventListener("contextmenu", handleContextMenu);
    window.addEventListener("blur", handleWindowBlur);
    return () => {
      stopAutoFire();
      document.removeEventListener("pointerlockchange", handlePointerLockChange);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mousedown", handleWindowMouseDown);
      window.removeEventListener("mouseup", handleWindowMouseUp);
      window.removeEventListener("contextmenu", handleContextMenu);
      window.removeEventListener("blur", handleWindowBlur);
      if (document.pointerLockElement === canvasRef.current) {
        document.exitPointerLock?.();
      }
    };
  }, []);

  // Sync references to bypass clashing closure scopes in Three.js animation frame render loops
  const stateRef = useRef({
    player,
    enemies,
    particles,
    otherPlayers,
    powerups,
    capturedPoiIds,
    timeOfDay,
    level,
    isReloading,
  });
  useEffect(() => {
    stateRef.current = {
      player,
      enemies,
      particles,
      otherPlayers,
      powerups,
      capturedPoiIds,
      timeOfDay,
      level,
      isReloading,
    };
  }, [player, enemies, particles, otherPlayers, powerups, capturedPoiIds, timeOfDay, level, isReloading]);

  // Main Three.js setup and rebuild hook
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Get current dimensions
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;

    // 1. Scene setup
    const scene = new THREE.Scene();
    const isOpenWorld = !!level.isOpenWorld;
    scene.background = new THREE.Color(isOpenWorld ? "#1b283f" : "#020617");
    if (!isOpenWorld) {
      // Deep black-blue fog for amazing cyber hallway atmosphere!
      scene.fog = new THREE.FogExp2("#020617", 0.16);
    }

    // 2. Camera setup (extended far plane for open-world mountain vistas)
    const camera = new THREE.PerspectiveCamera(75, width / height, 0.05, isOpenWorld ? 260 : 50);

    // 3. Renderer setup
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height, false);

    // Player shoulder / muzzle flash light
    const playerLight = new THREE.PointLight(0x06b6d4, isOpenWorld ? 0.4 : 1.8, 8.5, 1.2);
    scene.add(playerLight);

    // World branch: procedural outdoor open world OR enclosed indoor campaign
    let openWorldCtrl: OpenWorldSceneController | null = null;
    let ambientLight: THREE.AmbientLight | null = null;
    let exitLight: THREE.PointLight | null = null;
    let floorGeo: THREE.PlaneGeometry | null = null;
    let floorMat: THREE.MeshStandardMaterial | null = null;
    let ceilingGeo: THREE.PlaneGeometry | null = null;
    let ceilingMat: THREE.MeshStandardMaterial | null = null;
    let wallGeo: THREE.BoxGeometry | null = null;
    let matStandard: THREE.MeshStandardMaterial | null = null;
    let matReactor: THREE.MeshStandardMaterial | null = null;
    let matToxic: THREE.MeshStandardMaterial | null = null;
    let matExit: THREE.MeshStandardMaterial | null = null;
    const wallsGroup = new THREE.Group();

    if (isOpenWorld) {
      openWorldCtrl = buildOpenWorldScene(scene, renderer, stateRef.current.timeOfDay || "dusk");
    } else {
      // Coordinate settings
      const grid = level.wallGrid;
      const mapHeight = grid.length;
      const mapWidth = grid[0].length;

      // 4. FLOOR MESH
      floorGeo = new THREE.PlaneGeometry(mapWidth * 1.5, mapHeight * 1.5);
      floorMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(level.floorColor),
        roughness: 0.8,
        metalness: 0.6,
      });
      const floorMesh = new THREE.Mesh(floorGeo, floorMat);
      floorMesh.rotation.x = -Math.PI / 2;
      floorMesh.position.set(mapWidth / 2, 0, mapHeight / 2);
      scene.add(floorMesh);

      // 5. CEILING MESH
      ceilingGeo = new THREE.PlaneGeometry(mapWidth * 1.5, mapHeight * 1.5);
      ceilingMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(level.ceilingColor),
        roughness: 0.85,
        metalness: 0.4,
      });
      const ceilingMesh = new THREE.Mesh(ceilingGeo, ceilingMat);
      ceilingMesh.rotation.x = Math.PI / 2;
      ceilingMesh.position.set(mapWidth / 2, 1.2, mapHeight / 2); // Ceiling height at 1.2
      scene.add(ceilingMesh);

      // 6. LIGHTING
      ambientLight = new THREE.AmbientLight(0x0a1220, 0.5);
      scene.add(ambientLight);

      // 7. LEVEL WALLS BUILD
      wallGeo = new THREE.BoxGeometry(1, 1.2, 1);

      matStandard = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        metalness: 0.2,
        roughness: 0.5,
      });
      matReactor = new THREE.MeshStandardMaterial({
        color: 0xeab308,
        emissive: 0xeab308,
        emissiveIntensity: 0.65,
        metalness: 0.5,
        roughness: 0.4,
      });
      matToxic = new THREE.MeshStandardMaterial({
        color: 0x7f1d1d,
        emissive: 0x7f1d1d,
        emissiveIntensity: 0.25,
        roughness: 0.9,
      });
      matExit = new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        emissive: 0x06b6d4,
        emissiveIntensity: 0.85,
        metalness: 0.3,
        roughness: 0.15,
      });

      scene.add(wallsGroup);

      for (let r = 0; r < mapHeight; r++) {
        for (let c = 0; c < mapWidth; c++) {
          const wallType = grid[r][c];
          if (wallType > 0) {
            let chosenMat = matStandard;
            if (wallType === 2) chosenMat = matReactor;
            if (wallType === 3) chosenMat = matToxic;
            if (wallType === 4) {
              chosenMat = matExit;
              if (!exitLight) {
                exitLight = new THREE.PointLight(0x22d3ee, 2.5, 5, 1);
                exitLight.position.set(c + 0.5, 0.6, r + 0.5);
                scene.add(exitLight);
              }
            }

            const wallBlock = new THREE.Mesh(wallGeo, chosenMat);
            wallBlock.position.set(c + 0.5, 0.6, r + 0.5);
            wallsGroup.add(wallBlock);
          }
        }
      }
    }

    // 8. PROCEDURAL CHARACTER, POWERUPS AND SPRITES DICTIONARIES
    const enemiesGroup = new THREE.Group();
    const playersGroup = new THREE.Group();
    const particlesGroup = new THREE.Group();
    const powerupsGroup = new THREE.Group();
    scene.add(enemiesGroup);
    scene.add(playersGroup);
    scene.add(particlesGroup);
    scene.add(powerupsGroup);

    const enemyMeshMap = new Map<string, THREE.Group>();
    const playerMeshMap = new Map<string, THREE.Group>();
    const particleMeshMap = new Map<string, THREE.Mesh>();
    const powerupMeshMap = new Map<string, THREE.Group>();

    // Shared geometries/materials for 3D powerups
    const pwrRingGeo = new THREE.TorusGeometry(0.24, 0.025, 8, 20);
    const pwrCoreGeo = new THREE.OctahedronGeometry(0.16, 0);
    const pwrBoxGeo = new THREE.BoxGeometry(0.22, 0.18, 0.22);
    const pwrHealthMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 0.75,
      metalness: 0.3,
      roughness: 0.25,
    });
    const pwrAmmoMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.65,
      metalness: 0.5,
      roughness: 0.3,
    });
    const pwrShieldMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.75,
      metalness: 0.4,
      roughness: 0.2,
    });

    const groundAt = (x: number, y: number) => (isOpenWorld ? getTerrainHeight(x, y) : 0);

    // Shared Geometries for model structures (highly optimized)
    const droneCoreGeo = new THREE.SphereGeometry(0.16, 16, 16);
    const droneEyeGeo = new THREE.SphereGeometry(0.06, 8, 8);
    const dronePropGeo = new THREE.BoxGeometry(0.12, 0.02, 0.04);

    const soldierTorsoGeo = new THREE.CylinderGeometry(0.12, 0.08, 0.35, 12);
    const soldierHeadGeo = new THREE.SphereGeometry(0.08, 12, 12);
    const soldierVisorGeo = new THREE.BoxGeometry(0.1, 0.025, 0.03);
    const soldierGunGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.18, 8);

    const demonScale = 1.6;
    const demonTorsoGeo = new THREE.SphereGeometry(0.24, 16, 16);
    const demonHeadGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    const demonHornGeo = new THREE.ConeGeometry(0.04, 0.12, 8);
    const demonShoulderGeo = new THREE.BoxGeometry(0.12, 0.12, 0.12);

    const bulletSparkGeo = new THREE.BoxGeometry(0.04, 0.04, 0.04);

    // Helper functions to compile procedurally gorgeous dynamic meshes on demand!
    const constructDroneMesh = () => {
      const droneGroup = new THREE.Group();

      const chassisMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.9,
        roughness: 0.2,
      });
      const coreMesh = new THREE.Mesh(droneCoreGeo, chassisMat);
      droneGroup.add(coreMesh);

      // Cybernetic blinking eye lens
      const lensMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
      const eyeMesh = new THREE.Mesh(droneEyeGeo, lensMat);
      eyeMesh.position.set(0, 0.02, 0.12);
      eyeMesh.name = "eye";
      droneGroup.add(eyeMesh);

      // Propeller side shield brackets
      const leftRotor = new THREE.Mesh(dronePropGeo, chassisMat);
      leftRotor.position.set(-0.25, 0.04, 0);
      leftRotor.name = "prop_left";
      const rightRotor = new THREE.Mesh(dronePropGeo, chassisMat);
      rightRotor.position.set(0.25, 0.04, 0);
      rightRotor.name = "prop_right";
      droneGroup.add(leftRotor);
      droneGroup.add(rightRotor);

      return droneGroup;
    };

    const constructSoldierMesh = () => {
      const soldierGroup = new THREE.Group();

      const armorMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.8,
        roughness: 0.4,
      });
      const torso = new THREE.Mesh(soldierTorsoGeo, armorMat);
      soldierGroup.add(torso);

      const head = new THREE.Mesh(soldierHeadGeo, armorMat);
      head.position.set(0, 0.26, 0);
      soldierGroup.add(head);

      const visorMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
      const visor = new THREE.Mesh(soldierVisorGeo, visorMat);
      visor.position.set(0, 0.28, 0.065);
      visor.name = "visor";
      soldierGroup.add(visor);

      const barrelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9 });
      const gun = new THREE.Mesh(soldierGunGeo, barrelMat);
      gun.rotation.x = Math.PI / 2;
      gun.position.set(0.08, -0.05, 0.16);
      soldierGroup.add(gun);

      return soldierGroup;
    };

    const constructCyberDemonMesh = () => {
      const demonGroup = new THREE.Group();

      const bruteMat = new THREE.MeshStandardMaterial({
        color: 0x450a0a,
        metalness: 0.4,
        roughness: 0.8,
      });
      const torso = new THREE.Mesh(demonTorsoGeo, bruteMat);
      demonGroup.add(torso);

      const metalMat = new THREE.MeshStandardMaterial({
        color: 0x3b4252,
        metalness: 0.9,
        roughness: 0.35,
      });
      const skull = new THREE.Mesh(demonHeadGeo, metalMat);
      skull.position.set(0, 0.22, 0.12);
      demonGroup.add(skull);

      // Glowing twin eyes
      const redEyeMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      const eyeLeft = new THREE.Mesh(droneEyeGeo, redEyeMat);
      eyeLeft.position.set(-0.05, 0.24, 0.18);
      const eyeRight = new THREE.Mesh(droneEyeGeo, redEyeMat);
      eyeRight.position.set(0.05, 0.24, 0.18);
      demonGroup.add(eyeLeft);
      demonGroup.add(eyeRight);

      // Robotic hydraulic armor shoulder plates
      const shoulderLeft = new THREE.Mesh(demonShoulderGeo, metalMat);
      shoulderLeft.position.set(-0.35, 0.12, 0);
      const shoulderRight = new THREE.Mesh(demonShoulderGeo, metalMat);
      shoulderRight.position.set(0.35, 0.12, 0);
      demonGroup.add(shoulderLeft);
      demonGroup.add(shoulderRight);

      // Ominous bio horns
      const boneMat = new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.9 });
      const hornLeft = new THREE.Mesh(demonHornGeo, boneMat);
      hornLeft.position.set(-0.1, 0.36, 0.1);
      hornLeft.rotation.z = 0.3;
      const hornRight = new THREE.Mesh(demonHornGeo, boneMat);
      hornRight.position.set(0.1, 0.36, 0.1);
      hornRight.rotation.z = -0.3;
      demonGroup.add(hornLeft);
      demonGroup.add(hornRight);

      // Scale model up overall
      demonGroup.scale.set(demonScale, demonScale, demonScale);

      return demonGroup;
    };

    const constructRemotePlayerMesh = (playerColor: string) => {
      const peerGroup = new THREE.Group();

      const suitColor = new THREE.Color(playerColor || "#06b6d4");
      const armorMat = new THREE.MeshStandardMaterial({
        color: suitColor,
        metalness: 0.75,
        roughness: 0.3,
      });

      // Capsule chest body structure
      const capsuleGeo = new THREE.CapsuleGeometry(0.13, 0.32, 4, 10);
      const compositeBody = new THREE.Mesh(capsuleGeo, armorMat);
      compositeBody.position.set(0, 0, 0);
      peerGroup.add(compositeBody);

      // Helmet sphere
      const helmetMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.95 });
      const helmet = new THREE.Mesh(soldierHeadGeo, helmetMat);
      helmet.position.set(0, 0.22, 0);
      peerGroup.add(helmet);

      // Neon glowing tracking visor
      const visorMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 0.8,
      });
      const visor = new THREE.Mesh(soldierVisorGeo, visorMat);
      visor.position.set(0, 0.23, 0.07);
      visor.name = "visor";
      peerGroup.add(visor);

      // Plasma Assault Rifle
      const gunMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9 });
      const mainRifle = new THREE.Mesh(soldierGunGeo, gunMat);
      mainRifle.rotation.x = Math.PI / 2;
      mainRifle.position.set(0.1, -0.06, 0.15);
      peerGroup.add(mainRifle);

      // Weapon muzzle flash light source
      const flashGeo = new THREE.SphereGeometry(0.08, 8, 8);
      const flashMat = new THREE.MeshBasicMaterial({ color: 0xeab308 });
      const emitter = new THREE.Mesh(flashGeo, flashMat);
      emitter.position.set(0.1, -0.06, 0.28);
      emitter.visible = false;
      emitter.name = "muzzle_spark";
      peerGroup.add(emitter);

      return peerGroup;
    };

    // 8.5. 3D PROCEDURAL FIRST-PERSON WEAPON VIEWMODEL SCENE & LIGHTING
    const weaponScene = new THREE.Scene();
    const weaponCamera = new THREE.PerspectiveCamera(54, width / height, 0.01, 10);
    weaponCamera.position.set(0, 0, 0);

    // Dedicated cinematic lighting for 3D viewmodel (specular highlights, rim lights, cyber glow)
    const weaponAmbient = new THREE.AmbientLight(0xffffff, 0.85);
    weaponScene.add(weaponAmbient);

    const weaponKeyLight = new THREE.DirectionalLight(0xffffff, 1.9);
    weaponKeyLight.position.set(0.8, 1.8, 0.6);
    weaponScene.add(weaponKeyLight);

    const weaponRimLight = new THREE.DirectionalLight(0x06b6d4, 1.4);
    weaponRimLight.position.set(-1.2, 0.9, -0.6);
    weaponScene.add(weaponRimLight);

    // Build 3D Weapon Models with moving mechanical assemblies
    const pistol3D = buildPistol3D();
    const shotgun3D = buildShotgun3D();
    const plasma3D = buildPlasma3D();

    const weaponInstances: Record<string, Weapon3DInstance> = {
      pistol: pistol3D,
      shotgun: shotgun3D,
      plasma: plasma3D,
    };

    // Container holding the active first-person 3D weapon (angled gently inward toward center crosshair)
    const weaponContainer = new THREE.Group();
    const BASE_WEAPON_POS = new THREE.Vector3(0.20, -0.19, -0.42);
    const BASE_WEAPON_ROT = new THREE.Vector3(0.04, 0.045, 0.0);
    weaponContainer.position.copy(BASE_WEAPON_POS);
    weaponContainer.rotation.set(BASE_WEAPON_ROT.x, BASE_WEAPON_ROT.y, BASE_WEAPON_ROT.z);

    Object.values(weaponInstances).forEach((inst) => {
      weaponContainer.add(inst.rootGroup);
    });
    weaponScene.add(weaponContainer);

    // Dynamic crosshair-converging laser sight beam + impact dot in weapon view space
    const laserBeamGeo = new THREE.CylinderGeometry(0.001, 0.0018, 1, 6);
    const laserBeamMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const laserBeamMesh = new THREE.Mesh(laserBeamGeo, laserBeamMat);
    laserBeamMesh.visible = false;
    weaponScene.add(laserBeamMesh);

    const laserDotGeo = new THREE.SphereGeometry(0.012, 10, 10);
    const laserDotMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const laserDotMesh = new THREE.Mesh(laserDotGeo, laserDotMat);
    laserDotMesh.visible = false;
    weaponScene.add(laserDotMesh);

    // Pre-allocated scratch vectors for zero-GC per-frame laser convergence math
    const laserStartPos = new THREE.Vector3();
    const laserEndPos = new THREE.Vector3();
    const laserDirVec = new THREE.Vector3();
    const laserUpAxis = new THREE.Vector3(0, 1, 0);
    const laserMidPos = new THREE.Vector3();

    // 9. ANIMATION LOOP & 3D WEAPON DYNAMICS
    let isRequestingFrame = true;
    let animationFrameId: number;
    let damageShake = 0;

    let lastWeaponIndex = -1;
    let drawProgress = 1.0;
    let wasFiringLastFrame = false;
    let recoilKickZ = 0;
    let recoilPitch = 0;
    let recoilRoll = 0;
    let slideKickZ = 0;
    let shotgunPumpZ = 0;
    let pumpRackTimer = 0;
    let prongFlare = 0;
    let muzzleFlashTimer = 0;
    let reloadProgress = 0;
    let lastFrameTime = performance.now();

    const renderTick = () => {
      if (!isRequestingFrame) return;

      const now = performance.now();
      const dt = Math.min((now - lastFrameTime) / 1000, 0.1);
      lastFrameTime = now;

      // Pull fresh concurrent state snapshot
      const currentSnapshot = stateRef.current;
      const {
        player: pState,
        enemies: eList,
        particles: pList,
        otherPlayers: opList,
        powerups: puList,
        capturedPoiIds: capIds,
        timeOfDay: tod,
        isReloading,
      } = currentSnapshot;
      const livePState = playerLiveRef.current?.current || currentSnapshot.player;

      // Update outdoor sky, sun lighting, fog, beacon rings, and ambient motes
      if (openWorldCtrl) {
        openWorldCtrl.update(now * 0.001, dt, tod || "dusk", capIds || []);
      }

      // Adjust viewport aspect ratio dynamically if container resized
      const currWidth = canvas.clientWidth;
      const currHeight = canvas.clientHeight;
      if (canvas.width !== currWidth || canvas.height !== currHeight) {
        renderer.setSize(currWidth, currHeight, false);
        camera.aspect = currWidth / currHeight;
        camera.updateProjectionMatrix();
        weaponCamera.aspect = currWidth / currHeight;
        weaponCamera.updateProjectionMatrix();
      }

      // Decaying camera shake intensity following damage trigger
      if (pState.isTakingDamage) {
        damageShake = 1.0;
      } else if (damageShake > 0.01) {
        damageShake *= 0.88; // decay
      } else {
        damageShake = 0;
      }

      let shakeX = 0;
      let shakeY = 0;
      let shakeZ = 0;
      if (damageShake > 0) {
        const intensity = damageShake * 0.16;
        shakeX = (Math.random() - 0.5) * intensity;
        shakeY = (Math.random() - 0.5) * intensity * 0.7;
        shakeZ = (Math.random() - 0.5) * intensity;
      }

      const eyeOffset = isOpenWorld ? 0.62 : 0.5;
      const camBaseY = groundAt(livePState.x, livePState.y) + eyeOffset;
      const camY = camBaseY + shakeY;

      // Sync player standard camera position combined with terrain height & shake
      camera.position.set(livePState.x + shakeX, camY, livePState.y + shakeZ);

      // Safe camera tilt/roll on Z-axis using the camera up-vector before computing lookAt
      if (damageShake > 0) {
        camera.up.set((Math.random() - 0.5) * damageShake * 0.12, 1, 0);
      } else {
        camera.up.set(0, 1, 0);
      }

      // Apply full 3D yaw + vertical pitch aiming to camera lookAt
      const aimPitch = livePState.pitch ?? 0;
      const cosPitch = Math.cos(aimPitch);
      const sinPitch = Math.sin(aimPitch);
      camera.lookAt(
        livePState.x + livePState.dirX * cosPitch,
        camBaseY + sinPitch + shakeY * 0.5,
        livePState.y + livePState.dirY * cosPitch
      );

      // Update crosshair target-lock state & hit depth only on transitions (zero extra renders)
      const activeWeapon = livePState.weapons[livePState.currentWeaponIndex];
      const aimHit =
        activeWeapon && gameStateRef.current === "PLAYING"
          ? findTargetUnderCrosshair(livePState, eList, activeWeapon, currentSnapshot.level)
          : null;
      const lockedOn = aimHit !== null;
      if (lockedOn !== targetLockedRef.current) {
        targetLockedRef.current = lockedOn;
        setIsTargetLocked(lockedOn);
      }

      // Flashlight follows camera perfectly (including shake!)
      playerLight.position.set(livePState.x + shakeX, camY, livePState.y + shakeZ);

      // Dynamic flashlight colors reacting to danger levels & weapon fire muzzle illumination!
      if (pState.isFiring) {
        const curW = pState.weapons[pState.currentWeaponIndex]?.id || "pistol";
        if (curW === "shotgun") {
          playerLight.color.setHex(0xff9911);
          playerLight.intensity = 5.8;
          playerLight.distance = 15;
        } else if (curW === "plasma") {
          playerLight.color.setHex(0xd946ef);
          playerLight.intensity = 4.8;
          playerLight.distance = 13;
        } else {
          playerLight.color.setHex(0x22d3ee);
          playerLight.intensity = 4.0;
          playerLight.distance = 11;
        }
      } else if (pState.health < 30) {
        const pulseCycle = Math.sin(Date.now() * 0.01) * 0.5 + 0.5;
        playerLight.color.setRGB(1.0, 0.1 * pulseCycle, 0.1 * pulseCycle);
        playerLight.intensity = (isOpenWorld ? 0.8 : 1.5) + pulseCycle * 1.2;
        playerLight.distance = 8.5;
      } else {
        playerLight.color.setHex(0x06b6d4);
        playerLight.intensity = isOpenWorld ? (tod === "night" ? 1.4 : 0.35) : 1.8;
        playerLight.distance = isOpenWorld ? 10 : 8.5;
      }

      // --- 3D FIRST-PERSON WEAPON VIEWMODEL LOGIC ---
      const curWeapon = pState.weapons[pState.currentWeaponIndex];
      const curWeaponId = curWeapon?.id || "pistol";
      const activeInstance = weaponInstances[curWeaponId] || weaponInstances.pistol;

      // Visibility: Show only currently equipped 3D weapon
      Object.entries(weaponInstances).forEach(([k, inst]) => {
        inst.rootGroup.visible = k === curWeaponId;
      });

      // Update pistol digital ammo display on its 3D slide HUD
      if (curWeaponId === "pistol" && pistol3D.updateAmmoDisplay) {
        pistol3D.updateAmmoDisplay(curWeapon?.ammo ?? 0);
      }

      // Continuous plasma core spin & scaling pulse
      if (plasma3D.plasmaCoreMesh) {
        plasma3D.plasmaCoreMesh.rotation.x += dt * 3.5;
        plasma3D.plasmaCoreMesh.rotation.y += dt * 4.2;
        const pulse = 1.0 + Math.sin(now * 0.008) * 0.12;
        plasma3D.plasmaCoreMesh.scale.set(pulse, pulse, pulse);
      }

      // 3D Walk Bobbing & Turn Inertia Sway calculation
      const m = motionRef.current;
      const dx = pState.x - m.lastX;
      const dy = pState.y - m.lastY;
      const stepDist = Math.hypot(dx, dy);
      m.lastX = pState.x;
      m.lastY = pState.y;

      if (stepDist > 0.0005) {
        m.walkDist += stepDist * 18;
        const targetBobX = Math.sin(m.walkDist) * 0.012;
        const targetBobY = Math.abs(Math.cos(m.walkDist)) * 0.015;
        m.currBobX += (targetBobX - m.currBobX) * 0.22;
        m.currBobY += (targetBobY - m.currBobY) * 0.22;
      } else {
        // Natural subtle idle breathing sway
        const breath = Math.sin(now * 0.0025);
        const targetBobX = Math.cos(now * 0.0012) * 0.003;
        const targetBobY = breath * 0.004;
        m.currBobX += (targetBobX - m.currBobX) * 0.1;
        m.currBobY += (targetBobY - m.currBobY) * 0.1;
      }

      let dAngle = livePState.angle - m.lastAngle;
      while (dAngle > Math.PI) dAngle -= Math.PI * 2;
      while (dAngle < -Math.PI) dAngle += Math.PI * 2;
      m.lastAngle = livePState.angle;

      const targetSwayX = Math.max(-0.035, Math.min(0.035, -dAngle * 0.35));
      const targetSwayRot = Math.max(-0.14, Math.min(0.14, -dAngle * 0.45));
      m.currSwayX += (targetSwayX - m.currSwayX) * 0.2;
      m.currSwayRot += (targetSwayRot - m.currSwayRot) * 0.2;

      // Weapon Draw Raise Animation when switching weapons
      if (lastWeaponIndex !== pState.currentWeaponIndex) {
        lastWeaponIndex = pState.currentWeaponIndex;
        drawProgress = 0;
      }
      drawProgress = Math.min(1.0, drawProgress + dt * 4.5);
      const drawYOffset = (1.0 - drawProgress) * -0.28;

      // Weapon Recoil Physics and Mechanical Moving Parts
      if (pState.isFiring) {
        if (!wasFiringLastFrame) {
          if (curWeaponId === "shotgun") {
            recoilKickZ = 0.075;
            recoilPitch = 0.22;
            recoilRoll = 0.04;
            pumpRackTimer = 0.24;
          } else if (curWeaponId === "plasma") {
            recoilKickZ = 0.022;
            recoilPitch = 0.055;
            recoilRoll = -0.02;
            prongFlare = 0.35;
          } else {
            recoilKickZ = 0.038;
            recoilPitch = 0.13;
            recoilRoll = 0.02;
            slideKickZ = 0.045;
          }
          muzzleFlashTimer = 0.07;
        }
        wasFiringLastFrame = true;
      } else {
        wasFiringLastFrame = false;
      }

      // Muzzle flash visibility & light decay
      if (muzzleFlashTimer > 0) {
        muzzleFlashTimer -= dt;
        activeInstance.muzzleFlashMesh.visible = true;
        activeInstance.muzzleLight.intensity = 4.0;
      } else {
        activeInstance.muzzleFlashMesh.visible = false;
        activeInstance.muzzleLight.intensity = 0;
      }

      // Damping recoil back to resting position
      recoilKickZ = THREE.MathUtils.damp(recoilKickZ, 0, 14, dt);
      recoilPitch = THREE.MathUtils.damp(recoilPitch, 0, 16, dt);
      recoilRoll = THREE.MathUtils.damp(recoilRoll, 0, 16, dt);

      // Pistol slide blowback recovery
      if (pistol3D.slideMesh) {
        slideKickZ = THREE.MathUtils.damp(slideKickZ, 0, 22, dt);
        pistol3D.slideMesh.position.z = slideKickZ;
      }

      // Shotgun pump action rack forward/backward
      if (shotgun3D.pumpMesh) {
        if (pumpRackTimer > 0) {
          pumpRackTimer -= dt;
          if (pumpRackTimer < 0.14) {
            shotgunPumpZ = THREE.MathUtils.damp(shotgunPumpZ, 0.09, 20, dt);
          }
        } else {
          shotgunPumpZ = THREE.MathUtils.damp(shotgunPumpZ, 0, 14, dt);
        }
        shotgun3D.pumpMesh.position.z = -0.3 + shotgunPumpZ;
      }

      // Plasma magnetic emitter prongs flare & clamp
      if (plasma3D.topProng && plasma3D.bottomProng) {
        prongFlare = THREE.MathUtils.damp(prongFlare, 0, 16, dt);
        plasma3D.topProng.rotation.x = -Math.PI / 2 - prongFlare;
        plasma3D.bottomProng.rotation.x = Math.PI / 2 + prongFlare;
      }

      // 3D Reload Stance Animation
      let reloadOffsetY = 0;
      let reloadPitch = 0;
      let reloadRoll = 0;
      if (isReloading) {
        reloadProgress = Math.min(1, reloadProgress + dt / 1.5);
        const cycle = Math.sin(reloadProgress * Math.PI);
        reloadOffsetY = -cycle * 0.14;
        reloadPitch = cycle * 0.34;
        reloadRoll = cycle * 0.32;
      } else {
        reloadProgress = 0;
      }

      // Apply combined transform to 3D Weapon Container
      weaponContainer.position.set(
        BASE_WEAPON_POS.x + (m.currBobX + m.currSwayX),
        BASE_WEAPON_POS.y + m.currBobY + drawYOffset + reloadOffsetY,
        BASE_WEAPON_POS.z + recoilKickZ
      );

      weaponContainer.rotation.set(
        BASE_WEAPON_ROT.x + recoilPitch + reloadPitch + aimPitch * 0.18,
        BASE_WEAPON_ROT.y + m.currSwayRot,
        BASE_WEAPON_ROT.z + (m.currBobX * 0.15) + recoilRoll + reloadRoll
      );

      // Dynamic laser pointer: originates at pistol lens and converges dead-center onto the crosshair
      const showLaser = curWeaponId === "pistol" && !isReloading && !!pistol3D.laserLensMesh;
      if (showLaser && pistol3D.laserLensMesh) {
        weaponContainer.updateMatrixWorld(true);
        pistol3D.laserLensMesh.getWorldPosition(laserStartPos);

        // Compute convergence distance along exact camera center ray (always projects to center crosshair)
        let convergeDist = 6.5;
        if (aimHit) {
          convergeDist = Math.min(8.5, Math.max(0.9, aimHit.depth));
        } else if (!isOpenWorld && level.wallGrid.length > 0) {
          const grid = level.wallGrid;
          const step = 0.15;
          for (let d = 0.5; d <= 8.5; d += step) {
            const gx = Math.floor(livePState.x + livePState.dirX * d);
            const gy = Math.floor(livePState.y + livePState.dirY * d);
            if (gy < 0 || gy >= grid.length || gx < 0 || gx >= grid[0].length || grid[gy][gx] > 0) {
              convergeDist = Math.max(0.85, d);
              break;
            }
          }
        }

        // Exact center ray in weaponCamera space: always lands on (50%, 50%) crosshair center
        laserEndPos.set(0, 0, -convergeDist);
        laserDirVec.subVectors(laserEndPos, laserStartPos);
        const beamLength = laserDirVec.length();

        if (beamLength > 0.05) {
          laserDirVec.multiplyScalar(1 / beamLength);
          laserMidPos.addVectors(laserStartPos, laserEndPos).multiplyScalar(0.5);
          laserBeamMesh.position.copy(laserMidPos);
          laserBeamMesh.scale.set(1, beamLength, 1);
          laserBeamMesh.quaternion.setFromUnitVectors(laserUpAxis, laserDirVec);
          laserBeamMesh.visible = true;

          laserDotMesh.position.copy(laserEndPos);
          // Subtle constant screen-space feel for the laser dot regardless of target distance
          const dotScale = Math.max(0.55, Math.min(2.1, convergeDist * 0.28));
          laserDotMesh.scale.setScalar(dotScale);
          laserDotMesh.visible = true;
        } else {
          laserBeamMesh.visible = false;
          laserDotMesh.visible = false;
        }

        const laserHex = lockedOn ? 0xf43f5e : 0x22d3ee;
        laserBeamMat.color.setHex(laserHex);
        laserBeamMat.opacity = lockedOn ? 0.72 : 0.42;
        laserDotMat.color.setHex(laserHex);
        pistol3D.laserLensMat?.color.setHex(laserHex);
      } else {
        laserBeamMesh.visible = false;
        laserDotMesh.visible = false;
        pistol3D.laserLensMat?.color.setHex(0x22d3ee);
      }

      // Sync enemies meshes to reflect current health, positions, and hit overlays
      const activeEnemiesIds = new Set<string>();

      eList.forEach((enemy) => {
        if (enemy.health <= 0) {
          // If dead, cleanup mesh safely
          const currentMesh = enemyMeshMap.get(enemy.id);
          if (currentMesh) {
            enemiesGroup.remove(currentMesh);
            enemyMeshMap.delete(enemy.id);
          }
          return;
        }

        activeEnemiesIds.add(enemy.id);
        let mesh = enemyMeshMap.get(enemy.id);

        if (!mesh) {
          // Compile appropriate geometry style
          if (enemy.type === "DRONE") {
            mesh = constructDroneMesh();
          } else if (enemy.type === "SOLDIER") {
            mesh = constructSoldierMesh();
          } else {
            mesh = constructCyberDemonMesh();
          }
          enemiesGroup.add(mesh);
          enemyMeshMap.set(enemy.id, mesh);
        }

        // Float hovering drones, rest anchor direct to ground terrain elevation
        const gY = groundAt(enemy.x, enemy.y);
        const bottomOffset = enemy.type === "DRONE" ? 0.45 + Math.sin(Date.now() * 0.006 + enemy.x) * 0.08 : 0.28;
        mesh.position.set(enemy.x, gY + bottomOffset, enemy.y);

        // Make model face the player with accurate horizontal billboard lock
        mesh.lookAt(pState.x, mesh.position.y, pState.y);

        // Rotate propellers on drones
        if (enemy.type === "DRONE") {
          const lProp = mesh.getObjectByName("prop_left") as THREE.Mesh;
          const rProp = mesh.getObjectByName("prop_right") as THREE.Mesh;
          if (lProp) lProp.rotation.y += 0.25;
          if (rProp) rProp.rotation.y += 0.25;

          // Eye flashes red in chase/firing mode
          const eye = mesh.getObjectByName("eye") as THREE.Mesh;
          if (eye && eye.material instanceof THREE.MeshBasicMaterial) {
            eye.material.color.setHex(enemy.state === "ATTACKING" ? 0xef4444 : 0x22d3ee);
          }
        }

        // Flashing material glow filter on taking hit damage
        mesh.traverse((part) => {
          if (part instanceof THREE.Mesh && part.material instanceof THREE.MeshStandardMaterial) {
            if (enemy.isHitFlash) {
              part.material.emissive.setHex(0xffffff);
              part.material.emissiveIntensity = 0.95;
            } else {
              // Restore typical emissive configurations
              if (enemy.type === "DRONE") {
                part.material.emissive.setHex(0x000000);
              } else if (enemy.type === "SOLDIER") {
                // Glow yellow helmet visor
                const visor = mesh?.getObjectByName("visor");
                if (part === visor) {
                  part.material.color.setHex(enemy.state === "ATTACKING" ? 0xef4444 : 0xfbbf24);
                } else {
                  part.material.emissive.setHex(0x000000);
                }
              } else if (enemy.type === "CYBER_DEMON") {
                part.material.emissive.setHex(0x450a0a);
                part.material.emissiveIntensity = 0.25;
              }
            }
          }
        });
      });

      // Purge orphaned/obsolete combat entities
      enemyMeshMap.forEach((mesh, k) => {
        if (!activeEnemiesIds.has(k)) {
          enemiesGroup.remove(mesh);
          enemyMeshMap.delete(k);
        }
      });

      // Sync other co-op players
      const activePlayersIds = new Set<string>();

      opList.forEach((op) => {
        activePlayersIds.add(op.id);
        let mesh = playerMeshMap.get(op.id);

        if (!mesh) {
          mesh = constructRemotePlayerMesh(op.color);
          playersGroup.add(mesh);
          playerMeshMap.set(op.id, mesh);
        }

        mesh.position.set(op.x, groundAt(op.x, op.y) + 0.32, op.y);
        
        // Face their exact heading orientation vector
        mesh.lookAt(op.x + Math.sin(op.angle), mesh.position.y, op.y + Math.cos(op.angle));

        // Visibility triggers representing gun muzzle flames
        const muzzleLight = mesh.getObjectByName("muzzle_spark") as THREE.Mesh;
        if (muzzleLight) {
          muzzleLight.visible = !!op.isFiring;
        }

        const visor = mesh.getObjectByName("visor") as THREE.Mesh;
        if (visor && visor.material instanceof THREE.MeshStandardMaterial) {
          visor.material.color.setHex(op.isFiring ? 0xef4444 : 0xffffff);
          visor.material.emissive.setHex(op.isFiring ? 0xef4444 : 0xffffff);
        }
      });

      // Wipe departed clients
      playerMeshMap.forEach((mesh, k) => {
        if (!activePlayersIds.has(k)) {
          playersGroup.remove(mesh);
          playerMeshMap.delete(k);
        }
      });

      // Sync active particles (bullet/plasma tracers)
      const activeParticleIds = new Set<string>();

      pList.forEach((p) => {
        activeParticleIds.add(p.id);
        let mesh = particleMeshMap.get(p.id);

        if (!mesh) {
          const mat = new THREE.MeshBasicMaterial({
            color: new THREE.Color(p.color || "#eab308"),
            transparent: true,
            opacity: p.alpha || 0.9,
          });
          mesh = new THREE.Mesh(bulletSparkGeo, mat);
          particlesGroup.add(mesh);
          particleMeshMap.set(p.id, mesh);
        }

        mesh.position.set(p.x, groundAt(p.x, p.y) + 0.4, p.y);
        // Decrease physical size representing bullet fading out
        const curScale = Math.max(0.1, p.alpha);
        mesh.scale.set(curScale, curScale, curScale);

        if (mesh.material instanceof THREE.MeshBasicMaterial) {
          mesh.material.opacity = p.alpha;
        }
      });

      // Clean finished sparks
      particleMeshMap.forEach((mesh, k) => {
        if (!activeParticleIds.has(k)) {
          particlesGroup.remove(mesh);
          particleMeshMap.delete(k);
        }
      });

      // Sync 3D spinning powerups (health, ammo, shield)
      const activePowerupIds = new Set<string>();
      (puList || []).forEach((pu) => {
        activePowerupIds.add(pu.id);
        let group = powerupMeshMap.get(pu.id);
        if (!group) {
          group = new THREE.Group();
          const chosenMat =
            pu.type === "HEALTH" ? pwrHealthMat : pu.type === "AMMO" ? pwrAmmoMat : pwrShieldMat;
          const core = new THREE.Mesh(pu.type === "AMMO" ? pwrBoxGeo : pwrCoreGeo, chosenMat);
          core.name = "core";
          group.add(core);
          const ring = new THREE.Mesh(pwrRingGeo, chosenMat);
          ring.rotation.x = Math.PI / 2;
          ring.position.y = -0.22;
          group.add(ring);
          powerupsGroup.add(group);
          powerupMeshMap.set(pu.id, group);
        }
        const bob = Math.sin(now * 0.0035 + pu.x * 0.7) * 0.08;
        group.position.set(pu.x, groundAt(pu.x, pu.y) + 0.34 + bob, pu.y);
        const core = group.getObjectByName("core");
        if (core) {
          core.rotation.y += dt * 1.8;
        }
      });

      powerupMeshMap.forEach((mesh, k) => {
        if (!activePowerupIds.has(k)) {
          powerupsGroup.remove(mesh);
          powerupMeshMap.delete(k);
        }
      });

      // Dual-pass rendering: World scene first, then clear depth buffer, then 3D weapon viewmodel
      renderer.autoClear = false;
      renderer.clear();
      renderer.render(scene, camera);
      renderer.clearDepth();
      renderer.render(weaponScene, weaponCamera);

      animationFrameId = requestAnimationFrame(renderTick);
    };

    renderTick();

    // Clean up Three.js structures cleanly on unmount or level swaps
    return () => {
      isRequestingFrame = false;
      cancelAnimationFrame(animationFrameId);

      openWorldCtrl?.dispose();

      // Dismantle geometry buffers and maps safely to prevent memory leaks
      pistol3D.dispose();
      shotgun3D.dispose();
      plasma3D.dispose();
      laserBeamGeo.dispose();
      laserBeamMat.dispose();
      laserDotGeo.dispose();
      laserDotMat.dispose();
      weaponScene.clear();

      scene.clear();
      wallsGroup.clear();
      enemiesGroup.clear();
      playersGroup.clear();
      particlesGroup.clear();
      powerupsGroup.clear();

      wallGeo?.dispose();
      matStandard?.dispose();
      matReactor?.dispose();
      matToxic?.dispose();
      matExit?.dispose();

      floorGeo?.dispose();
      floorMat?.dispose();
      ceilingGeo?.dispose();
      ceilingMat?.dispose();

      pwrRingGeo.dispose();
      pwrCoreGeo.dispose();
      pwrBoxGeo.dispose();
      pwrHealthMat.dispose();
      pwrAmmoMat.dispose();
      pwrShieldMat.dispose();

      droneCoreGeo.dispose();
      droneEyeGeo.dispose();
      dronePropGeo.dispose();

      soldierTorsoGeo.dispose();
      soldierHeadGeo.dispose();
      soldierVisorGeo.dispose();
      soldierGunGeo.dispose();

      demonTorsoGeo.dispose();
      demonHeadGeo.dispose();
      demonHornGeo.dispose();
      demonShoulderGeo.dispose();

      bulletSparkGeo.dispose();

      enemyMeshMap.clear();
      playerMeshMap.clear();
      particleMeshMap.clear();
      powerupMeshMap.clear();

      renderer.dispose();
    };
  }, [level]); // Fully rebuild blocks map when shifting arena rooms

  // Compute Open World compass strip data & zone label
  const isOpenWorldLevel = !!level.isOpenWorld;
  const openWorldZone = isOpenWorldLevel ? getOpenWorldZoneName(player.x, player.y) : null;
  const capturablePois = OPEN_WORLD_POIS.filter((p) => p.capturable);
  const capturedCount = capturablePois.filter((p) => capturedPoiIds.includes(p.id)).length;

  const normalizeAngleDiff = (diff: number) => {
    let d = diff;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  };

  const compassHalfFov = 1.25;
  const cardinals = isOpenWorldLevel
    ? [
        { label: "N", angle: -Math.PI / 2 },
        { label: "E", angle: 0 },
        { label: "S", angle: Math.PI / 2 },
        { label: "W", angle: Math.PI },
      ]
        .map((c) => ({ ...c, diff: normalizeAngleDiff(c.angle - player.angle) }))
        .filter((c) => Math.abs(c.diff) <= compassHalfFov)
    : [];

  const compassPois = isOpenWorldLevel
    ? OPEN_WORLD_POIS.map((poi) => {
        const dx = poi.x - player.x;
        const dy = poi.y - player.y;
        const dist = Math.round(Math.hypot(dx, dy));
        const bearing = Math.atan2(dy, dx);
        const diff = normalizeAngleDiff(bearing - player.angle);
        const isCaptured = capturedPoiIds.includes(poi.id);
        return { ...poi, dist, diff, isCaptured };
      }).filter((p) => Math.abs(p.diff) <= compassHalfFov && p.dist > 3)
    : [];

  const TimeIcon =
    timeOfDay === "dawn" ? Sunrise : timeOfDay === "day" ? Sun : timeOfDay === "dusk" ? Sunset : Moon;

  return (
    <div
      id="raycaster-viewport-container"
      ref={containerRef}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative w-full max-w-full rounded-lg overflow-hidden bg-black border-4 shadow-2xl transition-all duration-300 ${
        isFullscreen ? "h-screen w-screen !max-w-none !aspect-auto" : "aspect-[4/3]"
      } ${player.isTakingDamage ? "animate-vibration border-red-600/85 shadow-[0_0_30px_rgba(220,38,38,0.45)]" : "border-slate-950"}`}
    >
      {/* 3D Canvas WebGL Three.js Element */}
      <canvas
        id="raycaster-3d-canvas"
        ref={canvasRef}
        onContextMenu={(e) => e.preventDefault()}
        onMouseEnter={(e) => {
          hoverAimRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
        }}
        onMouseLeave={() => {
          hoverAimRef.current.active = false;
          if (document.pointerLockElement !== canvasRef.current) {
            stopAutoFire();
          }
        }}
        onMouseDown={(e) => {
          if (gameState !== "PLAYING") return;
          const alreadyLocked = document.pointerLockElement === canvasRef.current;
          if (alreadyLocked) return;
          if (e.button === 2) {
            e.preventDefault();
            stopAutoFire();
            onReloadRef.current?.();
            return;
          }
          if (e.button !== 0) return;
          startAutoFire();
          // Request Pointer Lock for true 360° FPS mouse aiming when supported
          if (onMouseLook && typeof canvasRef.current?.requestPointerLock === "function") {
            try {
              const maybePromise = canvasRef.current.requestPointerLock() as unknown as Promise<void> | undefined;
              if (maybePromise && typeof maybePromise.catch === "function") {
                maybePromise.catch(() => {});
              }
            } catch {
              // Sandbox iframe fallback: free-mouse hover aim stays active
            }
          }
        }}
        className="w-full h-full object-fill block cursor-crosshair"
      />

      {/* Modern HUD Tactical Health/Shield Stat Bars overlayed on Top-Left of Viewport */}
      <div 
        id="viewport-hud-vitals"
        className="absolute top-3 left-3 z-30 select-none bg-slate-950/85 border border-slate-800 p-2.5 rounded-md min-w-[155px] sm:min-w-[185px] space-y-2 font-mono shadow-lg transition-transform duration-150"
      >
        {/* Health / Vitals bar */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 w-10 sm:w-14 shrink-0 text-rose-500 font-bold text-[8px] sm:text-[10px]/none tracking-wider uppercase">
            <Heart className="w-3.5 h-3.5 fill-rose-600 animate-pulse" />
            <span className="hidden sm:inline">VITALS</span>
          </div>
          <div className="flex-1 bg-slate-900 border border-slate-800/80 rounded-full h-2.5 overflow-hidden shadow-inner flex items-center p-0.5">
            <div
              className="bg-rose-500 h-full rounded-full transition-all duration-300"
              style={{ width: `${player.health}%` }}
            />
          </div>
          <span className={`${player.health < 30 ? "text-red-500 animate-pulse font-extrabold" : "text-white"} text-[10px] sm:text-xs font-bold leading-none w-7 text-right`}>
            {player.health}%
          </span>
        </div>

        {/* Shield / Defender bar */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 w-10 sm:w-14 shrink-0 text-blue-400 font-bold text-[8px] sm:text-[10px]/none tracking-wider uppercase">
            <Shield className="w-3.5 h-3.5 fill-blue-600" />
            <span className="hidden sm:inline">DEFENDER</span>
          </div>
          <div className="flex-1 bg-slate-900 border border-slate-800/80 rounded-full h-2.5 overflow-hidden shadow-inner flex items-center p-0.5">
            <div
              className="bg-cyan-400 h-full rounded-full transition-all duration-300"
              style={{ width: `${player.shield}%` }}
            />
          </div>
          <span className="text-white text-[10px] sm:text-xs font-bold leading-none w-7 text-right">
            {player.shield}%
          </span>
        </div>
      </div>

      {/* Open World Top-Center Compass Strip & Zone Name */}
      {isOpenWorldLevel && openWorldZone && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 select-none pointer-events-none hidden sm:flex flex-col items-center gap-1 w-[240px] md:w-[290px] font-mono">
          <div className="relative w-full h-6 bg-slate-950/85 border border-cyan-500/35 rounded overflow-hidden shadow-md">
            {/* Center lubber line */}
            <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[1px] bg-cyan-400/70" />
            {cardinals.map((c) => {
              const leftPct = 50 + (c.diff / compassHalfFov) * 46;
              return (
                <span
                  key={c.label}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-[9px] font-bold text-slate-400"
                  style={{ left: `${leftPct}%` }}
                >
                  {c.label}
                </span>
              );
            })}
            {compassPois.map((poi) => {
              const leftPct = 50 + (poi.diff / compassHalfFov) * 46;
              const markerColor = !poi.capturable
                ? "text-sky-400"
                : poi.isCaptured
                ? "text-emerald-400"
                : "text-amber-400";
              return (
                <div
                  key={poi.id}
                  className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center leading-none ${markerColor}`}
                  style={{ left: `${leftPct}%` }}
                >
                  <span className="text-[8px] font-black">◆</span>
                  <span className="text-[6.5px] text-slate-200">{poi.dist}m</span>
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 text-[9px] uppercase tracking-wider font-bold text-slate-100 bg-slate-950/85 border border-slate-800 px-2 py-0.5 rounded">
            <Compass className="w-2.5 h-2.5 text-cyan-400" />
            <span>{openWorldZone.name}</span>
          </div>
        </div>
      )}

      {/* Tactical Radar Minimap Overlay embedded directly inside the 3D Viewport */}
      <div
        className="absolute top-3 right-3 z-30 select-none scale-75 sm:scale-90 md:scale-100 origin-top-right max-w-[145px] md:max-w-[165px]"
      >
        <RadarMap
          player={player}
          enemies={enemies}
          level={level}
          otherPlayers={otherPlayers}
          powerups={powerups}
          capturedPoiIds={capturedPoiIds}
        />
      </div>

      {/* CRT Scanline Retro Filter Overlay */}
      {scanlines && (
        <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(rgba(18,16,16,0)_50%,_rgba(0,0,0,0.25)_50%),_linear-gradient(90deg,_rgba(255,0,0,0.06),_rgba(0,255,0,0.02),_rgba(0,0,255,0.06))] bg-[size:100%_4px,_6px_100%] z-20" />
      )}

      {/* Tactical Dynamic Reticle Overlay (reacts to recoil & highlights on target lock) */}
      <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-20 select-none">
        {reticle === "cross" && (
          <div className={`relative transition-all duration-75 ${player.isFiring ? "scale-140 rotate-45" : isTargetLocked ? "scale-110" : "scale-100"}`}>
            <div className={`w-1.5 h-1.5 rounded-full ${isTargetLocked ? "bg-rose-500 shadow-[0_0_10px_#f43f5e]" : "bg-cyan-400 shadow-[0_0_8px_#22d3ee]"}`} />
            <div className={`absolute top-[-14px] left-[2px] w-[2px] h-2.5 transition-all ${player.isFiring ? "top-[-20px] bg-amber-400" : isTargetLocked ? "bg-rose-500" : "bg-cyan-400/80"}`} />
            <div className={`absolute bottom-[-14px] left-[2px] w-[2px] h-2.5 transition-all ${player.isFiring ? "bottom-[-20px] bg-amber-400" : isTargetLocked ? "bg-rose-500" : "bg-cyan-400/80"}`} />
            <div className={`absolute left-[-14px] top-[2px] h-[2px] w-2.5 transition-all ${player.isFiring ? "left-[-20px] bg-amber-400" : isTargetLocked ? "bg-rose-500" : "bg-cyan-400/80"}`} />
            <div className={`absolute right-[-14px] top-[2px] h-[2px] w-2.5 transition-all ${player.isFiring ? "right-[-20px] bg-amber-400" : isTargetLocked ? "bg-rose-500" : "bg-cyan-400/80"}`} />
          </div>
        )}
        {reticle === "dot" && (
          <div className={`w-2 h-2 rounded-full transition-all duration-75 shadow-lg ${
            player.isFiring
              ? "bg-amber-400 scale-175 shadow-[0_0_12px_#fbbf24]"
              : isTargetLocked
              ? "bg-rose-500 scale-125 shadow-[0_0_12px_#f43f5e]"
              : "bg-cyan-400 scale-100 shadow-[0_0_8px_#22d3ee]"
          }`} />
        )}
        {reticle === "circle" && (
          <div className={`relative flex items-center justify-center transition-all duration-75 ${
            player.isFiring ? "scale-140" : isTargetLocked ? "scale-110" : "scale-100"
          }`}>
            <div className={`w-8 h-8 rounded-full border-2 border-dashed transition-colors ${
              player.isFiring ? "border-amber-400 animate-spin" : isTargetLocked ? "border-rose-500" : "border-cyan-400/70"
            }`} />
            <div className={`w-1.5 h-1.5 rounded-full absolute ${isTargetLocked ? "bg-rose-500 shadow-[0_0_8px_#f43f5e]" : "bg-cyan-400 shadow-[0_0_6px_#22d3ee]"}`} />
          </div>
        )}
        {(reticle === "scope" || !reticle) && (
          <div className={`relative flex items-center justify-center transition-all duration-75 ${
            player.isFiring ? "scale-135" : isTargetLocked ? "scale-105" : "scale-100"
          }`}>
            <div className={`w-10 h-10 border relative flex items-center justify-center transition-colors ${
              player.isFiring
                ? "border-amber-400/80 shadow-[0_0_12px_rgba(251,191,36,0.6)]"
                : isTargetLocked
                ? "border-rose-500/90 shadow-[0_0_12px_rgba(244,63,94,0.55)]"
                : "border-cyan-400/40"
            }`}>
              <div className={`w-1.5 h-1.5 rounded-full ${isTargetLocked ? "bg-rose-400 shadow-[0_0_8px_#f43f5e]" : "bg-cyan-300 shadow-[0_0_6px_#22d3ee]"}`} />
              <div className={`absolute -top-2 left-1/2 -translate-x-1/2 w-4 h-0.5 transition-colors ${player.isFiring ? "bg-amber-400" : isTargetLocked ? "bg-rose-500" : "bg-cyan-400"}`} />
              <div className={`absolute -bottom-2 left-1/2 -translate-x-1/2 w-4 h-0.5 transition-colors ${player.isFiring ? "bg-amber-400" : isTargetLocked ? "bg-rose-500" : "bg-cyan-400"}`} />
              <div className={`absolute -left-2 top-1/2 -translate-y-1/2 h-4 w-0.5 transition-colors ${player.isFiring ? "bg-amber-400" : isTargetLocked ? "bg-rose-500" : "bg-cyan-400"}`} />
              <div className={`absolute -right-2 top-1/2 -translate-y-1/2 h-4 w-0.5 transition-colors ${player.isFiring ? "bg-amber-400" : isTargetLocked ? "bg-rose-500" : "bg-cyan-400"}`} />
            </div>
          </div>
        )}
        {isReloading && (
          <div className="absolute top-[calc(50%+34px)] left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded bg-slate-950/85 border border-cyan-500/60 text-[10px] font-mono font-bold tracking-widest text-cyan-300 uppercase animate-pulse">
            Reloading...
          </div>
        )}
      </div>

      {/* Dynamic Screen-Space Ejected Shell Casings & Vapor Clouds */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden z-15">
        {casings.map((c) => {
          if (c.type === "shotgun") {
            return (
              <div
                key={c.id}
                className="absolute bottom-[90px] right-[24%] animate-shell-shotgun"
              >
                {/* 12-Gauge Red Ribbed Buckshot Shell with Brass Rim */}
                <svg width="22" height="38" viewBox="0 0 22 38" fill="none" className="drop-shadow-[0_4px_8px_rgba(0,0,0,0.9)]">
                  <rect x="3" y="10" width="16" height="26" rx="2" fill="#dc2626" stroke="#991b1b" strokeWidth="1" />
                  <line x1="7" y1="12" x2="7" y2="34" stroke="#ef4444" strokeWidth="1" />
                  <line x1="11" y1="12" x2="11" y2="34" stroke="#ef4444" strokeWidth="1" />
                  <line x1="15" y1="12" x2="15" y2="34" stroke="#ef4444" strokeWidth="1" />
                  {/* Brass head */}
                  <rect x="2" y="2" width="18" height="9" rx="1.5" fill="#f59e0b" stroke="#b45309" strokeWidth="1" />
                  <rect x="1" y="0" width="20" height="3" rx="1" fill="#fbbf24" />
                  <circle cx="11" cy="6" r="2.5" fill="#78350f" />
                </svg>
              </div>
            );
          }
          if (c.type === "pistol") {
            return (
              <div
                key={c.id}
                className="absolute bottom-[95px] right-[20%] animate-shell-pistol"
              >
                {/* Cyber Gauss Battery Cartridge */}
                <svg width="15" height="25" viewBox="0 0 15 25" fill="none" className="drop-shadow-[0_3px_6px_rgba(0,0,0,0.85)]">
                  <rect x="2" y="3" width="11" height="20" rx="2" fill="#1e293b" stroke="#06b6d4" strokeWidth="1.2" />
                  <rect x="4.5" y="6" width="6" height="8" fill="#06b6d4" className="animate-pulse" />
                  <rect x="3" y="0" width="9" height="3" rx="1" fill="#e2e8f0" />
                  <line x1="7.5" y1="16" x2="7.5" y2="21" stroke="#38bdf8" strokeWidth="1.5" />
                </svg>
              </div>
            );
          }
          if (c.type === "plasma") {
            return (
              <div
                key={c.id}
                className="absolute bottom-[105px] right-[24%] animate-plasma-vapor"
              >
                <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-purple-600/70 via-fuchsia-500/40 to-transparent blur-sm flex items-center justify-center">
                  <div className="w-3.5 h-3.5 rounded-full bg-cyan-300 blur-xs animate-ping" />
                </div>
              </div>
            );
          }
          return null;
        })}
      </div>

      {/* 3D First-Person Weapon is rendered directly in Three.js WebGL canvas */}

      {/* Screen Hit Flash Flash Animation */}
      {player.isTakingDamage && (
        <div className="absolute inset-0 pointer-events-none border-[6px] border-red-600/60 z-30 animate-pulse" />
      )}

      {/* LEVEL_COMPLETE Overlay Screen Stage */}
      {gameState === "LEVEL_COMPLETE" && (
        <div className="absolute inset-0 z-40 bg-slate-950/85 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center select-none pointer-events-auto">
          <div className="p-4 rounded-full bg-cyan-950 border border-cyan-850 text-cyan-400 mb-4 animate-bounce">
            <Award className="w-9 h-9" />
          </div>
          <h2 className="text-sm font-bold text-white uppercase tracking-widest text-cyan-400 py-0.5 px-3 bg-cyan-950/80 border border-cyan-900 rounded mb-2">
            LEVEL COMPLETED SECURELY
          </h2>
          <p className="text-xs text-slate-400 max-w-xs mt-1 mb-6">
            Lift diagnostics normal. Core systems transferring to next sector. Prepare for enhanced security.
          </p>
          <button
            id="advance-simulation-btn"
            onClick={onAdvanceLevel}
            className="px-6 py-2.5 bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-bold uppercase text-xs rounded transition-all duration-150 cursor-pointer border border-cyan-850 pointer-events-auto"
          >
            INITIATE TRANSIT ELEVATE
          </button>
        </div>
      )}

      {/* GAMEOVER Overlay Screen Stage */}
      {gameState === "GAMEOVER" && (
        <div className="absolute inset-0 z-40 bg-red-950/20 backdrop-blur-sm bg-slate-950/90 flex flex-col items-center justify-center p-6 text-center select-none pointer-events-auto">
          <div className="p-4 rounded-full bg-red-950 border border-red-750 text-red-500 mb-4 font-bold scale-110">
            💀 DEMISE CORE TERMINATED
          </div>
          <p className="text-xs text-slate-400 max-w-xs mt-1 mb-6">
            Your tactical cyber-frame has been incinerated. Retry the diagnostic level.
          </p>
          <button
            id="reset-simulation-btn"
            onClick={onResetLevel}
            className="px-6 py-2 bg-red-800 hover:bg-red-700 text-white font-bold uppercase text-xs rounded transition-all duration-150 cursor-pointer border border-red-650 pointer-events-auto"
          >
            RESPAWN TACTICAL FRAME
          </button>
        </div>
      )}

      {/* VICTORY_ALL Overlay Screen Stage */}
      {gameState === "VICTORY_ALL" && (
        <div className="absolute inset-0 z-40 bg-emerald-950/15 backdrop-blur-sm bg-slate-950/90 flex flex-col items-center justify-center p-6 text-center select-none pointer-events-auto">
          <div className="p-4 rounded-full bg-emerald-950 border border-emerald-800 text-emerald-400 mb-4 scale-125 animate-pulse">
            🏆 CAMPAIGN VICTORIOUS
          </div>
          <h1 className="text-lg font-extrabold text-white uppercase tracking-wider">
            MAINFRAME SAVED SECURELY
          </h1>
          <p className="text-xs text-slate-400 max-w-sm mt-3 mb-6 leading-relaxed">
            Rogue droids purged entirely from Sector Delta. Your score was logged in archives. Bravo, Commander!
          </p>
          <div className="flex gap-3">
            <button
              id="restart-main-campaign-btn"
              onClick={onExitToIntro}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold uppercase text-xs rounded transition-all duration-150 cursor-pointer border border-emerald-850 pointer-events-auto"
            >
              DEBRIEF LOGS & EXIT
            </button>
          </div>
        </div>
      )}

      {/* Open World Bottom-Left Objectives & Time-of-Day Pill */}
      {isOpenWorldLevel && (
        <div className="absolute bottom-3 left-3 z-30 flex items-center gap-2 font-mono text-[9px] select-none">
          <div className="flex items-center gap-1.5 bg-slate-950/85 border border-slate-800 px-2 py-1 rounded text-slate-200">
            <Flag className={`w-3 h-3 ${capturedCount === capturablePois.length ? "text-emerald-400" : "text-amber-400"}`} />
            <span className="font-bold">
              {capturedCount}/{capturablePois.length} OUTPOSTS
            </span>
          </div>
          {isSprinting && (
            <div className="bg-cyan-950/90 border border-cyan-500/60 px-2 py-1 rounded text-cyan-300 font-bold tracking-wider">
              SPRINT
            </div>
          )}
          {onCycleTimeOfDay && (
            <button
              type="button"
              onClick={onCycleTimeOfDay}
              className="flex items-center gap-1 bg-slate-950/85 hover:bg-slate-900 border border-slate-800 hover:border-cyan-500/60 px-2 py-1 rounded text-slate-200 uppercase font-bold cursor-pointer pointer-events-auto transition-colors"
              title="Cycle time of day [T]"
            >
              <TimeIcon className="w-3 h-3 text-amber-400" />
              <span>{timeOfDay}</span>
              <span className="text-slate-500">[T]</span>
            </button>
          )}
          {isPointerLocked && (
            <div className="bg-slate-950/85 border border-cyan-500/40 px-2 py-1 rounded text-cyan-300 font-bold">
              ESC TO UNLOCK
            </div>
          )}
        </div>
      )}

      {/* Sci-fi Tactical Fullscreen Trigger Button */}
      <button
        id="viewport-fullscreen-toggle"
        onClick={toggleFullscreen}
        className="absolute bottom-3 right-3 z-30 flex items-center justify-center w-8 h-8 rounded bg-slate-950/80 border border-slate-800 hover:border-cyan-500 hover:bg-slate-900 text-slate-400 hover:text-cyan-400 transition-colors pointer-events-auto cursor-pointer"
        title={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
      >
        {isFullscreen ? (
          <Minimize2 className="w-4 h-4" />
        ) : (
          <Maximize2 className="w-4 h-4" />
        )}
      </button>
    </div>
  );
}
