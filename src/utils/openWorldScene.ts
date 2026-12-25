import * as THREE from "three";
import { TimeOfDay } from "../types";
import {
  OPEN_WORLD_CENTER,
  OPEN_WORLD_POIS,
  getOpenWorldLayout,
  getRoadFactor,
  getTerrainHeight,
} from "./openWorldGenerator";
import { generateTerrainBatchWasm } from "./wasmEngine";

export interface OpenWorldSceneController {
  update: (elapsedSec: number, dt: number, timeOfDay: TimeOfDay, capturedPoiIds: string[]) => void;
  dispose: () => void;
}

interface TimePreset {
  zenith: THREE.Color;
  horizon: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  sunDir: THREE.Vector3;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  ambientIntensity: number;
  starOpacity: number;
}

const TIME_PRESETS: Record<TimeOfDay, TimePreset> = {
  dawn: {
    zenith: new THREE.Color("#1e2952"),
    horizon: new THREE.Color("#e89a6e"),
    fogColor: new THREE.Color("#b57e68"),
    fogDensity: 0.011,
    sunColor: new THREE.Color("#ffd0a1"),
    sunIntensity: 1.9,
    sunDir: new THREE.Vector3(-0.7, 0.28, -0.65).normalize(),
    hemiSky: new THREE.Color("#c7a4c4"),
    hemiGround: new THREE.Color("#3b352e"),
    hemiIntensity: 0.95,
    ambientIntensity: 0.35,
    starOpacity: 0.22,
  },
  day: {
    zenith: new THREE.Color("#2b6cb0"),
    horizon: new THREE.Color("#b8d8eb"),
    fogColor: new THREE.Color("#a8cadf"),
    fogDensity: 0.0085,
    sunColor: new THREE.Color("#fff5de"),
    sunIntensity: 2.35,
    sunDir: new THREE.Vector3(0.45, 0.78, -0.45).normalize(),
    hemiSky: new THREE.Color("#87ceeb"),
    hemiGround: new THREE.Color("#4e563f"),
    hemiIntensity: 1.15,
    ambientIntensity: 0.42,
    starOpacity: 0.0,
  },
  dusk: {
    zenith: new THREE.Color("#111b3a"),
    horizon: new THREE.Color("#d97742"),
    fogColor: new THREE.Color("#734f57"),
    fogDensity: 0.0115,
    sunColor: new THREE.Color("#ff9e5e"),
    sunIntensity: 1.85,
    sunDir: new THREE.Vector3(0.78, 0.24, -0.58).normalize(),
    hemiSky: new THREE.Color("#7f6c9d"),
    hemiGround: new THREE.Color("#2d2a2e"),
    hemiIntensity: 0.9,
    ambientIntensity: 0.32,
    starOpacity: 0.45,
  },
  night: {
    zenith: new THREE.Color("#030712"),
    horizon: new THREE.Color("#14223b"),
    fogColor: new THREE.Color("#0d172a"),
    fogDensity: 0.0145,
    sunColor: new THREE.Color("#8ab4f8"),
    sunIntensity: 0.95,
    sunDir: new THREE.Vector3(-0.35, 0.62, 0.7).normalize(),
    hemiSky: new THREE.Color("#233b66"),
    hemiGround: new THREE.Color("#0f171f"),
    hemiIntensity: 0.7,
    ambientIntensity: 0.3,
    starOpacity: 0.95,
  },
};

function createTerrainDetailTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#c8ccc4";
    ctx.fillRect(0, 0, 256, 256);

    // Subtle organic grain & pebble speckles
    for (let i = 0; i < 4500; i++) {
      const x = (i * 73) % 256;
      const y = (i * 137 + Math.floor(i / 4)) % 256;
      const v = 175 + ((i * 29) % 55) - 20;
      ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v - 2})`;
      const s = i % 7 === 0 ? 3 : 2;
      ctx.fillRect(x, y, s, s);
    }
    // Fine strata lines
    ctx.strokeStyle = "rgba(100, 108, 96, 0.14)";
    ctx.lineWidth = 1;
    for (let y = 0; y < 256; y += 8) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y + ((y % 16) - 8) * 0.2);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(38, 38);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy || 1);
  return tex;
}

function createConcreteTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#3b4252";
    ctx.fillRect(0, 0, 256, 256);
    // Panel seam lines
    ctx.strokeStyle = "rgba(15, 23, 42, 0.55)";
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, 248, 248);
    ctx.beginPath();
    ctx.moveTo(128, 0);
    ctx.lineTo(128, 256);
    ctx.moveTo(0, 128);
    ctx.lineTo(256, 128);
    ctx.stroke();
    // Subtle weathering speckles
    for (let i = 0; i < 1200; i++) {
      const x = (i * 97) % 256;
      const y = (i * 53) % 256;
      ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.06)";
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy || 1);
  return tex;
}

function createLandingPadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#1f2937";
    ctx.fillRect(0, 0, 512, 512);
    // Outer ring
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(256, 256, 210, 0, Math.PI * 2);
    ctx.stroke();
    // Dashed inner amber ring
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 8;
    ctx.setLineDash([28, 18]);
    ctx.beginPath();
    ctx.arc(256, 256, 170, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // Bold H landing mark
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(182, 146, 36, 220);
    ctx.fillRect(294, 146, 36, 220);
    ctx.fillRect(218, 236, 76, 40);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy || 1);
  return tex;
}

function createHazardStripeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = "#f59e0b";
    for (let x = -64; x < 192; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 16, 0);
      ctx.lineTo(x + 48, 64);
      ctx.lineTo(x + 32, 64);
      ctx.closePath();
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy || 1);
  return tex;
}

export function buildOpenWorldScene(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  initialTimeOfDay: TimeOfDay = "dusk"
): OpenWorldSceneController {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const initialPreset = TIME_PRESETS[initialTimeOfDay];

  // Configure atmospheric background & horizon fog
  const activeFog = new THREE.FogExp2(initialPreset.fogColor.getHex(), initialPreset.fogDensity);
  scene.fog = activeFog;
  scene.background = initialPreset.horizon.clone();

  // 1. PROCEDURAL GRADIENT SKY DOME WITH SUN DISC
  const skyUniforms = {
    uZenith: { value: initialPreset.zenith.clone() },
    uHorizon: { value: initialPreset.horizon.clone() },
    uSunDir: { value: initialPreset.sunDir.clone() },
    uSunColor: { value: initialPreset.sunColor.clone() },
  };
  const skyGeo = trackGeo(new THREE.SphereGeometry(210, 32, 18));
  const skyMat = trackMat(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          float curve = pow(h, 0.58);
          vec3 col = mix(uHorizon, uZenith, curve);
          float sunDot = max(dot(normalize(vWorldDir), normalize(uSunDir)), 0.0);
          float halo = pow(sunDot, 12.0) * 0.45;
          float disc = smoothstep(0.9965, 0.9985, sunDot) * 1.4;
          col += uSunColor * (halo + disc);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.position.set(OPEN_WORLD_CENTER, 0, OPEN_WORLD_CENTER);
  scene.add(skyDome);

  // Subtle starfield visible at dawn / dusk / night
  const starCount = 380;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = (i * 2.399963) % (Math.PI * 2);
    const phi = Math.acos(0.12 + ((i * 0.618034) % 0.86));
    const r = 185;
    starPos[i * 3] = OPEN_WORLD_CENTER + Math.sin(phi) * Math.cos(theta) * r;
    starPos[i * 3 + 1] = Math.cos(phi) * r;
    starPos[i * 3 + 2] = OPEN_WORLD_CENTER + Math.sin(phi) * Math.sin(theta) * r;
  }
  const starGeo = trackGeo(new THREE.BufferGeometry());
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  const starMat = trackMat(
    new THREE.PointsMaterial({
      color: 0xe2e8f0,
      size: 1.2,
      transparent: true,
      opacity: initialPreset.starOpacity,
      depthWrite: false,
      fog: false,
    })
  );
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);

  // 2. OUTDOOR 3-POINT / WARM-COOL LIGHTING RIG
  const hemiLight = new THREE.HemisphereLight(
    initialPreset.hemiSky,
    initialPreset.hemiGround,
    initialPreset.hemiIntensity
  );
  hemiLight.position.set(OPEN_WORLD_CENTER, 60, OPEN_WORLD_CENTER);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(initialPreset.sunColor, initialPreset.sunIntensity);
  sunLight.position.copy(initialPreset.sunDir).multiplyScalar(90).add(new THREE.Vector3(OPEN_WORLD_CENTER, 0, OPEN_WORLD_CENTER));
  scene.add(sunLight);

  const ambientFill = new THREE.AmbientLight(0xffffff, initialPreset.ambientIntensity);
  scene.add(ambientFill);

  // Ensure obstacles & POI pads are synced into WebAssembly linear memory
  getOpenWorldLayout();

  // 3. EXTENDED ROLLING HEIGHTMAP TERRAIN (230x230 blending cleanly to horizon fog)
  const terrainTex = trackTex(createTerrainDetailTexture(maxAniso));
  const terrainSize = 230;
  const terrainSegs = 112;
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegs, terrainSegs));
  terrainGeo.rotateX(-Math.PI / 2);

  // Batch-generate all 12,769 vertex heights & linear RGB biome colors in one WASM call
  const wasmTerrain = generateTerrainBatchWasm(terrainSize, terrainSegs);
  if (wasmTerrain) {
    terrainGeo.setAttribute("position", new THREE.BufferAttribute(wasmTerrain.positions, 3));
    terrainGeo.setAttribute("color", new THREE.BufferAttribute(wasmTerrain.colors, 3));
  } else {
    const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    const colGrass = new THREE.Color("#3c5138");
    const colMeadow = new THREE.Color("#4a5c3d");
    const colRoad = new THREE.Color("#63594a");
    const colRock = new THREE.Color("#525864");
    const colSnow = new THREE.Color("#cbd5e1");
    const tempCol = new THREE.Color();

    for (let i = 0; i < posAttr.count; i++) {
      const wx = posAttr.getX(i) + OPEN_WORLD_CENTER;
      const wz = posAttr.getZ(i) + OPEN_WORLD_CENTER;
      const h = getTerrainHeight(wx, wz);
      posAttr.setXYZ(i, wx, h, wz);

      // Biome vertex tinting: meadows -> dirt roads -> rocky cliffs -> snowy alpine peaks
      const noisePatch = 0.5 + 0.5 * Math.sin(wx * 0.17) * Math.cos(wz * 0.15);
      tempCol.copy(colGrass).lerp(colMeadow, noisePatch);

      const road = getRoadFactor(wx, wz);
      if (road > 0.01) {
        tempCol.lerp(colRoad, road * 0.9);
      }
      if (h > 1.8) {
        const rockBlend = Math.min(1, (h - 1.8) / 5.5);
        tempCol.lerp(colRock, rockBlend);
      }
      if (h > 11.5) {
        const snowBlend = Math.min(1, (h - 11.5) / 6.5);
        tempCol.lerp(colSnow, snowBlend * 0.85);
      }

      colors[i * 3] = tempCol.r;
      colors[i * 3 + 1] = tempCol.g;
      colors[i * 3 + 2] = tempCol.b;
    }
    terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  terrainGeo.computeVertexNormals();

  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: terrainTex,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.04,
    })
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  scene.add(terrainMesh);

  // Shared Architectural Materials
  const concreteTex = trackTex(createConcreteTexture(maxAniso));
  const hazardTex = trackTex(createHazardStripeTexture(maxAniso));
  const padTex = trackTex(createLandingPadTexture(maxAniso));

  const concreteMat = trackMat(new THREE.MeshStandardMaterial({ map: concreteTex, color: 0x94a3b8, roughness: 0.86, metalness: 0.12 }));
  const darkSteelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.36, metalness: 0.86 }));
  const brushedSteelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.25, metalness: 0.92 }));
  const hazardMat = trackMat(new THREE.MeshStandardMaterial({ map: hazardTex, roughness: 0.55, metalness: 0.35 }));
  const ruinStoneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.95, metalness: 0.05 }));
  const cyanGlowMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x06b6d4, emissiveIntensity: 1.5, roughness: 0.2 }));
  const amberGlowMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 1.4, roughness: 0.25 }));

  // Animated references
  const rotatingDishes: THREE.Object3D[] = [];
  const blinkingBeacons: THREE.Mesh[] = [];
  const poiVisuals = new Map<string, { beamMat: THREE.MeshBasicMaterial; ringMat: THREE.MeshBasicMaterial; light: THREE.PointLight; crystal?: THREE.Mesh }>();

  const worldPropsGroup = new THREE.Group();
  scene.add(worldPropsGroup);

  // 4. MULTI-PART PROCEDURAL POIs (All pivoted flush on terrain height)
  // Helper to attach tall sky beacon + capture ring to each POI
  const addPoiBeacon = (poiId: string, x: number, y: number, radius: number, baseColor: number, isCapturable: boolean) => {
    const groundY = getTerrainHeight(x, y);
    const beamMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: isCapturable ? 0.16 : 0.08,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const beamGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.52, 42, 12, 1, true));
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.position.set(x, groundY + 21, y);
    worldPropsGroup.add(beamMesh);

    const ringMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: isCapturable ? 0.55 : 0.3,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const ringGeo = trackGeo(new THREE.RingGeometry(radius - 0.18, radius, 40));
    ringGeo.rotateX(-Math.PI / 2);
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.set(x, groundY + 0.06, y);
    worldPropsGroup.add(ringMesh);

    const light = new THREE.PointLight(baseColor, isCapturable ? 2.6 : 1.6, 16, 1.5);
    light.position.set(x, groundY + 3.2, y);
    scene.add(light);

    poiVisuals.set(poiId, { beamMat, ringMat, light });
  };

  // A. Alpha Landing Pad (Spawn Hub at 40, 40)
  {
    const px = 40, pz = 40;
    const gy = getTerrainHeight(px, pz);
    const baseGroup = new THREE.Group();
    baseGroup.position.set(px, gy, pz);

    const padDisc = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(4.8, 5.2, 0.16, 32)),
      trackMat(new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.72, metalness: 0.3 }))
    );
    padDisc.position.y = 0.04;
    baseGroup.add(padDisc);

    // 4 Corner beacon pylons
    const pylonBodyGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.42, 2.0, 8));
    const pylonCapGeo = trackGeo(new THREE.SphereGeometry(0.18, 10, 10));
    [[-4.8, -4.8], [4.8, -4.8], [-4.8, 4.8], [4.8, 4.8]].forEach(([ox, oz]) => {
      const pylon = new THREE.Mesh(pylonBodyGeo, darkSteelMat);
      pylon.position.set(ox, 1.0, oz);
      baseGroup.add(pylon);
      const bulb = new THREE.Mesh(pylonCapGeo, cyanGlowMat);
      bulb.position.set(ox, 2.15, oz);
      baseGroup.add(bulb);
      blinkingBeacons.push(bulb);
    });

    // Supply crates
    const crate1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 0.9, 0.9)), hazardMat);
    crate1.position.set(-3.8, 0.45, 2.6);
    baseGroup.add(crate1);

    const crate2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.2, 1.0, 1.2)), darkSteelMat);
    crate2.position.set(3.8, 0.5, -2.8);
    baseGroup.add(crate2);

    worldPropsGroup.add(baseGroup);
    addPoiBeacon("alpha_base", px, pz, 4.5, 0x38bdf8, false);
  }

  // B. North Relay Tower (40, 14)
  {
    const px = 40, pz = 14;
    const gy = getTerrainHeight(px, pz);
    const g = new THREE.Group();
    g.position.set(px, gy, pz);

    // Concrete foundation slab
    const slab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.2, 0.14, 9.2)), concreteMat);
    slab.position.y = 0.03;
    g.add(slab);

    // Tower base bunker
    const bunker = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 2.4, 2.6)), concreteMat);
    bunker.position.set(0, 1.2, -1.8);
    g.add(bunker);

    // Steel mast segments tapering upward
    for (let s = 0; s < 4; s++) {
      const segW = 1.65 - s * 0.28;
      const seg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(segW, 3.0, segW)), s % 2 === 0 ? darkSteelMat : hazardMat);
      seg.position.set(0, 3.8 + s * 2.85, -1.8);
      g.add(seg);
    }

    // Rotating satellite radar dish
    const dishPivot = new THREE.Group();
    dishPivot.position.set(0, 14.2, -1.8);
    const dishBowl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.1, 0.35, 0.9, 16, 1, true)), brushedSteelMat);
    dishBowl.rotation.x = Math.PI / 2.6;
    dishBowl.position.set(0, 0.5, 1.1);
    dishPivot.add(dishBowl);
    const dishHorn = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.12, 1.6, 8)), amberGlowMat);
    dishHorn.rotation.x = Math.PI / 2.6;
    dishHorn.position.set(0, 1.0, 1.6);
    dishPivot.add(dishHorn);
    rotatingDishes.push(dishPivot);
    g.add(dishPivot);

    // Top aircraft warning light
    const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.32, 10, 10)), amberGlowMat);
    beacon.position.set(0, 15.8, -1.8);
    g.add(beacon);
    blinkingBeacons.push(beacon);

    // Twin front tactical cover bunkers
    const covL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 1.25, 0.8)), concreteMat);
    covL.position.set(-3.8, 0.62, 1.8);
    g.add(covL);
    const covR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 1.25, 0.8)), concreteMat);
    covR.position.set(3.8, 0.62, 1.8);
    g.add(covR);

    worldPropsGroup.add(g);
    addPoiBeacon("north_relay", px, pz, 4.2, 0xf59e0b, true);
  }

  // C. East Reactor Depot (65, 38)
  {
    const px = 65, pz = 38;
    const gy = getTerrainHeight(px, pz);
    const g = new THREE.Group();
    g.position.set(px, gy, pz);

    const slab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.0, 0.14, 10.6)), concreteMat);
    slab.position.y = 0.03;
    g.add(slab);

    // Twin heavy reactor cooling silos
    [-2.8, 2.8].forEach((oz) => {
      const silo = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.75, 1.9, 6.2, 20)), brushedSteelMat);
      silo.position.set(2.2, 3.1, oz);
      g.add(silo);
      const collar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.88, 1.88, 0.6, 20)), hazardMat);
      collar.position.set(2.2, 5.2, oz);
      g.add(collar);
      const glowRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.82, 0.1, 8, 24)), cyanGlowMat);
      glowRing.rotation.x = Math.PI / 2;
      glowRing.position.set(2.2, 2.4, oz);
      g.add(glowRing);
    });

    // Overhead bridge gantry connecting silos
    const bridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 0.55, 6.2)), darkSteelMat);
    bridge.position.set(2.2, 6.3, 0);
    g.add(bridge);

    // Cover barrier walls
    const w1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.9, 1.2, 2.6)), hazardMat);
    w1.position.set(-2.8, 0.6, -2.6);
    g.add(w1);
    const w2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.9, 1.2, 2.6)), hazardMat);
    w2.position.set(-2.8, 0.6, 2.6);
    g.add(w2);

    worldPropsGroup.add(g);
    addPoiBeacon("east_reactor", px, pz, 4.5, 0xf59e0b, true);
  }

  // D. South Canyon Ruins (42, 66)
  {
    const px = 42, pz = 66;
    const gy = getTerrainHeight(px, pz);
    const g = new THREE.Group();
    g.position.set(px, gy, pz);

    const floor = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(5.2, 5.6, 0.18, 8)), ruinStoneMat);
    floor.position.y = 0.04;
    g.add(floor);

    // Ancient monolith pillars + arch lintel
    const p1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 4.5, 1.1)), ruinStoneMat);
    p1.position.set(-2.8, 2.25, -1.8);
    g.add(p1);
    const p2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 4.5, 1.1)), ruinStoneMat);
    p2.position.set(2.8, 2.25, -1.8);
    g.add(p2);
    const lintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.0, 0.85, 1.35)), ruinStoneMat);
    lintel.position.set(0, 4.75, -1.8);
    g.add(lintel);

    const p3 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 3.4, 1.1)), ruinStoneMat);
    p3.position.set(-2.8, 1.7, 2.4);
    g.add(p3);
    const p4 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 2.6, 1.1)), ruinStoneMat);
    p4.position.set(2.8, 1.3, 2.4);
    g.add(p4);

    // Floating cyber-relic crystal in the center of the ruins
    const relic = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.65, 0)), amberGlowMat);
    relic.position.set(0, 1.9, 0);
    g.add(relic);

    worldPropsGroup.add(g);
    addPoiBeacon("south_ruins", px, pz, 4.4, 0xf59e0b, true);
    const entry = poiVisuals.get("south_ruins");
    if (entry) entry.crystal = relic;
  }

  // E. West Watchtower Outpost (15, 42)
  {
    const px = 15, pz = 42;
    const gy = getTerrainHeight(px, pz);
    const g = new THREE.Group();
    g.position.set(px, gy, pz);

    const slab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.6, 0.14, 7.6)), concreteMat);
    slab.position.y = 0.03;
    g.add(slab);

    // 4 heavy support stilts
    const stiltGeo = trackGeo(new THREE.BoxGeometry(0.8, 5.5, 0.8));
    [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]].forEach(([ox, oz]) => {
      const stilt = new THREE.Mesh(stiltGeo, darkSteelMat);
      stilt.position.set(ox, 2.75, oz);
      g.add(stilt);
    });

    // Observation deck & canopy roof
    const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.6, 0.4, 4.6)), brushedSteelMat);
    deck.position.set(0, 5.6, 0);
    g.add(deck);
    const railWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.5, 0.9, 4.5)), concreteMat);
    railWall.position.set(0, 6.2, 0);
    g.add(railWall);
    const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.8, 1.6, 4)), darkSteelMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(0, 8.6, 0);
    g.add(roof);

    // Corner support posts for roof
    [[-1.9, -1.9], [1.9, -1.9], [-1.9, 1.9], [1.9, 1.9]].forEach(([ox, oz]) => {
      const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 1.8, 6)), brushedSteelMat);
      post.position.set(ox, 7.2, oz);
      g.add(post);
    });

    // Barricade facing east valley
    const bar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.7, 1.15, 3.2)), hazardMat);
    bar.position.set(3.8, 0.58, 0);
    g.add(bar);

    worldPropsGroup.add(g);
    addPoiBeacon("west_watchtower", px, pz, 4.2, 0xf59e0b, true);
  }

  // 5. INSTANCED FRONTIER TREES & BOULDERS (High density, ultra-low draw calls)
  const layout = getOpenWorldLayout();

  // Instanced Pine Trees (trunk + 2 layered canopy cones)
  const treeCount = layout.trees.length;
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.28, 1.5, 7));
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.95 }));
  const canopyBottomGeo = trackGeo(new THREE.ConeGeometry(1.35, 2.5, 7));
  const canopyTopGeo = trackGeo(new THREE.ConeGeometry(0.95, 2.1, 7));
  const foliageMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.02 }));

  const trunksInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const canopyBotInst = new THREE.InstancedMesh(canopyBottomGeo, foliageMat, treeCount);
  const canopyTopInst = new THREE.InstancedMesh(canopyTopGeo, foliageMat, treeCount);

  const dummy = new THREE.Object3D();
  const colorObj = new THREE.Color();

  layout.trees.forEach((t, i) => {
    const gy = getTerrainHeight(t.x, t.y);
    // Trunk seated slightly into terrain so hills never expose gaps
    dummy.position.set(t.x, gy + 0.6 * t.scale, t.y);
    dummy.rotation.set(0, t.rotY, 0);
    dummy.scale.setScalar(t.scale);
    dummy.updateMatrix();
    trunksInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, gy + 2.1 * t.scale, t.y);
    dummy.updateMatrix();
    canopyBotInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, gy + 3.4 * t.scale, t.y);
    dummy.updateMatrix();
    canopyTopInst.setMatrixAt(i, dummy.matrix);

    colorObj.setHex(t.tint);
    canopyBotInst.setColorAt(i, colorObj);
    canopyTopInst.setColorAt(i, colorObj.clone().multiplyScalar(1.12));
  });
  trunksInst.instanceMatrix.needsUpdate = true;
  canopyBotInst.instanceMatrix.needsUpdate = true;
  canopyTopInst.instanceMatrix.needsUpdate = true;
  if (canopyBotInst.instanceColor) canopyBotInst.instanceColor.needsUpdate = true;
  if (canopyTopInst.instanceColor) canopyTopInst.instanceColor.needsUpdate = true;
  trunksInst.computeBoundingSphere();
  canopyBotInst.computeBoundingSphere();
  canopyTopInst.computeBoundingSphere();
  worldPropsGroup.add(trunksInst, canopyBotInst, canopyTopInst);

  // Instanced Boulders / Rock Outcrops
  const rockCount = layout.rocks.length;
  const rockGeo = trackGeo(new THREE.DodecahedronGeometry(1.0, 0));
  const rockMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.08, flatShading: true }));
  const rocksInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);

  layout.rocks.forEach((r, i) => {
    const gy = getTerrainHeight(r.x, r.y);
    dummy.position.set(r.x, gy + r.scaleY * 0.35, r.y);
    dummy.rotation.set(r.rotX, r.rotY, 0);
    dummy.scale.set(r.scaleX, r.scaleY, r.scaleZ);
    dummy.updateMatrix();
    rocksInst.setMatrixAt(i, dummy.matrix);
    colorObj.setHex(r.tint);
    rocksInst.setColorAt(i, colorObj);
  });
  rocksInst.instanceMatrix.needsUpdate = true;
  if (rocksInst.instanceColor) rocksInst.instanceColor.needsUpdate = true;
  rocksInst.computeBoundingSphere();
  worldPropsGroup.add(rocksInst);

  // 6. AMBIENT FLOATING ATMOSPHERIC MOTES
  const moteCount = 120;
  const motePos = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3] = OPEN_WORLD_CENTER + ((i * 19.3) % 68) - 34;
    motePos[i * 3 + 1] = 1.0 + ((i * 3.7) % 8.0);
    motePos[i * 3 + 2] = OPEN_WORLD_CENTER + ((i * 31.1) % 68) - 34;
  }
  const moteGeo = trackGeo(new THREE.BufferGeometry());
  moteGeo.setAttribute("position", new THREE.BufferAttribute(motePos, 3));
  const moteMat = trackMat(
    new THREE.PointsMaterial({
      color: 0xfde68a,
      size: 0.14,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );
  const motes = new THREE.Points(moteGeo, moteMat);
  scene.add(motes);

  // Current smooth interpolated lighting state
  const currentZenith = initialPreset.zenith.clone();
  const currentHorizon = initialPreset.horizon.clone();
  const currentFogCol = initialPreset.fogColor.clone();
  const currentSunColor = initialPreset.sunColor.clone();
  const currentSunDir = initialPreset.sunDir.clone();
  const currentHemiSky = initialPreset.hemiSky.clone();
  const currentHemiGround = initialPreset.hemiGround.clone();
  const sunWorldPos = new THREE.Vector3();

  const capturedColor = new THREE.Color(0x10b981);
  const uncapturedColor = new THREE.Color(0xf59e0b);

  const update = (elapsedSec: number, dt: number, timeOfDay: TimeOfDay, capturedPoiIds: string[]) => {
    const preset = TIME_PRESETS[timeOfDay];
    const k = 1 - Math.exp(-3.2 * Math.min(dt, 0.1));

    // Smooth atmospheric transition across Dawn / Day / Dusk / Night
    currentZenith.lerp(preset.zenith, k);
    currentHorizon.lerp(preset.horizon, k);
    currentFogCol.lerp(preset.fogColor, k);
    currentSunColor.lerp(preset.sunColor, k);
    currentSunDir.lerp(preset.sunDir, k).normalize();
    currentHemiSky.lerp(preset.hemiSky, k);
    currentHemiGround.lerp(preset.hemiGround, k);

    skyUniforms.uZenith.value.copy(currentZenith);
    skyUniforms.uHorizon.value.copy(currentHorizon);
    skyUniforms.uSunColor.value.copy(currentSunColor);
    skyUniforms.uSunDir.value.copy(currentSunDir);

    activeFog.color.copy(currentFogCol);
    activeFog.density = THREE.MathUtils.lerp(activeFog.density, preset.fogDensity, k);
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(currentHorizon);
    }

    sunLight.color.copy(currentSunColor);
    sunLight.intensity = THREE.MathUtils.lerp(sunLight.intensity, preset.sunIntensity, k);
    sunWorldPos.copy(currentSunDir).multiplyScalar(90);
    sunLight.position.set(OPEN_WORLD_CENTER + sunWorldPos.x, sunWorldPos.y, OPEN_WORLD_CENTER + sunWorldPos.z);

    hemiLight.color.copy(currentHemiSky);
    hemiLight.groundColor.copy(currentHemiGround);
    hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, preset.hemiIntensity, k);
    ambientFill.intensity = THREE.MathUtils.lerp(ambientFill.intensity, preset.ambientIntensity, k);
    starMat.opacity = THREE.MathUtils.lerp(starMat.opacity, preset.starOpacity, k);

    // Animate dishes, beacons, and floating motes
    for (const dish of rotatingDishes) {
      dish.rotation.y += dt * 0.6;
    }
    const blink = 0.7 + 0.55 * Math.sin(elapsedSec * 4.5);
    for (const b of blinkingBeacons) {
      if (b.material instanceof THREE.MeshStandardMaterial) {
        b.material.emissiveIntensity = 0.8 + blink;
      }
    }

    motes.position.y = Math.sin(elapsedSec * 0.4) * 0.35;
    motes.position.x = Math.cos(elapsedSec * 0.18) * 0.6;

    // Update capturable POI beacon beams/rings from amber -> emerald when secured
    OPEN_WORLD_POIS.forEach((poi) => {
      if (!poi.capturable) return;
      const vis = poiVisuals.get(poi.id);
      if (!vis) return;
      const isCaptured = capturedPoiIds.includes(poi.id);
      const targetCol = isCaptured ? capturedColor : uncapturedColor;
      vis.beamMat.color.lerp(targetCol, k * 2);
      vis.ringMat.color.lerp(targetCol, k * 2);
      vis.light.color.lerp(targetCol, k * 2);
      vis.beamMat.opacity = isCaptured ? 0.13 + Math.sin(elapsedSec * 2) * 0.03 : 0.19 + Math.sin(elapsedSec * 3.5) * 0.04;
      if (vis.crystal) {
        vis.crystal.rotation.y += dt * 1.4;
        vis.crystal.position.y = 1.9 + Math.sin(elapsedSec * 2.2) * 0.22;
        vis.crystal.material = isCaptured ? cyanGlowMat : amberGlowMat;
      }
    });
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
    scene.remove(skyDome, stars, hemiLight, sunLight, ambientFill, terrainMesh, worldPropsGroup, motes);
  };

  return { update, dispose };
}
