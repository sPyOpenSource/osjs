import * as THREE from "three";
import { Car } from "../types";

export interface BuiltCarModel {
  /** Root group oriented with front facing +Z and bottom of tires flush at y = 0 (meter scale: ~4.5m long) */
  group: THREE.Group;
  /** 4 corner wheel assemblies (named "fl", "fr", "rl", "rr"), each containing a "spin" child group */
  wheelAssemblies: THREE.Group[];
  /** Rear brake/tail light meshes whose emissive/color can flare brightly during braking */
  brakeLightMeshes: THREE.Mesh[];
  /** SpaceX thruster flame plume meshes (Tesla VTOL only) */
  thrusterPlumes: THREE.Mesh[];
  /** Underbody anti-gravity hover ring mesh (Tesla VTOL only) */
  hoverAura: THREE.Mesh | null;
  /** Soft radial contact shadow plane mounted at y = 0.008 */
  shadowPlate: THREE.Mesh;
  /** Retractable side canard wings (Tesla VTOL only) */
  canardWings: THREE.Mesh[];
  /** Disposes per-instance geometries & materials (leaves cached shared textures intact) */
  dispose: () => void;
}

export interface CarBuildOptions {
  /** Simplify minor details slightly for AI opponent cars to keep FPS ultra smooth */
  isAI?: boolean;
  /** Override base paint hex color (used for AI drivers) */
  colorOverride?: string;
  /** Override accent hex color */
  accentOverride?: string;
  /** Override aero wing upgrade level (0-4) */
  aeroLevelOverride?: number;
}

// ---------------------------------------------------------------------------
// Cached Procedural PBR Textures (zero external 404 assets)
// ---------------------------------------------------------------------------
interface SharedCarTextures {
  carbonAlbedo: THREE.CanvasTexture;
  carbonRoughness: THREE.CanvasTexture;
  tireTreadBump: THREE.CanvasTexture;
  brakeRotorMap: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
}

let cachedTextures: SharedCarTextures | null = null;

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")];
}

function getSharedCarTextures(): SharedCarTextures {
  if (cachedTextures) return cachedTextures;

  // 1. Woven 2x2 twill carbon fiber albedo + roughness
  const [cAlb, ctxAlb] = createCanvas(128, 128);
  const [cRgh, ctxRgh] = createCanvas(128, 128);
  if (ctxAlb && ctxRgh) {
    ctxAlb.fillStyle = "#121418";
    ctxAlb.fillRect(0, 0, 128, 128);
    ctxRgh.fillStyle = "#7a7a7a";
    ctxRgh.fillRect(0, 0, 128, 128);

    const step = 8;
    for (let y = 0; y < 128; y += step) {
      for (let x = 0; x < 128; x += step) {
        const idx = ((x / step) + (y / step)) % 4;
        const bright = idx === 0 || idx === 1;
        ctxAlb.fillStyle = bright ? "#242830" : "#0e1014";
        ctxAlb.fillRect(x, y, step - 1, step - 1);
        ctxAlb.fillStyle = bright ? "#323844" : "#171a20";
        ctxAlb.fillRect(x + 1, y + 1, step - 3, 2);

        ctxRgh.fillStyle = bright ? "#4c4c4c" : "#8c8c8c";
        ctxRgh.fillRect(x, y, step, step);
      }
    }
  }
  const carbonAlbedo = new THREE.CanvasTexture(cAlb);
  carbonAlbedo.wrapS = carbonAlbedo.wrapT = THREE.RepeatWrapping;
  carbonAlbedo.repeat.set(8, 8);
  carbonAlbedo.colorSpace = THREE.SRGBColorSpace;

  const carbonRoughness = new THREE.CanvasTexture(cRgh);
  carbonRoughness.wrapS = carbonRoughness.wrapT = THREE.RepeatWrapping;
  carbonRoughness.repeat.set(8, 8);

  // 2. Tire tread ribbed bump map
  const [cTire, ctxTire] = createCanvas(128, 256);
  if (ctxTire) {
    ctxTire.fillStyle = "#707070";
    ctxTire.fillRect(0, 0, 128, 256);
    // Longitudinal water channels
    ctxTire.fillStyle = "#282828";
    ctxTire.fillRect(28, 0, 7, 256);
    ctxTire.fillRect(60, 0, 8, 256);
    ctxTire.fillRect(93, 0, 7, 256);
    // Diagonal sipes
    ctxTire.strokeStyle = "#3a3a3a";
    ctxTire.lineWidth = 3;
    for (let y = -32; y < 288; y += 24) {
      ctxTire.beginPath();
      ctxTire.moveTo(0, y);
      ctxTire.lineTo(28, y + 12);
      ctxTire.moveTo(35, y + 12);
      ctxTire.lineTo(60, y);
      ctxTire.moveTo(68, y);
      ctxTire.lineTo(93, y + 12);
      ctxTire.moveTo(100, y + 12);
      ctxTire.lineTo(128, y);
      ctxTire.stroke();
    }
  }
  const tireTreadBump = new THREE.CanvasTexture(cTire);
  tireTreadBump.wrapS = tireTreadBump.wrapT = THREE.RepeatWrapping;
  tireTreadBump.repeat.set(1, 3);

  // 3. Cross-drilled brushed carbon-ceramic brake rotor
  const [cRotor, ctxRotor] = createCanvas(256, 256);
  if (ctxRotor) {
    const cx = 128, cy = 128;
    const grad = ctxRotor.createRadialGradient(cx, cy, 42, cx, cy, 126);
    grad.addColorStop(0, "#1c1f24");
    grad.addColorStop(0.32, "#2e333c");
    grad.addColorStop(0.35, "#787f8a");
    grad.addColorStop(0.75, "#9aa2ae");
    grad.addColorStop(0.95, "#6b727d");
    grad.addColorStop(1, "#3a3f48");
    ctxRotor.fillStyle = grad;
    ctxRotor.fillRect(0, 0, 256, 256);

    // Subtle concentric brushed grooves
    ctxRotor.strokeStyle = "rgba(40,44,52,0.28)";
    ctxRotor.lineWidth = 1;
    for (let r = 48; r < 120; r += 4) {
      ctxRotor.beginPath();
      ctxRotor.arc(cx, cy, r, 0, Math.PI * 2);
      ctxRotor.stroke();
    }

    // Cross-drilled cooling holes
    ctxRotor.fillStyle = "#181a1f";
    for (let a = 0; a < 12; a++) {
      const baseAngle = (a / 12) * Math.PI * 2;
      for (let d = 0; d < 3; d++) {
        const rad = 60 + d * 21;
        const ang = baseAngle + d * 0.14;
        ctxRotor.beginPath();
        ctxRotor.arc(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, 3.2, 0, Math.PI * 2);
        ctxRotor.fill();
      }
    }
  }
  const brakeRotorMap = new THREE.CanvasTexture(cRotor);
  brakeRotorMap.colorSpace = THREE.SRGBColorSpace;

  // 4. Soft radial contact shadow sprite underneath car chassis
  const [cShadow, ctxShadow] = createCanvas(256, 512);
  if (ctxShadow) {
    ctxShadow.clearRect(0, 0, 256, 512);
    // Elongated soft ambient shadow
    ctxShadow.save();
    ctxShadow.translate(128, 256);
    ctxShadow.scale(1, 2.0);
    const g = ctxShadow.createRadialGradient(0, 0, 32, 0, 0, 120);
    g.addColorStop(0, "rgba(0,0,0,0.88)");
    g.addColorStop(0.55, "rgba(0,0,0,0.62)");
    g.addColorStop(0.82, "rgba(0,0,0,0.22)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctxShadow.fillStyle = g;
    ctxShadow.beginPath();
    ctxShadow.arc(0, 0, 120, 0, Math.PI * 2);
    ctxShadow.fill();
    ctxShadow.restore();
  }
  const contactShadow = new THREE.CanvasTexture(cShadow);
  contactShadow.colorSpace = THREE.SRGBColorSpace;

  cachedTextures = {
    carbonAlbedo,
    carbonRoughness,
    tireTreadBump,
    brakeRotorMap,
    contactShadow,
  };
  return cachedTextures;
}

// ---------------------------------------------------------------------------
// Geometry Helpers
// ---------------------------------------------------------------------------

/**
 * Extrudes a 2D side-profile shape (shapeX -> +Z forward, shapeY -> +Y up)
 * centered cleanly along the X axis (-width/2 .. +width/2).
 */
function extrudeProfileX(
  shape: THREE.Shape,
  width: number,
  options?: {
    bevelThickness?: number;
    bevelSize?: number;
    bevelSegments?: number;
    curveSegments?: number;
  }
): THREE.BufferGeometry {
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: (options?.bevelThickness ?? 0.04) > 0,
    bevelThickness: options?.bevelThickness ?? 0.04,
    bevelSize: options?.bevelSize ?? 0.03,
    bevelSegments: options?.bevelSegments ?? 3,
    curveSegments: options?.curveSegments ?? 18,
  });
  // Center extrusion depth, then map shape X -> +Z (front), depth -> X (width)
  geom.translate(0, 0, -width / 2);
  geom.rotateY(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Applies smooth automotive tumblehome (narrowing upper sides along X as Y rises)
 * and nose/tail planform rounding (tapering extreme front/rear width along X).
 */
function sculptBodyGeometry(
  geom: THREE.BufferGeometry,
  params: {
    yBelt?: number;
    yTop?: number;
    topTaperX?: number;
    frontZStart?: number;
    frontZEnd?: number;
    frontTaperX?: number;
    rearZStart?: number;
    rearZEnd?: number;
    rearTaperX?: number;
    roofCrown?: number;
    crownHalfWidth?: number;
  }
): THREE.BufferGeometry {
  const pos = geom.getAttribute("position");
  const arr = pos.array as Float32Array;
  const {
    yBelt = 0.62,
    yTop = 1.22,
    topTaperX = 1.0,
    frontZStart = 1.5,
    frontZEnd = 2.25,
    frontTaperX = 1.0,
    rearZStart = -1.65,
    rearZEnd = -2.25,
    rearTaperX = 1.0,
    roofCrown = 0.0,
    crownHalfWidth = 0.65,
  } = params;

  for (let i = 0; i < arr.length; i += 3) {
    let x = arr[i];
    let y = arr[i + 1];
    const z = arr[i + 2];

    let scaleX = 1.0;

    // Tumblehome narrowing above beltline
    if (y > yBelt && topTaperX < 1.0 && yTop > yBelt) {
      const t = Math.min(1, Math.max(0, (y - yBelt) / (yTop - yBelt)));
      const smooth = t * t * (3 - 2 * t);
      scaleX *= 1.0 - (1.0 - topTaperX) * smooth;
    }

    // Planform front nose curve
    if (z > frontZStart && frontTaperX < 1.0 && frontZEnd > frontZStart) {
      const t = Math.min(1, (z - frontZStart) / (frontZEnd - frontZStart));
      scaleX *= 1.0 - (1.0 - frontTaperX) * (t * t);
    }

    // Planform rear tail curve
    if (z < rearZStart && rearTaperX < 1.0 && rearZEnd < rearZStart) {
      const t = Math.min(1, (rearZStart - z) / (rearZStart - rearZEnd));
      scaleX *= 1.0 - (1.0 - rearTaperX) * (t * t);
    }

    x *= scaleX;

    // Subtle lateral dome crown across top of roof/hood
    if (roofCrown > 0 && y > yBelt) {
      const nx = Math.min(1, Math.abs(x) / crownHalfWidth);
      y += roofCrown * (1 - nx * nx);
    }

    arr[i] = x;
    arr[i + 1] = y;
  }

  pos.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

/** Ensures safe CSS hex color normalization */
function normalizeHex(hex: string, fallback = "#e2e8f0"): string {
  if (!hex) return fallback;
  return hex.startsWith("#") ? hex : `#${hex}`;
}

/** Builds a realistic hollow-bore metallic exhaust tip using LatheGeometry */
function createExhaustTip(outerRadius: number, length: number, material: THREE.Material, innerDarkMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const rIn = outerRadius * 0.78;
  const pts = [
    new THREE.Vector2(rIn, 0),
    new THREE.Vector2(outerRadius, 0),
    new THREE.Vector2(outerRadius, length * 0.85),
    new THREE.Vector2(outerRadius * 0.94, length),
    new THREE.Vector2(rIn * 1.02, length),
    new THREE.Vector2(rIn, length * 0.85),
    new THREE.Vector2(rIn, 0.01),
  ];
  const pipeGeom = new THREE.LatheGeometry(pts, 18);
  pipeGeom.rotateX(-Math.PI / 2); // Open end faces -Z (rear)
  const pipe = new THREE.Mesh(pipeGeom, material);
  g.add(pipe);

  const bore = new THREE.Mesh(new THREE.CircleGeometry(rIn * 0.98, 14), innerDarkMat);
  bore.rotation.y = Math.PI;
  bore.position.z = -length * 0.15;
  g.add(bore);

  return g;
}

/** Builds a curved sculpted side wing mirror */
function createSideMirror(side: 1 | -1, bodyMat: THREE.Material, carbonMat: THREE.Material, glassMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  // Aerodynamic stalk
  const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.032, 0.055), carbonMat);
  stalk.position.set(side * 0.07, 0.02, -0.02);
  stalk.rotation.z = side * 0.25;
  stalk.rotation.y = side * -0.18;
  g.add(stalk);

  // Sculpted mirror cap housing
  const capGeom = new THREE.SphereGeometry(0.078, 14, 10);
  capGeom.scale(1.45, 0.62, 1.05);
  const cap = new THREE.Mesh(capGeom, bodyMat);
  cap.position.set(side * 0.16, 0.055, -0.04);
  cap.rotation.y = side * -0.16;
  cap.castShadow = true;
  g.add(cap);

  // Reflective mirror face (rear facing -Z)
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.05, 10), glassMat);
  face.scale.set(1.6, 0.65, 1);
  face.rotation.y = Math.PI + side * 0.16;
  face.position.set(side * 0.16, 0.055, -0.115);
  g.add(face);

  return g;
}

// ---------------------------------------------------------------------------
// High-Fidelity Multi-Part Wheel, Rim, Rotor & Stationary Brake Caliper
// ---------------------------------------------------------------------------
function buildWheelAssembly(opts: {
  name: "fl" | "fr" | "rl" | "rr";
  side: 1 | -1; // +1 = left (+X), -1 = right (-X)
  radius: number;
  width: number;
  isFront: boolean;
  isTesla: boolean;
  isAI: boolean;
  tireMat: THREE.Material;
  rimMat: THREE.Material;
  rimDarkMat: THREE.Material;
  accentMat: THREE.Material;
  rotorMat: THREE.Material;
  caliperMat: THREE.Material;
  plasmaMat: THREE.Material;
}): THREE.Group {
  const {
    name, side, radius, width, isFront, isTesla, isAI,
    tireMat, rimMat, rimDarkMat, accentMat, rotorMat, caliperMat, plasmaMat
  } = opts;

  const wGroup = new THREE.Group();
  wGroup.name = name;

  const spinGroup = new THREE.Group();
  spinGroup.name = "spin";
  wGroup.add(spinGroup);

  const rimRadius = radius * 0.72;
  const hw = width / 2;

  // 1. Sculpted radial tire with curved sidewalls via LatheGeometry (axis Y, then rotated onto X)
  const tirePts = [
    new THREE.Vector2(rimRadius - 0.008, -hw * 0.90),
    new THREE.Vector2(rimRadius + 0.025, -hw * 0.98),
    new THREE.Vector2(radius * 0.88, -hw),
    new THREE.Vector2(radius * 0.975, -hw * 0.91),
    new THREE.Vector2(radius, -hw * 0.72),
    new THREE.Vector2(radius, hw * 0.72),
    new THREE.Vector2(radius * 0.975, hw * 0.91),
    new THREE.Vector2(radius * 0.88, hw),
    new THREE.Vector2(rimRadius + 0.025, hw * 0.98),
    new THREE.Vector2(rimRadius - 0.008, hw * 0.90),
  ];
  const tireGeom = new THREE.LatheGeometry(tirePts, isAI ? 20 : 28);
  tireGeom.rotateZ(Math.PI / 2); // Align wheel axis along X
  const tireMesh = new THREE.Mesh(tireGeom, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);

  // 2. Inner recessed rim barrel
  const barrelGeom = new THREE.CylinderGeometry(rimRadius, rimRadius * 0.96, width * 0.84, isAI ? 18 : 24, 1, true);
  barrelGeom.rotateZ(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeom, rimDarkMat);
  spinGroup.add(barrel);

  // 3. Outer machined alloy rim lip ring
  const lipGeom = new THREE.TorusGeometry(rimRadius - 0.012, 0.016, 8, isAI ? 20 : 28);
  lipGeom.rotateY(Math.PI / 2);
  const lip = new THREE.Mesh(lipGeom, rimMat);
  lip.position.x = side * (hw * 0.86);
  spinGroup.add(lip);

  // 4. Rim spokes / aero-turbine blades
  const faceX = side * (hw * 0.74);
  if (isTesla) {
    // Futuristic VTOL glowing plasma stator ring + turbine vanes
    const coilGeom = new THREE.TorusGeometry(rimRadius * 0.68, 0.022, 10, 24);
    coilGeom.rotateY(Math.PI / 2);
    const coil = new THREE.Mesh(coilGeom, plasmaMat);
    coil.position.x = faceX;
    spinGroup.add(coil);

    const vaneCount = isAI ? 6 : 10;
    const vaneGeom = new THREE.BoxGeometry(0.028, rimRadius * 0.76, 0.048);
    for (let i = 0; i < vaneCount; i++) {
      const ang = (i / vaneCount) * Math.PI * 2;
      const vane = new THREE.Mesh(vaneGeom, rimDarkMat);
      vane.position.set(
        faceX * 0.86,
        Math.cos(ang) * rimRadius * 0.44,
        Math.sin(ang) * rimRadius * 0.44
      );
      vane.rotation.x = ang;
      vane.rotation.y = 0.25 * side;
      spinGroup.add(vane);
    }

    // Glowing inner plasma hub disk
    const hubDisk = new THREE.Mesh(
      new THREE.CylinderGeometry(rimRadius * 0.34, rimRadius * 0.34, 0.04, 18),
      rimMat
    );
    hubDisk.rotation.z = Math.PI / 2;
    hubDisk.position.x = faceX * 0.94;
    spinGroup.add(hubDisk);
  } else {
    // Classic motorsport twin-5 / Y-spoke forged alloy wheel
    const spokePairs = 5;
    const spokeGeom = new THREE.BoxGeometry(0.028, rimRadius * 0.88, 0.026);
    for (let i = 0; i < spokePairs; i++) {
      const baseAngle = (i / spokePairs) * Math.PI * 2;
      for (const sOffset of [-0.14, 0.14]) {
        const ang = baseAngle + sOffset;
        const spoke = new THREE.Mesh(spokeGeom, rimMat);
        const rMid = rimRadius * 0.52;
        spoke.position.set(
          faceX - side * 0.015,
          Math.cos(ang) * rMid,
          Math.sin(ang) * rMid
        );
        spoke.rotation.x = ang;
        // Slight outward concave dish toward the rim lip
        spoke.rotation.z = side * (sOffset === 0 ? 0 : 0.12);
        spinGroup.add(spoke);
      }
    }

    // Center hub boss
    const hubGeom = new THREE.CylinderGeometry(0.068, 0.082, 0.08, 16);
    hubGeom.rotateZ(Math.PI / 2);
    const hub = new THREE.Mesh(hubGeom, rimDarkMat);
    hub.position.x = faceX - side * 0.025;
    spinGroup.add(hub);

    // Anodized center-lock race nut
    const lockNutGeom = new THREE.CylinderGeometry(0.036, 0.042, 0.045, 6);
    lockNutGeom.rotateZ(Math.PI / 2);
    const lockNut = new THREE.Mesh(lockNutGeom, accentMat);
    lockNut.position.x = faceX + side * 0.02;
    spinGroup.add(lockNut);
  }

  // 5. Cross-drilled carbon-ceramic brake rotor (spins with wheel)
  const rotorR = rimRadius * 0.78;
  const rotorGeom = new THREE.CylinderGeometry(rotorR, rotorR, 0.028, isAI ? 16 : 24);
  rotorGeom.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeom, rotorMat);
  rotor.position.x = side * (hw * 0.34);
  spinGroup.add(rotor);

  // 6. Stationary 6-piston painted brake caliper (mounted on knuckle wGroup, outside spinGroup!)
  if (!isAI && !isTesla) {
    const caliperGeom = new THREE.BoxGeometry(0.078, 0.17, 0.092);
    const caliper = new THREE.Mesh(caliperGeom, caliperMat);
    // Front calipers mount toward rear of hub; rear calipers mount toward front (authentic weight balance)
    const zOffset = isFront ? -rotorR * 0.78 : rotorR * 0.78;
    caliper.position.set(side * (hw * 0.36), 0.04, zOffset);
    caliper.rotation.x = isFront ? -0.22 : 0.22;
    wGroup.add(caliper);
  }

  return wGroup;
}

// ---------------------------------------------------------------------------
// Per-Model Silhouette Specifications
// ---------------------------------------------------------------------------
type ModelVariant = "porsche" | "ferrari" | "mclaren" | "valkyrie" | "koenigsegg" | "tesla" | "solar";

function getModelVariant(car: Car): ModelVariant {
  if (car.isSolarCar || car.id.startsWith("solar_") || car.propulsionType === "solar_electric") return "solar";
  if (car.isFlyingCar || car.id === "tesla_flying_roadster" || car.brand === "Tesla") return "tesla";
  if (car.id.includes("ferrari") || car.brand === "Ferrari") return "ferrari";
  if (car.id.includes("mclaren") || car.brand === "McLaren") return "mclaren";
  if (car.id.includes("valkyrie") || car.brand === "Aston Martin") return "valkyrie";
  if (car.id.includes("koenigsegg") || car.brand === "Koenigsegg") return "koenigsegg";
  return "porsche";
}

let cachedSolarCellTexture: THREE.CanvasTexture | null = null;
function getSolarCellTexture(): THREE.CanvasTexture {
  if (cachedSolarCellTexture) return cachedSolarCellTexture;
  const W = 512;
  const H = 512;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#08142b";
  ctx.fillRect(0, 0, W, H);

  const cols = 8;
  const rows = 14;
  const cw = W / cols;
  const ch = H / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const shade = 12 + ((r * 7 + c * 13) % 10);
      const grad = ctx.createLinearGradient(c * cw, r * ch, (c + 1) * cw, (r + 1) * ch);
      grad.addColorStop(0, `rgb(${shade}, ${36 + (c % 3) * 8}, ${96 + (r % 4) * 12})`);
      grad.addColorStop(0.5, `rgb(${shade + 8}, ${52 + ((r + c) % 3) * 10}, ${134 + ((r + c) % 4) * 10})`);
      grad.addColorStop(1, `rgb(${shade}, ${34 + (r % 3) * 7}, ${88 + (c % 4) * 10})`);
      ctx.fillStyle = grad;
      ctx.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);

      // Fine silver horizontal busbars
      ctx.strokeStyle = "rgba(186, 230, 253, 0.32)";
      ctx.lineWidth = 1;
      for (let b = 1; b <= 3; b++) {
        const y = r * ch + (ch / 4) * b;
        ctx.beginPath();
        ctx.moveTo(c * cw + 2, y);
        ctx.lineTo((c + 1) * cw - 2, y);
        ctx.stroke();
      }
    }
  }

  // Subtle chamfered corner cell separators
  ctx.strokeStyle = "rgba(226, 232, 240, 0.55)";
  ctx.lineWidth = 2;
  for (let c = 0; c <= cols; c++) {
    ctx.beginPath();
    ctx.moveTo(c * cw, 0);
    ctx.lineTo(c * cw, H);
    ctx.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * ch);
    ctx.lineTo(W, r * ch);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  cachedSolarCellTexture = tex;
  return tex;
}

function createCoreBodyShape(variant: ModelVariant): THREE.Shape {
  const s = new THREE.Shape();
  // Coordinates: x = Z along car (+front, -rear), y = height from ground (y=0)
  if (variant === "porsche") {
    // Iconic Porsche 911 GT3 RS: low rounded hood, upright windscreen, sweeping fastback roof into wide rear deck
    s.moveTo(-2.12, 0.22);
    s.lineTo(2.05, 0.19);
    s.quadraticCurveTo(2.22, 0.25, 2.20, 0.42);
    s.bezierCurveTo(2.14, 0.62, 1.85, 0.72, 1.48, 0.76); // Hood line
    s.quadraticCurveTo(1.12, 0.79, 0.90, 0.80); // Cowl base
    s.lineTo(0.24, 1.18); // Sloped windshield
    s.bezierCurveTo(-0.08, 1.26, -0.58, 1.25, -1.06, 1.04); // Iconic 911 sloping fastback
    s.bezierCurveTo(-1.42, 0.90, -1.78, 0.86, -2.08, 0.80); // Rear engine deck
    s.quadraticCurveTo(-2.18, 0.72, -2.18, 0.48); // Tail fascia
    s.lineTo(-2.12, 0.22);
  } else if (variant === "ferrari") {
    // Ferrari LaFerrari: extreme low F1 nose, steep sweeping glass dome, low muscular rear haunch deck
    s.moveTo(-2.16, 0.20);
    s.lineTo(2.16, 0.16);
    s.quadraticCurveTo(2.28, 0.22, 2.22, 0.36);
    s.bezierCurveTo(2.02, 0.56, 1.62, 0.66, 1.18, 0.70);
    s.lineTo(0.84, 0.72);
    s.lineTo(0.18, 1.08);
    s.bezierCurveTo(-0.18, 1.16, -0.60, 1.14, -0.96, 0.94);
    s.bezierCurveTo(-1.26, 0.82, -1.68, 0.80, -2.10, 0.74);
    s.quadraticCurveTo(-2.22, 0.64, -2.20, 0.42);
    s.lineTo(-2.16, 0.20);
  } else if (variant === "mclaren") {
    // McLaren P1 GTR: swooping teardrop nose & cockpit canopy, sculpted rear clam
    s.moveTo(-2.16, 0.18);
    s.lineTo(2.12, 0.16);
    s.quadraticCurveTo(2.28, 0.22, 2.20, 0.38);
    s.bezierCurveTo(1.96, 0.60, 1.54, 0.68, 1.14, 0.72);
    s.lineTo(0.86, 0.74);
    s.lineTo(0.20, 1.10);
    s.bezierCurveTo(-0.12, 1.20, -0.58, 1.18, -1.04, 0.92);
    s.bezierCurveTo(-1.42, 0.78, -1.78, 0.76, -2.14, 0.68);
    s.quadraticCurveTo(-2.24, 0.56, -2.20, 0.36);
    s.lineTo(-2.16, 0.18);
  } else if (variant === "valkyrie") {
    // Aston Martin Valkyrie AMR Pro: ultra-low sculpted LMP/Newey wedge with razor nose and teardrop pod
    s.moveTo(-2.22, 0.18);
    s.lineTo(2.22, 0.16);
    s.quadraticCurveTo(2.34, 0.22, 2.26, 0.34);
    s.bezierCurveTo(1.98, 0.52, 1.50, 0.62, 1.00, 0.66);
    s.lineTo(0.32, 1.04);
    s.bezierCurveTo(-0.08, 1.12, -0.52, 1.10, -0.94, 0.88);
    s.bezierCurveTo(-1.32, 0.72, -1.74, 0.70, -2.18, 0.64);
    s.quadraticCurveTo(-2.28, 0.52, -2.24, 0.32);
    s.lineTo(-2.22, 0.18);
  } else if (variant === "koenigsegg") {
    // Koenigsegg Jesko Absolut: elongated low-drag streamliner tail & bubble fighter-jet canopy
    s.moveTo(-2.30, 0.20);
    s.lineTo(2.14, 0.17);
    s.quadraticCurveTo(2.28, 0.24, 2.20, 0.40);
    s.bezierCurveTo(1.94, 0.62, 1.48, 0.70, 1.04, 0.73);
    s.lineTo(0.34, 1.14);
    s.bezierCurveTo(-0.02, 1.22, -0.44, 1.20, -0.88, 0.98);
    s.bezierCurveTo(-1.35, 0.82, -1.85, 0.76, -2.28, 0.66);
    s.quadraticCurveTo(-2.36, 0.52, -2.32, 0.32);
    s.lineTo(-2.30, 0.20);
  } else {
    // Tesla Cyber Roadster VTOL: sleek futuristic hyper-roadster with smooth teardrop canopy & high wedge tail
    s.moveTo(-2.20, 0.22);
    s.lineTo(2.14, 0.18);
    s.quadraticCurveTo(2.28, 0.25, 2.24, 0.44);
    s.bezierCurveTo(2.02, 0.64, 1.56, 0.72, 1.06, 0.76);
    s.lineTo(0.28, 1.18);
    s.bezierCurveTo(-0.14, 1.26, -0.68, 1.24, -1.16, 1.02);
    s.bezierCurveTo(-1.58, 0.88, -1.94, 0.84, -2.18, 0.78);
    s.quadraticCurveTo(-2.26, 0.64, -2.24, 0.40);
    s.lineTo(-2.20, 0.22);
  }
  return s;
}

/**
 * Outer side flank fender profile WITH real circular wheel-well arch cutouts!
 * Mounted outside the central monocoque on both left (+X) and right (-X) sides.
 */
function createSideFenderShape(
  variant: ModelVariant,
  zFront: number,
  yFront: number,
  rFrontArch: number,
  zRear: number,
  yRear: number,
  rRearArch: number
): THREE.Shape {
  const s = new THREE.Shape();
  const zNose = variant === "valkyrie" ? 2.18 : 2.10;
  const zTail = variant === "koenigsegg" ? -2.24 : -2.10;
  const beltFront = variant === "porsche" ? 0.76 : 0.73;
  const beltMid = variant === "porsche" ? 0.75 : 0.72;
  const beltRear = variant === "porsche" ? 0.84 : variant === "tesla" ? 0.83 : 0.80;

  // Start at rear bottom behind rear wheel
  s.moveTo(zTail, 0.24);
  s.lineTo(zRear - rRearArch, 0.22);
  // Rear wheel arch cutout (clockwise upward arc from rear edge over top to front edge)
  s.absarc(zRear, yRear, rRearArch, Math.PI + 0.34, -0.34, true);
  // Lower rocker / sill between wheels
  s.lineTo(zFront - rFrontArch, 0.17);
  // Front wheel arch cutout
  s.absarc(zFront, yFront, rFrontArch, Math.PI + 0.36, -0.40, true);
  // Front bumper lower chin
  s.lineTo(zNose, 0.18);
  // Front bumper vertical nose sweep
  s.quadraticCurveTo(zNose + 0.10, 0.34, zNose - 0.04, 0.50);
  // Top edge of front fender arching smoothly over front wheel arch with clean margin
  s.bezierCurveTo(zFront + 0.44, beltFront + 0.10, zFront - 0.24, beltFront + 0.12, zFront - 0.62, beltMid);
  // Door shoulder / side beltline
  s.lineTo(zRear + 0.66, beltMid + 0.02);
  // Muscular rear haunch swelling cleanly over rear wheel arch
  s.bezierCurveTo(zRear + 0.34, beltRear + 0.10, zRear - 0.36, beltRear + 0.08, zTail, beltRear - 0.08);
  // Rear bumper vertical edge
  s.quadraticCurveTo(zTail - 0.08, 0.52, zTail, 0.24);

  return s;
}

// ---------------------------------------------------------------------------
// Main Shared Builder Function
// ---------------------------------------------------------------------------
export function buildCarModel(car: Car, options: CarBuildOptions = {}): BuiltCarModel {
  const isAI = options.isAI ?? false;
  const variant = getModelVariant(car);
  const isTesla = variant === "tesla";
  const aeroLevel = options.aeroLevelOverride ?? car.upgrades?.aerodynamics ?? 0;

  const paintHex = normalizeHex(options.colorOverride ?? car.color, "#e2e8f0");
  const accentHex = normalizeHex(options.accentOverride ?? car.accentColor, isTesla ? "#00f0ff" : "#ef4444");

  const textures = getSharedCarTextures();

  // Track per-instance disposables
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // PBR Material Library
  const bodyColor = new THREE.Color(paintHex);
  const isDarkPaint = bodyColor.r + bodyColor.g + bodyColor.b < 0.45;

  const bodyMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: bodyColor,
      metalness: isTesla ? 0.85 : isDarkPaint ? 0.72 : 0.62,
      roughness: isTesla ? 0.16 : 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.4,
    })
  );

  const accentMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(accentHex),
      metalness: 0.5,
      roughness: 0.24,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    })
  );

  const carbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#1b1f26",
      map: textures.carbonAlbedo,
      roughnessMap: textures.carbonRoughness,
      metalness: 0.42,
      roughness: 0.48,
      envMapIntensity: 1.1,
    })
  );

  const wheelWellMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#0b0d10",
      roughness: 0.95,
      metalness: 0.0,
    })
  );

  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: isTesla ? "#061626" : "#0b1220",
      metalness: 0.15,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      transparent: true,
      opacity: isAI ? 0.86 : 0.70,
      envMapIntensity: 1.65,
    })
  );

  const interiorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#16181c",
      roughness: 0.88,
      metalness: 0.05,
    })
  );

  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#181a1f",
      bumpMap: textures.tireTreadBump,
      bumpScale: 0.012,
      roughness: 0.88,
      metalness: 0.04,
    })
  );

  const rimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: variant === "koenigsegg" ? "#d4af37" : variant === "ferrari" ? "#d5dbe3" : "#c8d0da",
      metalness: 0.95,
      roughness: 0.18,
      envMapIntensity: 1.35,
    })
  );

  const rimDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#232830",
      metalness: 0.85,
      roughness: 0.34,
    })
  );

  const rotorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#b0b7c2",
      map: textures.brakeRotorMap,
      metalness: 0.85,
      roughness: 0.32,
    })
  );

  const caliperMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(accentHex),
      metalness: 0.35,
      roughness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
    })
  );

  const exhaustMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#b8c0cc",
      metalness: 0.96,
      roughness: 0.18,
      envMapIntensity: 1.4,
    })
  );

  const headLightMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: isTesla ? "#e0f6ff" : "#f8fafc",
    })
  );

  const tailLightMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: "#e61919",
    })
  );

  const plasmaMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: "#00f0ff",
    })
  );

  const plumeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: "#00f0ff",
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    })
  );

  // Root Assembly
  const group = new THREE.Group();
  const brakeLightMeshes: THREE.Mesh[] = [];
  const wheelAssemblies: THREE.Group[] = [];
  const thrusterPlumes: THREE.Mesh[] = [];
  const canardWings: THREE.Mesh[] = [];
  let hoverAura: THREE.Mesh | null = null;

  // Dedicated World Solar Challenge catamaran / bullet-wing model
  if (variant === "solar") {
    const solarTex = getSolarCellTexture();
    const solarDeckMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        map: solarTex,
        color: "#ffffff",
        metalness: 0.35,
        roughness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.5,
      })
    );

    const hullBodyMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(paintHex),
        metalness: 0.32,
        roughness: 0.22,
        clearcoat: 0.95,
        clearcoatRoughness: 0.06,
      })
    );

    // Wide ultra-flat airfoil deck profile (top-down silhouette extruded gently)
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 2.48); // sleek nose tip (+Z mapped below)
    wingShape.bezierCurveTo(0.88, 2.42, 1.04, 1.72, 1.04, 0.95);
    wingShape.lineTo(1.02, -1.65);
    wingShape.bezierCurveTo(1.00, -2.26, 0.72, -2.50, 0, -2.52);
    wingShape.bezierCurveTo(-0.72, -2.50, -1.00, -2.26, -1.02, -1.65);
    wingShape.lineTo(-1.04, 0.95);
    wingShape.bezierCurveTo(-1.04, 1.72, -0.88, 2.42, 0, 2.48);

    const deckGeom = trackGeom(
      new THREE.ExtrudeGeometry(wingShape, {
        depth: 0.22,
        bevelEnabled: true,
        bevelSegments: 4,
        steps: 1,
        bevelSize: 0.07,
        bevelThickness: 0.06,
      })
    );
    deckGeom.rotateX(Math.PI / 2); // Lie flat along XZ with nose pointing +Z
    const mainDeck = new THREE.Mesh(deckGeom, hullBodyMat);
    mainDeck.position.set(0, 0.50, 0);
    mainDeck.castShadow = true;
    mainDeck.receiveShadow = true;
    group.add(mainDeck);

    // Recessed glossy photovoltaic monocrystalline solar array sheet across the top deck
    const arrayGeom = trackGeom(new THREE.PlaneGeometry(1.78, 4.30));
    const arrayMesh = new THREE.Mesh(arrayGeom, solarDeckMat);
    arrayMesh.rotation.x = -Math.PI / 2;
    arrayMesh.position.set(0, 0.568, -0.02);
    arrayMesh.receiveShadow = true;
    group.add(arrayMesh);

    // Metallic accent pinstripe flanking the solar array
    const stripeGeom = trackGeom(new THREE.BoxGeometry(0.045, 0.03, 4.25));
    for (const side of [-1, 1]) {
      const stripe = new THREE.Mesh(stripeGeom, accentMat);
      stripe.position.set(side * 0.92, 0.555, -0.02);
      group.add(stripe);
    }

    // Offset teardrop fighter-jet driver canopy bubble (signature Nuna / WSC layout!)
    const canopyOuterGeom = trackGeom(new THREE.SphereGeometry(0.36, 24, 18));
    canopyOuterGeom.scale(0.92, 0.92, 2.85);
    const canopy = new THREE.Mesh(canopyOuterGeom, glassMat);
    canopy.position.set(0.34, 0.72, 0.16);
    canopy.castShadow = true;
    group.add(canopy);

    // Sculpted rear fairing tapering out of the driver pod
    const fairingGeom = trackGeom(new THREE.ConeGeometry(0.32, 1.85, 16));
    fairingGeom.rotateX(-Math.PI / 2);
    fairingGeom.scale(0.88, 0.76, 1.0);
    const fairing = new THREE.Mesh(fairingGeom, hullBodyMat);
    fairing.position.set(0.34, 0.68, -1.25);
    fairing.castShadow = true;
    group.add(fairing);

    // Shark-fin yaw stabilizer along the rear spine (trails toward -Z after rotateY(+90deg))
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(1.35, 0);
    finShape.quadraticCurveTo(1.42, 0.28, 1.18, 0.34);
    finShape.lineTo(0, 0.04);
    const finGeom = trackGeom(new THREE.ExtrudeGeometry(finShape, { depth: 0.04, bevelEnabled: false }));
    finGeom.rotateY(Math.PI / 2);
    const fin = new THREE.Mesh(finGeom, accentMat);
    fin.position.set(0.32, 0.70, -0.68);
    group.add(fin);

    // Aerodynamic wheel-spat fairings (4 streamlined pods hugging low-resistance solar wheels)
    const spatGeom = trackGeom(new THREE.SphereGeometry(0.36, 18, 14));
    spatGeom.scale(0.55, 0.76, 2.15);
    const solarWheelDefs: Array<{ name: "fl" | "fr" | "rl" | "rr"; x: number; z: number; side: 1 | -1; isFront: boolean }> = [
      { name: "fl", x: 0.80, z: 1.48, side: 1, isFront: true },
      { name: "fr", x: -0.80, z: 1.48, side: -1, isFront: true },
      { name: "rl", x: 0.78, z: -1.48, side: 1, isFront: false },
      { name: "rr", x: -0.78, z: -1.48, side: -1, isFront: false },
    ];
    for (const def of solarWheelDefs) {
      const spat = new THREE.Mesh(spatGeom, hullBodyMat);
      spat.position.set(def.x, 0.31, def.z);
      spat.castShadow = true;
      group.add(spat);

      const wGroup = buildWheelAssembly({
        name: def.name,
        side: def.side,
        radius: 0.28,
        width: 0.14,
        isFront: def.isFront,
        isTesla: false,
        isAI,
        tireMat,
        rimMat,
        rimDarkMat,
        accentMat,
        rotorMat,
        caliperMat,
        plasmaMat,
      });
      wGroup.position.set(def.x, 0.28, def.z);
      group.add(wGroup);
      wheelAssemblies.push(wGroup);
    }

    // Minimalist LED DRL light blade & rear brake light bar
    const drlGeom = trackGeom(new THREE.BoxGeometry(0.46, 0.045, 0.08));
    for (const side of [-1, 1]) {
      const hl = new THREE.Mesh(drlGeom, headLightMat);
      hl.position.set(side * 0.50, 0.44, 2.40);
      group.add(hl);
    }
    const tailGeom = trackGeom(new THREE.BoxGeometry(0.84, 0.055, 0.08));
    const tailBar = new THREE.Mesh(tailGeom, tailLightMat);
    tailBar.position.set(0, 0.46, -2.50);
    group.add(tailBar);
    brakeLightMeshes.push(tailBar);

    // Soft radial contact shadow
    const shadowPlate = new THREE.Mesh(
      trackGeom(new THREE.PlaneGeometry(2.75, 5.55)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: textures.contactShadow,
          transparent: true,
          opacity: 0.68,
          depthWrite: false,
        })
      )
    );
    shadowPlate.rotation.x = -Math.PI / 2;
    shadowPlate.position.y = 0.012;
    group.add(shadowPlate);

    return {
      group,
      wheelAssemblies,
      brakeLightMeshes,
      thrusterPlumes,
      hoverAura,
      shadowPlate,
      canardWings,
      dispose: () => {
        geometries.forEach((g) => g.dispose());
        materials.forEach((m) => m.dispose());
      },
    };
  }

  // Staggered Supercar Stance Coordinates
  const zFront = 1.34;
  const zRear = -1.32;
  const rFront = 0.35;
  const rRear = 0.365;
  const xFront = variant === "valkyrie" ? 0.86 : 0.88;
  const xRear = variant === "porsche" ? 0.92 : 0.90;
  const wFront = 0.285;
  const wRear = 0.335;

  // -------------------------------------------------------------------------
  // 1. Central Sculpted Monocoque Body Shell (fits cleanly between the wheels)
  // -------------------------------------------------------------------------
  const coreShape = createCoreBodyShape(variant);
  const coreWidth = variant === "valkyrie" ? 1.18 : 1.36;
  const coreGeom = trackGeom(
    extrudeProfileX(coreShape, coreWidth, {
      bevelThickness: 0.09,
      bevelSize: 0.04,
      bevelSegments: isAI ? 2 : 4,
      curveSegments: isAI ? 12 : 22,
    })
  );
  sculptBodyGeometry(coreGeom, {
    yBelt: 0.66,
    yTop: 1.24,
    topTaperX: variant === "valkyrie" ? 0.64 : variant === "porsche" ? 0.78 : 0.70,
    frontZStart: 1.38,
    frontZEnd: 2.26,
    frontTaperX: 0.72,
    rearZStart: -1.48,
    rearZEnd: -2.26,
    rearTaperX: variant === "koenigsegg" ? 0.68 : 0.82,
    roofCrown: 0.035,
    crownHalfWidth: 0.68,
  });

  const coreMesh = new THREE.Mesh(coreGeom, bodyMat);
  coreMesh.castShadow = true;
  coreMesh.receiveShadow = true;
  group.add(coreMesh);

  // -------------------------------------------------------------------------
  // 2. Sculpted Left & Right Side Fender Pods WITH Real Wheel Arch Cutouts
  // -------------------------------------------------------------------------
  const fenderShape = createSideFenderShape(
    variant,
    zFront,
    rFront,
    rFront + 0.06,
    zRear,
    rRear,
    rRear + 0.06
  );
  const fenderDepth = variant === "valkyrie" ? 0.24 : 0.31;
  const fenderGeom = trackGeom(
    extrudeProfileX(fenderShape, fenderDepth, {
      bevelThickness: 0.055,
      bevelSize: 0.025,
      bevelSegments: isAI ? 2 : 3,
      curveSegments: isAI ? 12 : 20,
    })
  );

  // Left & Right fender flares
  const fenderOffsetX = variant === "valkyrie" ? 0.84 : variant === "porsche" ? 0.84 : 0.82;
  for (const side of [1, -1] as const) {
    const fMesh = new THREE.Mesh(fenderGeom, bodyMat);
    fMesh.position.x = side * fenderOffsetX;
    fMesh.castShadow = true;
    fMesh.receiveShadow = true;
    group.add(fMesh);

    // Dark recessed wheel well inner tubs wrapping over the top (+Y) of each wheel
    for (const [zW, rW, widthW, xW] of [[zFront, rFront, wFront, xFront], [zRear, rRear, wRear, xRear]] as const) {
      const linerGeom = trackGeom(
        new THREE.CylinderGeometry(rW + 0.052, rW + 0.052, widthW + 0.08, 16, 1, true, 0, Math.PI)
      );
      linerGeom.rotateZ(Math.PI / 2);
      const liner = new THREE.Mesh(linerGeom, wheelWellMat);
      liner.position.set(side * (xW - 0.02), rW, zW);
      group.add(liner);

      const backWallGeom = trackGeom(new THREE.CircleGeometry(rW + 0.05, 16));
      backWallGeom.rotateY(side * (Math.PI / 2));
      const backWall = new THREE.Mesh(backWallGeom, wheelWellMat);
      backWall.position.set(side * 0.68, rW, zW);
      group.add(backWall);
    }

    // Recessed dark side air intake behind the door
    const intakeH = variant === "ferrari" || variant === "mclaren" ? 0.24 : 0.16;
    const intake = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.06, intakeH, 0.42)),
      wheelWellMat
    );
    intake.position.set(side * (fenderOffsetX + 0.14), 0.48, -0.58);
    intake.rotation.y = side * 0.08;
    group.add(intake);

    // Carbon intake louver fin
    const intakeFin = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.08, 0.02, 0.36)),
      carbonMat
    );
    intakeFin.position.set(side * (fenderOffsetX + 0.15), 0.50, -0.56);
    group.add(intakeFin);

    // Carbon side skirt aero blade connecting front & rear arches
    const skirt = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.24, 0.045, 1.80)),
      carbonMat
    );
    skirt.position.set(side * (fenderOffsetX + 0.07), 0.145, 0.02);
    skirt.castShadow = true;
    group.add(skirt);

    // Accent pinstripe along side skirt edge
    if (!isAI) {
      const stripe = new THREE.Mesh(
        trackGeom(new THREE.BoxGeometry(0.015, 0.018, 1.72)),
        accentMat
      );
      stripe.position.set(side * (fenderOffsetX + 0.19), 0.155, 0.02);
      group.add(stripe);
    }

    // Side wing mirrors on aerodynamic stalks
    if (!isAI) {
      const mirror = createSideMirror(side, bodyMat, carbonMat, glassMat);
      mirror.position.set(side * (variant === "valkyrie" ? 0.70 : 0.80), 0.75, 0.58);
      group.add(mirror);
    }
  }

  // -------------------------------------------------------------------------
  // 3. Sculpted Greenhouse Glasshouse Canopy + Visible Cockpit Interior
  // -------------------------------------------------------------------------
  const canopyShape = new THREE.Shape();
  if (variant === "porsche") {
    canopyShape.moveTo(-1.02, 0.78);
    canopyShape.lineTo(0.94, 0.78);
    canopyShape.lineTo(0.24, 1.22);
    canopyShape.bezierCurveTo(-0.08, 1.28, -0.56, 1.26, -1.02, 0.98);
    canopyShape.lineTo(-1.02, 0.78);
  } else if (variant === "koenigsegg") {
    canopyShape.moveTo(-0.88, 0.74);
    canopyShape.lineTo(1.06, 0.72);
    canopyShape.lineTo(0.32, 1.18);
    canopyShape.bezierCurveTo(-0.06, 1.24, -0.46, 1.22, -0.88, 0.92);
    canopyShape.lineTo(-0.88, 0.74);
  } else if (variant === "tesla") {
    canopyShape.moveTo(-1.12, 0.75);
    canopyShape.lineTo(1.04, 0.74);
    canopyShape.lineTo(0.26, 1.22);
    canopyShape.bezierCurveTo(-0.14, 1.29, -0.64, 1.27, -1.12, 0.98);
    canopyShape.lineTo(-1.12, 0.75);
  } else {
    canopyShape.moveTo(-0.90, 0.72);
    canopyShape.lineTo(0.96, 0.70);
    canopyShape.lineTo(0.22, 1.14);
    canopyShape.bezierCurveTo(-0.16, 1.20, -0.54, 1.18, -0.90, 0.90);
    canopyShape.lineTo(-0.90, 0.72);
  }

  const canopyWidth = variant === "valkyrie" ? 1.06 : 1.26;
  const canopyGeom = trackGeom(
    extrudeProfileX(canopyShape, canopyWidth, {
      bevelThickness: 0.05,
      bevelSize: 0.02,
      bevelSegments: isAI ? 2 : 3,
      curveSegments: 16,
    })
  );
  sculptBodyGeometry(canopyGeom, {
    yBelt: 0.76,
    yTop: 1.24,
    topTaperX: variant === "koenigsegg" ? 0.74 : 0.78,
    frontZStart: 0.45,
    frontZEnd: 1.08,
    frontTaperX: 0.78,
    rearZStart: -0.55,
    rearZEnd: -1.14,
    rearTaperX: 0.72,
    roofCrown: 0.04,
    crownHalfWidth: 0.56,
  });

  const canopyMesh = new THREE.Mesh(canopyGeom, glassMat);
  canopyMesh.castShadow = true;
  canopyMesh.receiveShadow = true;
  group.add(canopyMesh);

  // Subtle body-colored / carbon roof cap panel over center of canopy (not full wrap glass)
  if (variant !== "tesla" && variant !== "koenigsegg") {
    const roofCap = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(canopyWidth * 0.70, 0.04, 0.62)),
      variant === "porsche" || variant === "mclaren" ? carbonMat : bodyMat
    );
    roofCap.position.set(0, variant === "porsche" ? 1.26 : 1.17, -0.22);
    roofCap.castShadow = true;
    group.add(roofCap);
  }

  // Visible interior cockpit details (bucket seats, dashboard, steering wheel)
  if (!isAI) {
    const dash = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(1.06, 0.22, 0.34)), interiorMat);
    dash.position.set(0, 0.76, 0.34);
    group.add(dash);

    for (const sSide of [-0.28, 0.28]) {
      const seatBack = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.32, 0.44, 0.12)), interiorMat);
      seatBack.position.set(sSide, 0.74, -0.34);
      seatBack.rotation.x = -0.28;
      group.add(seatBack);

      const headrest = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.18, 0.14, 0.10)), accentMat);
      headrest.position.set(sSide, 0.96, -0.41);
      group.add(headrest);
    }

    // Steering wheel rim on left seat
    const sWheel = new THREE.Mesh(
      trackGeom(new THREE.TorusGeometry(0.125, 0.018, 8, 16)),
      carbonMat
    );
    sWheel.position.set(0.28, 0.82, 0.16);
    sWheel.rotation.x = -0.35;
    group.add(sWheel);
  }

  // -------------------------------------------------------------------------
  // 4. Front Aero Splitter, Grille Intakes & Canards
  // -------------------------------------------------------------------------
  const frontSplitter = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(1.88, 0.036, 0.42)),
    carbonMat
  );
  frontSplitter.position.set(0, 0.145, 2.08);
  frontSplitter.castShadow = true;
  frontSplitter.receiveShadow = true;
  group.add(frontSplitter);

  // Subtle accent lip along splitter leading edge
  const splitterLip = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(1.84, 0.014, 0.04)),
    accentMat
  );
  splitterLip.position.set(0, 0.148, 2.28);
  group.add(splitterLip);

  // Front radiator grille intake recess
  const frontGrille = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(1.26, 0.16, 0.10)),
    wheelWellMat
  );
  frontGrille.position.set(0, 0.28, 2.21);
  group.add(frontGrille);

  // Corner dive planes / aero canards
  if (!isAI && !isTesla) {
    const canardGeom = trackGeom(new THREE.BoxGeometry(0.14, 0.018, 0.22));
    for (const side of [1, -1] as const) {
      const cn = new THREE.Mesh(canardGeom, carbonMat);
      cn.position.set(side * 0.96, 0.30, 1.98);
      cn.rotation.z = side * 0.26;
      cn.rotation.y = side * -0.18;
      group.add(cn);
    }
  }

  // Hood racing accent stripe / center aero vent
  if (variant === "porsche") {
    const hoodVent = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.64, 0.025, 0.44)),
      carbonMat
    );
    hoodVent.position.set(0, 0.72, 1.46);
    hoodVent.rotation.x = 0.14;
    group.add(hoodVent);
  } else if (variant === "mclaren" || variant === "valkyrie") {
    // Roof air snorkel scoop feeding engine bay
    const scoop = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.24, 0.14, 0.44)),
      carbonMat
    );
    scoop.position.set(0, 1.24, -0.32);
    scoop.castShadow = true;
    group.add(scoop);
  }

  // -------------------------------------------------------------------------
  // 5. Rear Diffuser, Exhausts & Model-Specific Aero Wing / Stabilizer Fins
  // -------------------------------------------------------------------------
  const rearDiffuser = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(1.70, 0.22, 0.32)),
    carbonMat
  );
  rearDiffuser.position.set(0, 0.24, -2.08);
  group.add(rearDiffuser);

  // Vertical diffuser strake fins
  const finGeom = trackGeom(new THREE.BoxGeometry(0.024, 0.20, 0.26));
  for (const fx of [-0.62, -0.32, 0, 0.32, 0.62]) {
    const fin = new THREE.Mesh(finGeom, carbonMat);
    fin.position.set(fx, 0.23, -2.14);
    group.add(fin);
  }

  // Exhaust tips or SpaceX rocket thrusters
  if (isTesla) {
    // SpaceX Sub-Orbital Cold Gas Rocket Thruster Package
    const rocketHousing = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(0.76, 0.28, 0.32)),
      carbonMat
    );
    rocketHousing.position.set(0, 0.38, -2.14);
    group.add(rocketHousing);

    // Sculpted Laval Rocket Bell Nozzles via LatheGeometry
    const bellPts = [
      new THREE.Vector2(0.055, 0),
      new THREE.Vector2(0.068, 0.08),
      new THREE.Vector2(0.048, 0.14), // Throat pinch
      new THREE.Vector2(0.085, 0.26), // Expansion bell
      new THREE.Vector2(0.095, 0.30),
    ];
    const bellGeom = trackGeom(new THREE.LatheGeometry(bellPts, 18));
    bellGeom.rotateX(-Math.PI / 2);

    const plumeGeom = trackGeom(new THREE.ConeGeometry(0.092, 0.72, 12));
    plumeGeom.rotateX(-Math.PI / 2);

    for (const nx of [-0.20, 0.20]) {
      const nozzle = new THREE.Mesh(bellGeom, exhaustMetalMat);
      nozzle.position.set(nx, 0.38, -2.14);
      group.add(nozzle);

      const bore = new THREE.Mesh(trackGeom(new THREE.CircleGeometry(0.065, 14)), plasmaMat);
      bore.rotation.y = Math.PI;
      bore.position.set(nx, 0.38, -2.41);
      group.add(bore);

      const plume = new THREE.Mesh(plumeGeom, plumeMat);
      plume.position.set(nx, 0.38, -2.76);
      group.add(plume);
      thrusterPlumes.push(plume);
    }

    // Retractable side delta canard wings (deploy cleanly during VTOL flight)
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.lineTo(0.46, -0.34);
    wingShape.lineTo(0.46, -0.66);
    wingShape.lineTo(0, -0.86);
    wingShape.closePath();
    const wingGeom = trackGeom(
      new THREE.ExtrudeGeometry(wingShape, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 })
    );
    wingGeom.rotateX(Math.PI / 2);

    for (const side of [1, -1] as const) {
      const wing = new THREE.Mesh(wingGeom, carbonMat);
      wing.scale.x = side;
      wing.position.set(side * 0.94, 0.36, 0.32);
      wing.castShadow = true;
      group.add(wing);
      canardWings.push(wing);
    }

    // Underbody anti-gravity cyan plasma hover ring
    const auraGeom = trackGeom(new THREE.RingGeometry(0.42, 0.95, 32));
    hoverAura = new THREE.Mesh(
      auraGeom,
      trackMat(new THREE.MeshBasicMaterial({ color: "#00f0ff", transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }))
    );
    hoverAura.rotation.x = -Math.PI / 2;
    hoverAura.position.y = 0.04;
    group.add(hoverAura);
  } else {
    // Authentic metallic hollow exhaust tips per car model
    if (variant === "porsche") {
      for (const ex of [-0.14, 0.14]) {
        const tip = createExhaustTip(0.056, 0.18, exhaustMetalMat, wheelWellMat);
        tip.position.set(ex, 0.31, -2.06);
        group.add(tip);
      }
    } else if (variant === "mclaren") {
      // Single giant center-exit titanium oval cannon
      const tip = createExhaustTip(0.088, 0.22, exhaustMetalMat, wheelWellMat);
      tip.scale.set(1.35, 0.85, 1);
      tip.position.set(0, 0.44, -2.06);
      group.add(tip);
    } else if (variant === "ferrari") {
      // Quad outer exhausts
      for (const ex of [-0.62, -0.49, 0.49, 0.62]) {
        const tip = createExhaustTip(0.046, 0.18, exhaustMetalMat, wheelWellMat);
        tip.position.set(ex, 0.33, -2.06);
        group.add(tip);
      }
    } else {
      // Twin wide exhausts
      for (const ex of [-0.26, 0.26]) {
        const tip = createExhaustTip(0.058, 0.20, exhaustMetalMat, wheelWellMat);
        tip.position.set(ex, 0.36, -2.08);
        group.add(tip);
      }
    }

    // Rear Aero Wing / Stabilizer Fins
    if (variant === "koenigsegg") {
      // Signature Jesko Absolut twin vertical low-drag stabilizer fins
      const finShape = new THREE.Shape();
      finShape.moveTo(0, 0);
      finShape.lineTo(0.84, 0);
      finShape.lineTo(0.92, 0.34);
      finShape.lineTo(0.24, 0.14);
      finShape.closePath();
      const sFinGeom = trackGeom(
        extrudeProfileX(finShape, 0.036, { bevelThickness: 0.01, bevelSize: 0.008, bevelSegments: 2 })
      );
      for (const side of [1, -1] as const) {
        const sFin = new THREE.Mesh(sFinGeom, carbonMat);
        sFin.position.set(side * 0.42, 0.72, -1.68);
        sFin.castShadow = true;
        group.add(sFin);

        const trimEdge = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.044, 0.02, 0.66)), accentMat);
        trimEdge.position.set(side * 0.42, 0.87, -1.62);
        trimEdge.rotation.x = 0.29;
        group.add(trimEdge);
      }
    } else {
      // Sculpted swan-neck / dual-pylon racing rear wing (scales subtly with aero upgrade level!)
      const wingW = (variant === "valkyrie" ? 1.98 : 1.78) + aeroLevel * 0.09;
      const wingY = variant === "porsche" ? 1.16 : variant === "valkyrie" ? 1.08 : 1.04;
      const wingZ = -2.02;
      const chord = 0.28 + aeroLevel * 0.025;

      // Airfoil-shaped main wing blade
      const airfoil = new THREE.Shape();
      airfoil.moveTo(-chord / 2, 0);
      airfoil.quadraticCurveTo(0, 0.048, chord / 2, 0.018);
      airfoil.lineTo(chord / 2, -0.014);
      airfoil.quadraticCurveTo(0, 0.004, -chord / 2, -0.012);
      airfoil.closePath();
      const bladeGeom = trackGeom(
        extrudeProfileX(airfoil, wingW, { bevelThickness: 0.008, bevelSize: 0.005, bevelSegments: 2 })
      );
      const blade = new THREE.Mesh(bladeGeom, carbonMat);
      blade.position.set(0, wingY, wingZ);
      blade.rotation.x = 0.14; // Downforce angle of attack
      blade.castShadow = true;
      group.add(blade);

      // Wing support pylons
      for (const px of [-0.40, 0.40]) {
        const pylon = new THREE.Mesh(
          trackGeom(new THREE.BoxGeometry(0.036, wingY - 0.72, 0.18)),
          carbonMat
        );
        pylon.position.set(px, 0.72 + (wingY - 0.72) / 2, wingZ + 0.08);
        pylon.rotation.x = -0.18;
        pylon.castShadow = true;
        group.add(pylon);
      }

      // Sculpted wing endplates with accent color trim
      const endplateShape = new THREE.Shape();
      endplateShape.moveTo(-0.22, -0.14);
      endplateShape.lineTo(0.20, -0.12);
      endplateShape.lineTo(0.22, 0.10);
      endplateShape.lineTo(-0.18, 0.08);
      endplateShape.closePath();
      const epGeom = trackGeom(extrudeProfileX(endplateShape, 0.028, { bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 1 }));
      for (const side of [1, -1] as const) {
        const ep = new THREE.Mesh(epGeom, accentMat);
        ep.position.set(side * (wingW / 2 + 0.014), wingY, wingZ);
        ep.castShadow = true;
        group.add(ep);
      }

      // Valkyrie signature dorsal LMP shark fin
      if (variant === "valkyrie") {
        const sharkFinShape = new THREE.Shape();
        sharkFinShape.moveTo(-0.85, 0.70);
        sharkFinShape.lineTo(0.42, 0.70);
        sharkFinShape.lineTo(0.22, 1.08);
        sharkFinShape.lineTo(-0.88, 1.04);
        sharkFinShape.closePath();
        const sharkGeom = trackGeom(extrudeProfileX(sharkFinShape, 0.034, { bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 1 }));
        const shark = new THREE.Mesh(sharkGeom, carbonMat);
        shark.position.set(0, 0, -1.16);
        group.add(shark);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 6. Signature Headlights & Glowing Brake/Taillights
  // -------------------------------------------------------------------------
  if (isTesla) {
    // Full-width Cyber LED front lightblade
    const frontBlade = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(1.76, 0.048, 0.06)), headLightMat);
    frontBlade.position.set(0, 0.48, 2.21);
    group.add(frontBlade);

    // Full-width continuous red rear Cyber LED tailblade
    const rearBlade = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(1.76, 0.052, 0.06)), tailLightMat);
    rearBlade.position.set(0, 0.62, -2.20);
    group.add(rearBlade);
    brakeLightMeshes.push(rearBlade);
  } else if (variant === "porsche") {
    // Iconic 911 dual oval angled fender headlights
    const hlGeom = trackGeom(new THREE.SphereGeometry(0.145, 16, 12));
    hlGeom.scale(0.88, 0.62, 1.18);
    for (const side of [1, -1] as const) {
      const hl = new THREE.Mesh(hlGeom, headLightMat);
      hl.position.set(side * 0.74, 0.60, 1.84);
      hl.rotation.x = 0.34;
      hl.rotation.y = side * -0.14;
      group.add(hl);
    }
    // Signature Porsche full-width continuous rear LED bar
    const rearBar = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(1.56, 0.048, 0.06)), tailLightMat);
    rearBar.position.set(0, 0.66, -2.14);
    group.add(rearBar);
    brakeLightMeshes.push(rearBar);
  } else if (variant === "ferrari") {
    // Sleek swept Ferrari headlights
    for (const side of [1, -1] as const) {
      const hl = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.26, 0.065, 0.28)), headLightMat);
      hl.position.set(side * 0.68, 0.54, 1.88);
      hl.rotation.y = side * 0.28;
      hl.rotation.x = 0.20;
      group.add(hl);
    }
    // Iconic quad round Ferrari taillights
    const ringGeom = trackGeom(new THREE.TorusGeometry(0.068, 0.018, 10, 18));
    for (const tx of [-0.74, -0.52, 0.52, 0.74]) {
      const tl = new THREE.Mesh(ringGeom, tailLightMat);
      tl.position.set(tx, 0.62, -2.16);
      group.add(tl);
      brakeLightMeshes.push(tl);
    }
  } else {
    // Sharp angular supercar LED blade headlights (McLaren / Valkyrie / Koenigsegg)
    for (const side of [1, -1] as const) {
      const hl = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.32, 0.05, 0.16)), headLightMat);
      hl.position.set(side * 0.70, 0.50, 1.94);
      hl.rotation.y = side * 0.30;
      hl.rotation.x = 0.16;
      group.add(hl);

      const tl = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.46, 0.052, 0.06)), tailLightMat);
      tl.position.set(side * 0.58, 0.60, -2.16);
      group.add(tl);
      brakeLightMeshes.push(tl);
    }
  }

  // -------------------------------------------------------------------------
  // 7. 4 Corner High-Fidelity Multi-Part Wheels + Brake Assemblies
  // -------------------------------------------------------------------------
  const cornerDefs: Array<{ name: "fl" | "fr" | "rl" | "rr"; x: number; y: number; z: number; side: 1 | -1; r: number; w: number; isFront: boolean }> = [
    { name: "fl", x: xFront, y: rFront, z: zFront, side: 1, r: rFront, w: wFront, isFront: true },
    { name: "fr", x: -xFront, y: rFront, z: zFront, side: -1, r: rFront, w: wFront, isFront: true },
    { name: "rl", x: xRear, y: rRear, z: zRear, side: 1, r: rRear, w: wRear, isFront: false },
    { name: "rr", x: -xRear, y: rRear, z: zRear, side: -1, r: rRear, w: wRear, isFront: false },
  ];

  for (const cDef of cornerDefs) {
    const wGroup = buildWheelAssembly({
      name: cDef.name,
      side: cDef.side,
      radius: cDef.r,
      width: cDef.w,
      isFront: cDef.isFront,
      isTesla,
      isAI,
      tireMat,
      rimMat,
      rimDarkMat,
      accentMat,
      rotorMat,
      caliperMat,
      plasmaMat,
    });
    wGroup.position.set(cDef.x, cDef.y, cDef.z);
    group.add(wGroup);
    wheelAssemblies.push(wGroup);
  }

  // -------------------------------------------------------------------------
  // 8. Soft Radial Contact Shadow Plane (grounds car naturally with zero hard box edge)
  // -------------------------------------------------------------------------
  const shadowPlate = new THREE.Mesh(
    trackGeom(new THREE.PlaneGeometry(2.65, 5.20)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadow,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    )
  );
  shadowPlate.rotation.x = -Math.PI / 2;
  shadowPlate.position.y = 0.012;
  group.add(shadowPlate);

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return {
    group,
    wheelAssemblies,
    brakeLightMeshes,
    thrusterPlumes,
    hoverAura,
    shadowPlate,
    canardWings,
    dispose,
  };
}
