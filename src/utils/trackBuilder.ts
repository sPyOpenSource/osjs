import * as THREE from "three";
import { Track } from "../types";

export interface TrackSegmentLike {
  curve: number;
}

export interface BuiltTrack {
  group: THREE.Group;
  updateLapSeam: (playerWrappedZ: number) => void;
  dispose: () => void;
}

interface BiomePalette {
  grassBase: string;
  grassStripe: string;
  grassAccent: string;
  gravelBase: string;
  gravelLight: string;
  gravelDark: string;
  treeShades: string[];
  trunkColor: string;
  hillColors: [string, string];
  barrierType: "armco" | "concrete";
  barrierOffsetFactor: number;
  treeDensity: number;
  asphaltTint: string;
  fogDensity: number;
}

const BIOME_PALETTES: Record<string, BiomePalette> = {
  spa: {
    grassBase: "#1f5a2c",
    grassStripe: "#266835",
    grassAccent: "#184622",
    gravelBase: "#9f947c",
    gravelLight: "#b8ad94",
    gravelDark: "#7d735f",
    treeShades: ["#0c3d22", "#134e2a", "#195e33", "#236b39"],
    trunkColor: "#3b2212",
    hillColors: ["#1b4328", "#275736"],
    barrierType: "armco",
    barrierOffsetFactor: 1.85,
    treeDensity: 1.35,
    asphaltTint: "#282c34",
    fogDensity: 0.000095,
  },
  monza: {
    grassBase: "#2b6b31",
    grassStripe: "#347a3a",
    grassAccent: "#215426",
    gravelBase: "#b5a485",
    gravelLight: "#ccbc9e",
    gravelDark: "#8f7f64",
    treeShades: ["#174e24", "#22662e", "#2d7835", "#1c5b27"],
    trunkColor: "#462916",
    hillColors: ["#24542d", "#336c3c"],
    barrierType: "armco",
    barrierOffsetFactor: 1.85,
    treeDensity: 1.25,
    asphaltTint: "#2a2e36",
    fogDensity: 0.00008,
  },
  silverstone: {
    grassBase: "#326430",
    grassStripe: "#3d7238",
    grassAccent: "#274f26",
    gravelBase: "#a89f8d",
    gravelLight: "#c0b8a8",
    gravelDark: "#827a6a",
    treeShades: ["#1e4d29", "#285d32", "#336b3b", "#1a4224"],
    trunkColor: "#3d2819",
    hillColors: ["#2f5738", "#3f6a46"],
    barrierType: "armco",
    barrierOffsetFactor: 1.9,
    treeDensity: 0.8,
    asphaltTint: "#2d323a",
    fogDensity: 0.00009,
  },
  bathurst: {
    grassBase: "#686631",
    grassStripe: "#767339",
    grassAccent: "#545225",
    gravelBase: "#b4845a",
    gravelLight: "#cb9b6f",
    gravelDark: "#8c613d",
    treeShades: ["#2d4a26", "#3d5e31", "#4c6a38", "#274021"],
    trunkColor: "#4a3324",
    hillColors: ["#7d4e2d", "#935f39"],
    barrierType: "concrete",
    barrierOffsetFactor: 1.56,
    treeDensity: 1.0,
    asphaltTint: "#26282e",
    fogDensity: 0.000085,
  },
  suzuka: {
    grassBase: "#246432",
    grassStripe: "#2d743c",
    grassAccent: "#1b4e27",
    gravelBase: "#aaa292",
    gravelLight: "#c2baaa",
    gravelDark: "#857d6f",
    treeShades: ["#114b27", "#1a6133", "#25703a", "#0e3e21"],
    trunkColor: "#3c2618",
    hillColors: ["#1d4935", "#295c46"],
    barrierType: "armco",
    barrierOffsetFactor: 1.82,
    treeDensity: 1.1,
    asphaltTint: "#272b33",
    fogDensity: 0.00009,
  },
  stuart_highway: {
    grassBase: "#b5532c",
    grassStripe: "#c45f34",
    grassAccent: "#944020",
    gravelBase: "#c98b5b",
    gravelLight: "#dca072",
    gravelDark: "#a0683f",
    treeShades: ["#4a5d32", "#5d6d3b", "#6e6c38", "#3f4e2a"],
    trunkColor: "#6b4f3a",
    hillColors: ["#9c4324", "#ba5731"],
    barrierType: "armco",
    barrierOffsetFactor: 2.05,
    treeDensity: 0.22,
    asphaltTint: "#302f32",
    fogDensity: 0.000068,
  },
};

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

interface RibbonQuad {
  pL1: THREE.Vector3;
  pR1: THREE.Vector3;
  pL2: THREE.Vector3;
  pR2: THREE.Vector3;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

function buildContinuousRibbon(quads: RibbonQuad[]): THREE.BufferGeometry {
  const count = quads.length;
  const positions = new Float32Array(count * 12);
  const normals = new Float32Array(count * 12);
  const uvs = new Float32Array(count * 8);
  const indices = new Uint32Array(count * 6);

  for (let q = 0; q < count; q++) {
    const { pL1, pR1, pL2, pR2, u0, u1, v0, v1 } = quads[q];
    const vOff = q * 12;
    const uvOff = q * 8;
    const iOff = q * 6;
    const baseVert = q * 4;

    positions[vOff + 0] = pL1.x; positions[vOff + 1] = pL1.y; positions[vOff + 2] = pL1.z;
    positions[vOff + 3] = pR1.x; positions[vOff + 4] = pR1.y; positions[vOff + 5] = pR1.z;
    positions[vOff + 6] = pL2.x; positions[vOff + 7] = pL2.y; positions[vOff + 8] = pL2.z;
    positions[vOff + 9] = pR2.x; positions[vOff + 10] = pR2.y; positions[vOff + 11] = pR2.z;

    normals[vOff + 0] = 0; normals[vOff + 1] = 1; normals[vOff + 2] = 0;
    normals[vOff + 3] = 0; normals[vOff + 4] = 1; normals[vOff + 5] = 0;
    normals[vOff + 6] = 0; normals[vOff + 7] = 1; normals[vOff + 8] = 0;
    normals[vOff + 9] = 0; normals[vOff + 10] = 1; normals[vOff + 11] = 0;

    uvs[uvOff + 0] = u0; uvs[uvOff + 1] = v0;
    uvs[uvOff + 2] = u1; uvs[uvOff + 3] = v0;
    uvs[uvOff + 4] = u0; uvs[uvOff + 5] = v1;
    uvs[uvOff + 6] = u1; uvs[uvOff + 7] = v1;

    indices[iOff + 0] = baseVert + 0;
    indices[iOff + 1] = baseVert + 2;
    indices[iOff + 2] = baseVert + 1;
    indices[iOff + 3] = baseVert + 2;
    indices[iOff + 4] = baseVert + 3;
    indices[iOff + 5] = baseVert + 1;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geom.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeVertexNormals();
  return geom;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
  wrapS: THREE.Wrapping = THREE.RepeatWrapping,
  wrapT: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function createAsphaltTextures(baseHex: string, anisotropy: number) {
  const W = 1024;
  const H = 512;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = W;
  colorCanvas.height = H;
  const ctx = colorCanvas.getContext("2d")!;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = W;
  bumpCanvas.height = H;
  const bCtx = bumpCanvas.getContext("2d")!;

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = W;
  roughCanvas.height = H;
  const rCtx = roughCanvas.getContext("2d")!;

  // Base tarmac
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, W, H);
  bCtx.fillStyle = "#808080";
  bCtx.fillRect(0, 0, W, H);
  rCtx.fillStyle = "#e0e0e0"; // matte asphalt default (~0.88 roughness)
  rCtx.fillRect(0, 0, W, H);

  // Subtle dusty shoulders outside white boundary lines
  const shoulderW = Math.round(W * 0.048);
  ctx.fillStyle = "rgba(85, 80, 72, 0.35)";
  ctx.fillRect(0, 0, shoulderW, H);
  ctx.fillRect(W - shoulderW, 0, shoulderW, H);

  // Aggregate grain & longitudinal rolling texture
  const rand = seededRandom(42);
  for (let i = 0; i < 42000; i++) {
    const x = Math.floor(rand() * W);
    const y = Math.floor(rand() * H);
    const sz = rand() < 0.85 ? 2 : 3;
    const bright = rand() > 0.5;
    const a = 0.03 + rand() * 0.09;
    ctx.fillStyle = bright ? `rgba(210,215,225,${a})` : `rgba(8,10,14,${a + 0.03})`;
    ctx.fillRect(x, y, sz, sz);

    const bv = bright ? 150 + Math.floor(rand() * 75) : 45 + Math.floor(rand() * 65);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, sz, sz);
  }

  // Subtle longitudinal tarmac streaks for high-speed motion parallax
  for (let i = 0; i < 140; i++) {
    const x = Math.floor(shoulderW + rand() * (W - shoulderW * 2));
    const w = 2 + Math.floor(rand() * 14);
    const dark = rand() > 0.45;
    ctx.fillStyle = dark ? "rgba(8,10,14,0.06)" : "rgba(180,188,200,0.03)";
    ctx.fillRect(x, 0, w, H);
  }

  // Darkened twin rubberized racing-line grooves (smooth & slightly glossier under sun)
  const drawGroove = (cx: number, halfWidth: number, opacity: number) => {
    const grad = ctx.createLinearGradient(cx - halfWidth, 0, cx + halfWidth, 0);
    grad.addColorStop(0, "rgba(10,12,16,0)");
    grad.addColorStop(0.5, `rgba(10,12,16,${opacity})`);
    grad.addColorStop(1, "rgba(10,12,16,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(cx - halfWidth, 0, halfWidth * 2, H);

    const rGrad = rCtx.createLinearGradient(cx - halfWidth, 0, cx + halfWidth, 0);
    rGrad.addColorStop(0, "rgba(165,165,165,0)");
    rGrad.addColorStop(0.5, "rgba(150,150,150,0.65)");
    rGrad.addColorStop(1, "rgba(165,165,165,0)");
    rCtx.fillStyle = rGrad;
    rCtx.fillRect(cx - halfWidth, 0, halfWidth * 2, H);
  };
  drawGroove(W * 0.36, W * 0.085, 0.36);
  drawGroove(W * 0.64, W * 0.085, 0.32);
  drawGroove(W * 0.50, W * 0.28, 0.12);

  // Faint twin tire rubber marks inside racing groove
  ctx.fillStyle = "rgba(6, 7, 10, 0.18)";
  ctx.fillRect(W * 0.31, 0, 10, H);
  ctx.fillRect(W * 0.40, 0, 9, H);
  ctx.fillRect(W * 0.60, 0, 9, H);
  ctx.fillRect(W * 0.68, 0, 8, H);

  // Crisp white track-edge boundary lines
  const lineW = Math.round(W * 0.017);
  const leftLineX = shoulderW;
  const rightLineX = W - shoulderW - lineW;
  ctx.fillStyle = "#e6eaef";
  ctx.fillRect(leftLineX, 0, lineW, H);
  ctx.fillRect(rightLineX, 0, lineW, H);

  // Subtle tire scuff weathering across white boundary lines
  for (let i = 0; i < 600; i++) {
    const y = rand() * H;
    const isLeft = rand() > 0.5;
    const lx = (isLeft ? leftLineX : rightLineX) + rand() * lineW;
    ctx.fillStyle = `rgba(30,33,38,${0.08 + rand() * 0.2})`;
    ctx.fillRect(lx, y, 2 + rand() * 5, 3 + rand() * 14);
  }

  // Paint white lines slightly lower roughness
  rCtx.fillStyle = "#c8c8c8";
  rCtx.fillRect(leftLineX, 0, lineW, H);
  rCtx.fillRect(rightLineX, 0, lineW, H);

  return {
    map: finalizeTexture(colorCanvas, anisotropy, true, 1, 1, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping),
    bumpMap: finalizeTexture(bumpCanvas, anisotropy, false, 1, 1, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping),
    roughnessMap: finalizeTexture(roughCanvas, anisotropy, false, 1, 1, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping),
  };
}

function createCurbTextures(primary: string, secondary: string, anisotropy: number) {
  const W = 256;
  const H = 512;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = W;
  bumpCanvas.height = H;
  const bCtx = bumpCanvas.getContext("2d")!;

  const stripes = 2;
  const stripeH = H / stripes;
  for (let s = 0; s < stripes; s++) {
    ctx.fillStyle = s % 2 === 0 ? primary : secondary;
    ctx.fillRect(0, s * stripeH, W, stripeH);
  }

  // Subtle ribbed bevel joints & painted texture
  bCtx.fillStyle = "#a0a0a0";
  bCtx.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 32) {
    ctx.fillStyle = "rgba(0,0,0,0.12)";
    ctx.fillRect(0, y, W, 3);
    bCtx.fillStyle = "#303030";
    bCtx.fillRect(0, y, W, 5);
    bCtx.fillStyle = "#d8d8d8";
    bCtx.fillRect(0, y + 5, W, 12);
  }

  // Weathered dark rubber scuffs from apex cuts
  const rand = seededRandom(123);
  for (let i = 0; i < 420; i++) {
    const x = rand() * W;
    const y = rand() * H;
    ctx.fillStyle = `rgba(18, 20, 24, ${0.05 + rand() * 0.16})`;
    ctx.fillRect(x, y, 4 + rand() * 14, 12 + rand() * 30);
  }

  // Subtle concrete edge border along both sides of curb
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(0, 0, 10, H);
  ctx.fillRect(W - 10, 0, 10, H);

  return {
    map: finalizeTexture(canvas, anisotropy, true, 1, 1, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping),
    bumpMap: finalizeTexture(bumpCanvas, anisotropy, false, 1, 1, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping),
  };
}

function createGravelTextures(palette: BiomePalette, anisotropy: number) {
  const S = 512;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d")!;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = S;
  bumpCanvas.height = S;
  const bCtx = bumpCanvas.getContext("2d")!;

  ctx.fillStyle = palette.gravelBase;
  ctx.fillRect(0, 0, S, S);
  bCtx.fillStyle = "#808080";
  bCtx.fillRect(0, 0, S, S);

  // Raked FIA gravel trap longitudinal ridges
  for (let x = 0; x < S; x += 24) {
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(x, 0, 8, S);
    ctx.fillStyle = "rgba(0,0,0,0.09)";
    ctx.fillRect(x + 12, 0, 6, S);

    bCtx.fillStyle = "#b0b0b0";
    bCtx.fillRect(x, 0, 10, S);
    bCtx.fillStyle = "#484848";
    bCtx.fillRect(x + 12, 0, 10, S);
  }

  const rand = seededRandom(777);
  for (let i = 0; i < 24000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const sz = 1.5 + rand() * 3;
    const roll = rand();
    ctx.fillStyle = roll < 0.45 ? palette.gravelLight : roll < 0.85 ? palette.gravelDark : palette.gravelBase;
    ctx.globalAlpha = 0.4 + rand() * 0.45;
    ctx.fillRect(x, y, sz, sz);
    const bv = roll < 0.45 ? 190 : 60;
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, sz, sz);
  }
  ctx.globalAlpha = 1;

  return {
    map: finalizeTexture(canvas, anisotropy, true, 1, 1, THREE.RepeatWrapping, THREE.RepeatWrapping),
    bumpMap: finalizeTexture(bumpCanvas, anisotropy, false, 1, 1, THREE.RepeatWrapping, THREE.RepeatWrapping),
  };
}

function createGrassTexture(palette: BiomePalette, anisotropy: number) {
  const S = 512;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = palette.grassBase;
  ctx.fillRect(0, 0, S, S);

  // Subtle alternating mowed lawn stripes
  const stripeW = S / 4;
  ctx.fillStyle = palette.grassStripe;
  for (let x = 0; x < S; x += stripeW * 2) {
    ctx.fillRect(x, 0, stripeW, S);
  }

  // Organic turf noise blades & patches
  const rand = seededRandom(999);
  for (let i = 0; i < 16000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const sz = 2 + rand() * 5;
    ctx.fillStyle = rand() > 0.5 ? palette.grassAccent : palette.grassStripe;
    ctx.globalAlpha = 0.25 + rand() * 0.35;
    ctx.fillRect(x, y, sz, sz * 1.4);
  }
  ctx.globalAlpha = 1;

  return finalizeTexture(canvas, anisotropy, true, 1, 1, THREE.RepeatWrapping, THREE.RepeatWrapping);
}

function createBarrierTexture(type: "armco" | "concrete", primary: string, anisotropy: number) {
  const W = 512;
  const H = 128;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  const rand = seededRandom(321);

  if (type === "concrete") {
    ctx.fillStyle = "#9ea3ab";
    ctx.fillRect(0, 0, W, H);
    // Panel seam
    ctx.fillStyle = "#5b616b";
    ctx.fillRect(0, 0, 5, H);
    ctx.fillRect(W / 2, 0, 4, H);
    // Upper painted safety stripe
    ctx.fillStyle = primary;
    ctx.fillRect(0, 6, W, 18);
    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(0, 24, W, 8);
    // Ground tire scuff weathering
    const g = ctx.createLinearGradient(0, H * 0.55, 0, H);
    g.addColorStop(0, "rgba(35,38,44,0)");
    g.addColorStop(1, "rgba(30,32,36,0.55)");
    ctx.fillStyle = g;
    ctx.fillRect(0, H * 0.55, W, H * 0.45);
    for (let i = 0; i < 2000; i++) {
      const a = 0.04 + rand() * 0.08;
      ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(20,22,26,${a})`;
      ctx.fillRect(rand() * W, rand() * H, 3, 3);
    }
  } else {
    // Classic galvanized triple-wave Armco steel guardrail
    ctx.fillStyle = "#64748b";
    ctx.fillRect(0, 0, W, H);

    const drawRail = (yTop: number, h: number) => {
      const grad = ctx.createLinearGradient(0, yTop, 0, yTop + h);
      grad.addColorStop(0, "#e2e8f0");
      grad.addColorStop(0.25, "#94a3b8");
      grad.addColorStop(0.5, "#f1f5f9");
      grad.addColorStop(0.75, "#64748b");
      grad.addColorStop(1, "#334155");
      ctx.fillStyle = grad;
      ctx.fillRect(0, yTop, W, h);
    };
    drawRail(8, 36);
    drawRail(52, 36);
    // Dark lower gap shadow
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(0, 92, W, 36);

    // Subtle mounting bolts
    ctx.fillStyle = "#334155";
    for (let x = 32; x < W; x += 64) {
      ctx.fillRect(x, 22, 6, 6);
      ctx.fillRect(x, 66, 6, 6);
    }
    // Red/white safety cap dots
    ctx.fillStyle = primary;
    ctx.fillRect(0, 0, W * 0.5, 8);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(W * 0.5, 0, W * 0.5, 8);
  }

  return finalizeTexture(canvas, anisotropy, true, 1, 1, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping);
}

function createCheckeredTexture(anisotropy: number) {
  const W = 512;
  const H = 192;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  const cols = 16;
  const rows = 4;
  const cw = W / cols;
  const rh = H / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? "#f1f5f9" : "#181c22";
      ctx.fillRect(c * cw, r * rh, cw, rh);
    }
  }
  // Subtle rubber streaks so it looks painted directly onto the asphalt
  ctx.fillStyle = "rgba(18, 20, 24, 0.25)";
  ctx.fillRect(W * 0.28, 0, W * 0.14, H);
  ctx.fillRect(W * 0.58, 0, W * 0.14, H);

  return finalizeTexture(canvas, anisotropy, true, 1, 1, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
}

function createGrandstandCrowdTexture(anisotropy: number) {
  const W = 512;
  const H = 256;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#334155";
  ctx.fillRect(0, 0, W, H);

  const seatColors = ["#dc2626", "#f8fafc", "#1d4ed8", "#facc15", "#0f172a", "#16a34a", "#f97316", "#e2e8f0"];
  const rand = seededRandom(555);
  const rows = 10;
  const rowH = H / rows;

  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    // Step riser shadow
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(0, y, W, rowH * 0.35);
    // Seats / spectators
    for (let x = 0; x < W; x += 10) {
      // Staircase aisle
      if (x % 128 < 16) {
        ctx.fillStyle = "#64748b";
        ctx.fillRect(x, y + rowH * 0.35, 10, rowH * 0.65);
        continue;
      }
      const isOccupied = rand() < 0.78;
      if (isOccupied) {
        ctx.fillStyle = seatColors[Math.floor(rand() * seatColors.length)];
        ctx.fillRect(x + 1, y + rowH * 0.3, 8, rowH * 0.62);
        // tiny head dot
        ctx.fillStyle = rand() > 0.5 ? "#fed7aa" : "#f1c27d";
        ctx.fillRect(x + 2, y + rowH * 0.14, 5, rowH * 0.22);
      } else {
        ctx.fillStyle = r % 2 === 0 ? "#b91c1c" : "#991b1b";
        ctx.fillRect(x + 1, y + rowH * 0.42, 8, rowH * 0.5);
      }
    }
  }

  return finalizeTexture(canvas, anisotropy, true, 1, 1, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping);
}

interface SponsorDef {
  name: string;
  sub: string;
  bg: string;
  accent: string;
  fg: string;
}

const SPONSORS: SponsorDef[] = [
  { name: "ROLEX", sub: "OFFICIAL TIMEKEEPER", bg: "#064e3b", accent: "#eab308", fg: "#f8fafc" },
  { name: "PIRELLI", sub: "ZERO MOTORSPORT", bg: "#facc15", accent: "#dc2626", fg: "#111827" },
  { name: "TAG HEUER", sub: "CHRONOGRAPH", bg: "#0f172a", accent: "#ef4444", fg: "#f8fafc" },
  { name: "MOBIL 1", sub: "SYNTHETIC RACING", bg: "#1e3a8a", accent: "#ef4444", fg: "#f8fafc" },
  { name: "MICHELIN", sub: "TOTAL PERFORMANCE", bg: "#1d4ed8", accent: "#facc15", fg: "#f8fafc" },
  { name: "BREMBO", sub: "CARBON BRAKES", bg: "#991b1b", accent: "#f8fafc", fg: "#f8fafc" },
];

function createSponsorTexture(sp: SponsorDef, anisotropy: number) {
  const W = 512;
  const H = 192;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = sp.bg;
  ctx.fillRect(0, 0, W, H);
  // Diagonal accent bar
  ctx.fillStyle = sp.accent;
  ctx.fillRect(0, 0, W, 14);
  ctx.fillRect(0, H - 14, W, 14);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(75, 0);
  ctx.lineTo(35, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = sp.fg;
  ctx.font = "900 72px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(sp.name, W * 0.54, H * 0.46);

  ctx.font = "700 20px system-ui, -apple-system, sans-serif";
  ctx.globalAlpha = 0.85;
  ctx.fillText(sp.sub, W * 0.54, H * 0.75);
  ctx.globalAlpha = 1;

  return finalizeTexture(canvas, anisotropy, true, 1, 1, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
}

function createGantryBannerTexture(track: Track, anisotropy: number) {
  const W = 1024;
  const H = 192;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = track.curbColorPrimary;
  ctx.fillRect(0, 0, W, 16);
  ctx.fillRect(0, H - 16, W, 16);

  // Subtle racing chevrons
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  for (let x = 20; x < 160; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 16);
    ctx.lineTo(x + 22, 16);
    ctx.lineTo(x + 2, H - 16);
    ctx.lineTo(x - 20, H - 16);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(W - x, 16);
    ctx.lineTo(W - x - 22, 16);
    ctx.lineTo(W - x - 2, H - 16);
    ctx.lineTo(W - x + 20, H - 16);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = "#f8fafc";
  ctx.font = "900 44px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(track.name.toUpperCase(), W * 0.5, H * 0.42);

  ctx.fillStyle = track.curbColorPrimary === "#ffffff" ? "#facc15" : track.curbColorPrimary;
  ctx.font = "800 24px system-ui, -apple-system, sans-serif";
  ctx.fillText(`START / FINISH  •  ${track.location.toUpperCase()}`, W * 0.5, H * 0.72);

  return finalizeTexture(canvas, anisotropy, true, 1, 1, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
}

function createDistanceBoardTexture(dist: string, anisotropy: number) {
  const W = 256;
  const H = 192;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#f8fafc";
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, W - 20, H - 20);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "900 96px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(dist, W / 2, H / 2 + 4);

  return finalizeTexture(canvas, anisotropy, true, 1, 1, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
}

export function buildRealisticTrack(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  currentTrack: Track,
  points: THREE.Vector3[],
  segments: TrackSegmentLike[],
  boundaryVectors: { right: THREE.Vector3; dir: THREE.Vector3 }[],
  roadWidth: number,
  segmentLength: number
): BuiltTrack {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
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

  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const palette = BIOME_PALETTES[currentTrack.id] || BIOME_PALETTES.spa;
  const rand = seededRandom(currentTrack.segmentCount * 31 + currentTrack.corners * 17);

  // Tune fog density gently so distant biome hills blend smoothly into the horizon sky
  if (scene.fog instanceof THREE.FogExp2) {
    scene.fog.density = palette.fogDensity;
  }

  const len = segments.length;
  const getPoint = (idx: number): THREE.Vector3 => {
    let wrapped = idx % len;
    if (wrapped < 0) wrapped += len;
    const base = points[wrapped];
    const lapOff = Math.floor(idx / len);
    if (lapOff === 0) return base;
    const c = base.clone();
    c.z += lapOff * len * segmentLength;
    return c;
  };

  // --- Textures ---
  const asphaltTex = createAsphaltTextures(palette.asphaltTint, anisotropy);
  trackTex(asphaltTex.map);
  trackTex(asphaltTex.bumpMap);
  trackTex(asphaltTex.roughnessMap);

  const curbTex = createCurbTextures(currentTrack.curbColorPrimary, currentTrack.curbColorSecondary, anisotropy);
  trackTex(curbTex.map);
  trackTex(curbTex.bumpMap);

  const gravelTex = createGravelTextures(palette, anisotropy);
  trackTex(gravelTex.map);
  trackTex(gravelTex.bumpMap);

  const grassTex = createGrassTexture(palette, anisotropy);
  trackTex(grassTex);

  const barrierTex = createBarrierTexture(palette.barrierType, currentTrack.curbColorPrimary, anisotropy);
  trackTex(barrierTex);

  const checkeredTex = createCheckeredTexture(anisotropy);
  trackTex(checkeredTex);

  const crowdTex = createGrandstandCrowdTexture(anisotropy);
  trackTex(crowdTex);

  const gantryBannerTex = createGantryBannerTexture(currentTrack, anisotropy);
  trackTex(gantryBannerTex);

  const sponsorTextures = SPONSORS.map((s) => trackTex(createSponsorTexture(s, anisotropy)));
  const distTextures = {
    "150": trackTex(createDistanceBoardTexture("150", anisotropy)),
    "100": trackTex(createDistanceBoardTexture("100", anisotropy)),
    "50": trackTex(createDistanceBoardTexture("50", anisotropy)),
  };

  // --- Ribbon Widths ---
  const wTarmac = roadWidth * 1.15;
  const wCurbIn = roadWidth * 1.07;
  const wCurbOut = roadWidth * 1.25;
  const wBarrier = roadWidth * palette.barrierOffsetFactor;
  const wField = 26000;

  const tarmacQuads: RibbonQuad[] = [];
  const curbQuads: RibbonQuad[] = [];
  const gravelQuads: RibbonQuad[] = [];
  const grassQuads: RibbonQuad[] = [];
  const barrierQuads: RibbonQuad[] = [];
  const barrierTopQuads: RibbonQuad[] = [];

  const barrierHeight = palette.barrierType === "concrete" ? 95 : 82;

  for (let i = 0; i < len; i++) {
    const pS = getPoint(i);
    const pE = getPoint(i + 1);
    const rS = boundaryVectors[i % len].right;
    const rE = boundaryVectors[(i + 1) % len].right;

    // 1. Main asphalt ribbon (continuous V along arc length)
    const vA0 = i * 0.25;
    const vA1 = (i + 1) * 0.25;
    tarmacQuads.push({
      pL1: pS.clone().addScaledVector(rS, -wTarmac),
      pR1: pS.clone().addScaledVector(rS, wTarmac),
      pL2: pE.clone().addScaledVector(rE, -wTarmac),
      pR2: pE.clone().addScaledVector(rE, wTarmac),
      u0: 0,
      u1: 1,
      v0: vA0,
      v1: vA1,
    });

    // 2. Slightly raised painted rumble curbs on both edges
    const vC0 = i * 0.22;
    const vC1 = (i + 1) * 0.22;
    const curbLift = 4.2;
    curbQuads.push({
      pL1: pS.clone().addScaledVector(rS, -wCurbOut).setY(pS.y + curbLift * 0.45),
      pR1: pS.clone().addScaledVector(rS, -wCurbIn).setY(pS.y + curbLift),
      pL2: pE.clone().addScaledVector(rE, -wCurbOut).setY(pE.y + curbLift * 0.45),
      pR2: pE.clone().addScaledVector(rE, -wCurbIn).setY(pE.y + curbLift),
      u0: 0,
      u1: 1,
      v0: vC0,
      v1: vC1,
    });
    curbQuads.push({
      pL1: pS.clone().addScaledVector(rS, wCurbIn).setY(pS.y + curbLift),
      pR1: pS.clone().addScaledVector(rS, wCurbOut).setY(pS.y + curbLift * 0.45),
      pL2: pE.clone().addScaledVector(rE, wCurbIn).setY(pE.y + curbLift),
      pR2: pE.clone().addScaledVector(rE, wCurbOut).setY(pE.y + curbLift * 0.45),
      u0: 0,
      u1: 1,
      v0: vC0,
      v1: vC1,
    });

    // 3. Gravel runoff traps between curb edge and barrier line
    const vG0 = i * 0.18;
    const vG1 = (i + 1) * 0.18;
    gravelQuads.push({
      pL1: pS.clone().addScaledVector(rS, -wBarrier).setY(pS.y - 2.2),
      pR1: pS.clone().addScaledVector(rS, -wTarmac).setY(pS.y - 1.5),
      pL2: pE.clone().addScaledVector(rE, -wBarrier).setY(pE.y - 2.2),
      pR2: pE.clone().addScaledVector(rE, -wTarmac).setY(pE.y - 1.5),
      u0: 0,
      u1: 1.5,
      v0: vG0,
      v1: vG1,
    });
    gravelQuads.push({
      pL1: pS.clone().addScaledVector(rS, wTarmac).setY(pS.y - 1.5),
      pR1: pS.clone().addScaledVector(rS, wBarrier).setY(pS.y - 2.2),
      pL2: pE.clone().addScaledVector(rE, wTarmac).setY(pE.y - 1.5),
      pR2: pE.clone().addScaledVector(rE, wBarrier).setY(pE.y - 2.2),
      u0: 0,
      u1: 1.5,
      v0: vG0,
      v1: vG1,
    });

    // 4. Expansive mowed grass verges out toward the horizon
    const vL0 = i * 0.08;
    const vL1 = (i + 1) * 0.08;
    grassQuads.push({
      pL1: pS.clone().addScaledVector(rS, -wField).setY(pS.y - 4.0),
      pR1: pS.clone().addScaledVector(rS, -wBarrier).setY(pS.y - 3.0),
      pL2: pE.clone().addScaledVector(rE, -wField).setY(pE.y - 4.0),
      pR2: pE.clone().addScaledVector(rE, -wBarrier).setY(pE.y - 3.0),
      u0: 0,
      u1: 12,
      v0: vL0,
      v1: vL1,
    });
    grassQuads.push({
      pL1: pS.clone().addScaledVector(rS, wBarrier).setY(pS.y - 3.0),
      pR1: pS.clone().addScaledVector(rS, wField).setY(pS.y - 4.0),
      pL2: pE.clone().addScaledVector(rE, wBarrier).setY(pE.y - 3.0),
      pR2: pE.clone().addScaledVector(rE, wField).setY(pE.y - 4.0),
      u0: 0,
      u1: 12,
      v0: vL0,
      v1: vL1,
    });

    // 5. Trackside Armco steel guardrails / Concrete walls (every 2 segments for clean density)
    if (i % 2 === 0 && i + 2 <= len) {
      const pE2 = getPoint(i + 2);
      const rE2 = boundaryVectors[(i + 2) % len].right;
      const vB0 = (i / 2) * 0.5;
      const vB1 = ((i + 2) / 2) * 0.5;
      const yBase = -4;

      // Left inner face
      const blS = pS.clone().addScaledVector(rS, -wBarrier);
      const blE = pE2.clone().addScaledVector(rE2, -wBarrier);
      barrierQuads.push({
        pL1: blS.clone().setY(blS.y + barrierHeight),
        pR1: blS.clone().setY(blS.y + yBase),
        pL2: blE.clone().setY(blE.y + barrierHeight),
        pR2: blE.clone().setY(blE.y + yBase),
        u0: vB0,
        u1: vB1,
        v0: 1,
        v1: 0,
      });

      // Right inner face
      const brS = pS.clone().addScaledVector(rS, wBarrier);
      const brE = pE2.clone().addScaledVector(rE2, wBarrier);
      barrierQuads.push({
        pL1: brS.clone().setY(brS.y + yBase),
        pR1: brS.clone().setY(brS.y + barrierHeight),
        pL2: brE.clone().setY(brE.y + yBase),
        pR2: brE.clone().setY(brE.y + barrierHeight),
        u0: vB0,
        u1: vB1,
        v0: 0,
        v1: 1,
      });

      // Barrier cap thickness strip
      const capW = palette.barrierType === "concrete" ? 42 : 24;
      barrierTopQuads.push({
        pL1: blS.clone().addScaledVector(rS, -capW).setY(blS.y + barrierHeight),
        pR1: blS.clone().setY(blS.y + barrierHeight),
        pL2: blE.clone().addScaledVector(rE2, -capW).setY(blE.y + barrierHeight),
        pR2: blE.clone().setY(blE.y + barrierHeight),
        u0: 0,
        u1: 1,
        v0: vB0,
        v1: vB1,
      });
      barrierTopQuads.push({
        pL1: brS.clone().setY(brS.y + barrierHeight),
        pR1: brS.clone().addScaledVector(rS, capW).setY(brS.y + barrierHeight),
        pL2: brE.clone().setY(brE.y + barrierHeight),
        pR2: brE.clone().addScaledVector(rE2, capW).setY(brE.y + barrierHeight),
        u0: 0,
        u1: 1,
        v0: vB0,
        v1: vB1,
      });
    }
  }

  // Materials
  const tarmacMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: asphaltTex.map,
      bumpMap: asphaltTex.bumpMap,
      bumpScale: 1.6,
      roughnessMap: asphaltTex.roughnessMap,
      roughness: 0.92,
      metalness: 0.08,
      side: THREE.DoubleSide,
    })
  );

  const curbMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: curbTex.map,
      bumpMap: curbTex.bumpMap,
      bumpScale: 2.8,
      roughness: 0.78,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      side: THREE.DoubleSide,
    })
  );

  const gravelMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: gravelTex.map,
      bumpMap: gravelTex.bumpMap,
      bumpScale: 2.2,
      roughness: 0.98,
      metalness: 0.02,
      side: THREE.DoubleSide,
    })
  );

  const grassMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.96,
      metalness: 0.02,
      side: THREE.DoubleSide,
    })
  );

  const barrierMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: barrierTex,
      roughness: palette.barrierType === "concrete" ? 0.88 : 0.42,
      metalness: palette.barrierType === "concrete" ? 0.05 : 0.68,
      side: THREE.DoubleSide,
    })
  );

  const barrierCapMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: palette.barrierType === "concrete" ? "#cbd5e1" : "#94a3b8",
      roughness: palette.barrierType === "concrete" ? 0.9 : 0.4,
      metalness: palette.barrierType === "concrete" ? 0.05 : 0.75,
      side: THREE.DoubleSide,
    })
  );

  const tarmacMesh = new THREE.Mesh(trackGeom(buildContinuousRibbon(tarmacQuads)), tarmacMat);
  tarmacMesh.receiveShadow = true;
  group.add(tarmacMesh);

  const curbMesh = new THREE.Mesh(trackGeom(buildContinuousRibbon(curbQuads)), curbMat);
  curbMesh.receiveShadow = true;
  group.add(curbMesh);

  const gravelMesh = new THREE.Mesh(trackGeom(buildContinuousRibbon(gravelQuads)), gravelMat);
  gravelMesh.receiveShadow = true;
  group.add(gravelMesh);

  const grassMesh = new THREE.Mesh(trackGeom(buildContinuousRibbon(grassQuads)), grassMat);
  grassMesh.receiveShadow = true;
  group.add(grassMesh);

  const barrierMesh = new THREE.Mesh(trackGeom(buildContinuousRibbon(barrierQuads)), barrierMat);
  barrierMesh.receiveShadow = true;
  group.add(barrierMesh);

  const barrierTopMesh = new THREE.Mesh(trackGeom(buildContinuousRibbon(barrierTopQuads)), barrierCapMat);
  barrierTopMesh.receiveShadow = true;
  group.add(barrierTopMesh);

  // --- Instanced Guardrail Steel Posts ---
  const postStep = 4;
  const postCount = Math.floor(len / postStep) * 2;
  const postGeom = trackGeom(new THREE.BoxGeometry(16, barrierHeight + 18, 16));
  postGeom.translate(0, (barrierHeight + 18) / 2 - 4, 0);
  const postMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: palette.barrierType === "concrete" ? "#64748b" : "#475569",
      metalness: palette.barrierType === "concrete" ? 0.1 : 0.75,
      roughness: 0.45,
    })
  );
  const postInst = new THREE.InstancedMesh(postGeom, postMat, postCount);
  const dummy = new THREE.Object3D();
  let postIdx = 0;
  for (let i = 0; i < len && postIdx + 1 < postCount; i += postStep) {
    const p = getPoint(i);
    const r = boundaryVectors[i % len].right;
    dummy.position.copy(p).addScaledVector(r, -(wBarrier + 20));
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    postInst.setMatrixAt(postIdx++, dummy.matrix);

    dummy.position.copy(p).addScaledVector(r, wBarrier + 20);
    dummy.updateMatrix();
    postInst.setMatrixAt(postIdx++, dummy.matrix);
  }
  postInst.count = postIdx;
  postInst.instanceMatrix.needsUpdate = true;
  group.add(postInst);

  // --- Checkered Start/Finish Line & Staggered Starting Grid Boxes ---
  const p0 = getPoint(0);
  const r0 = boundaryVectors[0].right;
  const d0 = boundaryVectors[0].dir;
  const sfGroup = new THREE.Group();
  const sfGeom = trackGeom(new THREE.PlaneGeometry(wTarmac * 1.88, 280));
  const sfMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: checkeredTex,
      roughness: 0.78,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const sfLine = new THREE.Mesh(sfGeom, sfMat);
  sfLine.rotation.x = -Math.PI / 2;
  sfLine.receiveShadow = true;
  const sfLineHolder = new THREE.Group();
  sfLineHolder.position.copy(p0);
  sfLineHolder.position.y += 2.2;
  sfLineHolder.lookAt(sfLineHolder.position.clone().add(d0));
  sfLineHolder.add(sfLine);
  sfGroup.add(sfLineHolder);

  // White U-shaped painted starting grid boxes for player + 5 AI cars
  const gridLineMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: "#e2e8f0",
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const boxLongGeom = trackGeom(new THREE.PlaneGeometry(18, 260));
  const boxFrontGeom = trackGeom(new THREE.PlaneGeometry(280, 22));
  const gridSlots = [
    { z: 0, lane: 0.36 },     // P6 (Player) - Row 3 Right
    { z: 360, lane: -0.36 },  // P5 - Row 3 Left
    { z: 720, lane: 0.36 },   // P4 - Row 2 Right
    { z: 1080, lane: -0.36 }, // P3 - Row 2 Left
    { z: 1440, lane: 0.36 },  // P2 - Row 1 Right
    { z: 1800, lane: -0.36 }, // P1 (Pole) - Row 1 Left
  ];
  for (const slot of gridSlots) {
    const segF = slot.z / segmentLength;
    const idx = Math.floor(segF) % len;
    const frac = segF - Math.floor(segF);
    const pA = getPoint(idx);
    const pB = getPoint(idx + 1);
    const pSlot = new THREE.Vector3().lerpVectors(pA, pB, frac);
    const rSlot = boundaryVectors[idx].right;
    const dSlot = boundaryVectors[idx].dir;
    const base = pSlot.clone().addScaledVector(rSlot, slot.lane * roadWidth * 1.05);
    const box = new THREE.Group();
    box.position.copy(base);
    box.position.y += 2.1;
    box.lookAt(base.clone().add(dSlot).setY(base.y + 2.1));

    const front = new THREE.Mesh(boxFrontGeom, gridLineMat);
    front.rotation.x = -Math.PI / 2;
    front.position.z = 160;
    const leftSide = new THREE.Mesh(boxLongGeom, gridLineMat);
    leftSide.rotation.x = -Math.PI / 2;
    leftSide.position.set(-131, 0, 30);
    const rightSide = new THREE.Mesh(boxLongGeom, gridLineMat);
    rightSide.rotation.x = -Math.PI / 2;
    rightSide.position.set(131, 0, 30);

    box.add(front, leftSide, rightSide);
    sfGroup.add(box);
  }
  group.add(sfGroup);

  // --- Overhead Steel Truss Start/Finish Gantry + 5 Red F1 Starting Lights ---
  const buildGantry = (segIdx: number, includeStartLights: boolean, bannerTexture: THREE.Texture) => {
    const p = getPoint(segIdx);
    const r = boundaryVectors[segIdx % len].right;
    const d = boundaryVectors[segIdx % len].dir;
    const gantry = new THREE.Group();
    gantry.position.copy(p);
    gantry.lookAt(p.clone().add(d));

    const halfSpan = wBarrier + 110;
    const towerH = 920;
    const bridgeY = 740;
    const steelMat = trackMat(
      new THREE.MeshStandardMaterial({ color: "#334155", metalness: 0.82, roughness: 0.3 })
    );
    const darkMat = trackMat(
      new THREE.MeshStandardMaterial({ color: "#0f172a", metalness: 0.6, roughness: 0.45 })
    );

    // Side truss support towers
    const colGeom = trackGeom(new THREE.BoxGeometry(85, towerH, 160));
    const leftTower = new THREE.Mesh(colGeom, steelMat);
    leftTower.position.set(-halfSpan, towerH / 2, 0);
    leftTower.castShadow = true;
    const rightTower = new THREE.Mesh(colGeom, steelMat);
    rightTower.position.set(halfSpan, towerH / 2, 0);
    rightTower.castShadow = true;
    gantry.add(leftTower, rightTower);

    // Crossbar main overhead box + diagonal strut accents
    const spanW = halfSpan * 2 + 85;
    const bridgeBeam = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(spanW, 130, 140)), darkMat);
    bridgeBeam.position.set(0, bridgeY, 0);
    bridgeBeam.castShadow = true;
    gantry.add(bridgeBeam);

    // Upper & lower steel rails
    const railGeom = trackGeom(new THREE.BoxGeometry(spanW, 24, 175));
    const topRail = new THREE.Mesh(railGeom, steelMat);
    topRail.position.set(0, bridgeY + 125, 0);
    const botRail = new THREE.Mesh(railGeom, steelMat);
    botRail.position.set(0, bridgeY - 72, 0);
    gantry.add(topRail, botRail);

    // Front & back sponsor/track-name banner facing approaching drivers
    const bannerGeom = trackGeom(new THREE.PlaneGeometry(Math.min(spanW - 220, 2900), 210));
    const bannerMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: bannerTexture,
        roughness: 0.35,
        metalness: 0.15,
      })
    );
    const frontBanner = new THREE.Mesh(bannerGeom, bannerMat);
    frontBanner.position.set(0, bridgeY + 30, -82);
    frontBanner.rotation.y = Math.PI; // face approaching driver looking toward +Z
    const backBanner = new THREE.Mesh(bannerGeom, bannerMat);
    backBanner.position.set(0, bridgeY + 30, 82);
    gantry.add(frontBanner, backBanner);

    if (includeStartLights) {
      // 5 suspended F1 starting light pods beneath the gantry
      const podGeom = trackGeom(new THREE.BoxGeometry(115, 195, 70));
      const bulbGeom = trackGeom(new THREE.CircleGeometry(28, 16));
      const redLitMat = trackMat(
        new THREE.MeshBasicMaterial({ color: "#ef4444" })
      );
      const redDimMat = trackMat(
        new THREE.MeshBasicMaterial({ color: "#450a0a" })
      );

      for (let i = -2; i <= 2; i++) {
        const pod = new THREE.Mesh(podGeom, darkMat);
        pod.position.set(i * 155, bridgeY - 170, -40);
        gantry.add(pod);

        // Two stacked lights per pod
        const upperBulb = new THREE.Mesh(bulbGeom, redLitMat);
        upperBulb.position.set(i * 155, bridgeY - 130, -76);
        upperBulb.rotation.y = Math.PI;
        const lowerBulb = new THREE.Mesh(bulbGeom, redDimMat);
        lowerBulb.position.set(i * 155, bridgeY - 205, -76);
        lowerBulb.rotation.y = Math.PI;
        gantry.add(upperBulb, lowerBulb);
      }
    }

    // Trackside corner banner pad on towers
    const padGeom = trackGeom(new THREE.BoxGeometry(110, 120, 180));
    const padMat = trackMat(
      new THREE.MeshStandardMaterial({ color: currentTrack.curbColorPrimary, roughness: 0.45 })
    );
    const lPad = new THREE.Mesh(padGeom, padMat);
    lPad.position.set(-halfSpan, 60, 0);
    const rPad = new THREE.Mesh(padGeom, padMat);
    rPad.position.set(halfSpan, 60, 0);
    gantry.add(lPad, rPad);

    return gantry;
  };

  // Primary Start/Finish Gantry positioned directly ahead of P1 pole position (z = 2200)
  // so the full staggered 2x2 F1 starting formation sits framed right behind the lights!
  group.add(buildGantry(11, true, gantryBannerTex));
  // Secondary overhead bridge further down the opening straight for cinematic speed parallax
  group.add(buildGantry(36, false, sponsorTextures[0]));

  // --- Tiered Spectator Grandstands (left side) & Pit Garage Complex (right side) ---
  const gsConcreteMat = trackMat(new THREE.MeshStandardMaterial({ color: "#334155", roughness: 0.85 }));
  const gsSteelMat = trackMat(new THREE.MeshStandardMaterial({ color: "#64748b", metalness: 0.82, roughness: 0.3 }));
  const gsRoofMat = trackMat(new THREE.MeshStandardMaterial({ color: "#f1f5f9", roughness: 0.4, metalness: 0.25 }));
  const gsCrowdMat = trackMat(new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.9 }));
  const gsGlassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: "#0f172a", metalness: 0.9, roughness: 0.12 })
  );

  const createTieredGrandstand = (pos: THREE.Vector3, lookAtTarget: THREE.Vector3, spTex: THREE.Texture) => {
    const gs = new THREE.Group();
    gs.position.copy(pos);

    const width = 1450;
    // Back concrete support structure
    const backWall = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(width, 460, 120)), gsConcreteMat);
    backWall.position.set(0, 230, -340);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    gs.add(backWall);

    // 6 stepped crowd seating tiers sloping up and away from track
    const tierCount = 6;
    for (let t = 0; t < tierCount; t++) {
      const h = 65 + t * 58;
      const z = 240 - t * 88;
      const tier = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(width - 20, h, 96)), gsCrowdMat);
      tier.position.set(0, h / 2, z);
      tier.castShadow = true;
      tier.receiveShadow = true;
      gs.add(tier);
    }

    // Angled cantilevered canopy roof
    const canopy = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(width + 60, 32, 720)), gsRoofMat);
    canopy.position.set(0, 560, -10);
    canopy.rotation.x = 0.08;
    canopy.castShadow = true;
    gs.add(canopy);

    // Diagonal canopy support trusses
    const strutGeom = trackGeom(new THREE.CylinderGeometry(16, 16, 560, 6));
    for (let sx = -620; sx <= 620; sx += 310) {
      const strut = new THREE.Mesh(strutGeom, gsSteelMat);
      strut.position.set(sx, 280, -310);
      strut.castShadow = true;
      gs.add(strut);
    }

    // Rooftop sponsor fascia board
    const fascia = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(width, 96, 20)),
      trackMat(new THREE.MeshStandardMaterial({ map: spTex, roughness: 0.4, metalness: 0.1 }))
    );
    fascia.position.set(0, 610, 330);
    gs.add(fascia);

    gs.lookAt(lookAtTarget);
    return gs;
  };

  for (const [idx, gi] of [10, 22, 34, 52].entries()) {
    const p = getPoint(gi);
    const r = boundaryVectors[gi % len].right;
    const gsPos = p.clone().addScaledVector(r, -(wBarrier + 640));
    const lookTarget = p.clone().addScaledVector(r, roadWidth);
    group.add(createTieredGrandstand(gsPos, lookTarget, sponsorTextures[idx % sponsorTextures.length]));
  }

  // Modern Pit Lane Garages & Control Tower on right side of start straight
  const createPitBuilding = (pos: THREE.Vector3, lookAtTarget: THREE.Vector3) => {
    const pit = new THREE.Group();
    pit.position.copy(pos);

    const w = 1650;
    const base = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(w, 260, 420)), gsRoofMat);
    base.position.set(0, 130, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    pit.add(base);

    // Dark recessed garage bay doors facing the track
    const bayGeom = trackGeom(new THREE.BoxGeometry(190, 125, 16));
    const bayMat = trackMat(new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.6 }));
    for (let bx = -660; bx <= 660; bx += 220) {
      const bay = new THREE.Mesh(bayGeom, bayMat);
      bay.position.set(bx, 64, 212);
      pit.add(bay);
    }

    // Upper hospitality VIP glass strip
    const glassStrip = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(w - 40, 82, 16)), gsGlassMat);
    glassStrip.position.set(0, 200, 212);
    pit.add(glassStrip);

    // Track accent roof trim
    const trim = new THREE.Mesh(
      trackGeom(new THREE.BoxGeometry(w + 20, 22, 440)),
      trackMat(new THREE.MeshStandardMaterial({ color: currentTrack.curbColorPrimary, roughness: 0.45 }))
    );
    trim.position.set(0, 270, 0);
    pit.add(trim);

    pit.lookAt(lookAtTarget);
    return pit;
  };

  for (const pi of [12, 26]) {
    const p = getPoint(pi);
    const r = boundaryVectors[pi % len].right;
    const pitPos = p.clone().addScaledVector(r, wBarrier + 560);
    const lookTarget = p.clone().addScaledVector(r, -roadWidth);
    group.add(createPitBuilding(pitPos, lookTarget));
  }

  // --- Trackside Sponsor Billboards & Automatic Corner Braking Boards ---
  const bbPoleGeom = trackGeom(new THREE.CylinderGeometry(14, 16, 260, 6));
  const bbBoardGeom = trackGeom(new THREE.BoxGeometry(560, 195, 22));
  const bbFrameMat = trackMat(
    new THREE.MeshStandardMaterial({ color: "#1e293b", metalness: 0.72, roughness: 0.4 })
  );
  const sponsorMats = sponsorTextures.map((t) =>
    trackMat(new THREE.MeshStandardMaterial({ map: t, roughness: 0.35, metalness: 0.12 }))
  );

  // Use curated spacing along the whole track
  for (let i = 16; i < len; i += 28) {
    const side = (Math.floor(i / 28) % 2 === 0 ? 1 : -1);
    const p = getPoint(i);
    const r = boundaryVectors[i % len].right;
    const d = boundaryVectors[i % len].dir;

    const bb = new THREE.Group();
    bb.position.copy(p).addScaledVector(r, side * (wBarrier + 170));
    bb.lookAt(bb.position.clone().sub(d));

    const lPole = new THREE.Mesh(bbPoleGeom, bbFrameMat);
    lPole.position.set(-190, 130, 0);
    const rPole = new THREE.Mesh(bbPoleGeom, bbFrameMat);
    rPole.position.set(190, 130, 0);

    const spIdx = Math.floor(i / 28) % sponsorMats.length;
    const board = new THREE.Mesh(bbBoardGeom, [
      bbFrameMat, bbFrameMat, bbFrameMat, bbFrameMat, sponsorMats[spIdx], sponsorMats[spIdx],
    ]);
    board.position.set(0, 210, 0);
    board.castShadow = true;

    bb.add(lPole, rPole, board);
    group.add(bb);
  }

  // Braking distance marker boards (150m, 100m, 50m) entering sharper curves
  const distBoardGeom = trackGeom(new THREE.BoxGeometry(170, 125, 16));
  const distPoleGeom = trackGeom(new THREE.CylinderGeometry(8, 8, 120, 6));
  const distMats = {
    "150": trackMat(new THREE.MeshStandardMaterial({ map: distTextures["150"], roughness: 0.4 })),
    "100": trackMat(new THREE.MeshStandardMaterial({ map: distTextures["100"], roughness: 0.4 })),
    "50": trackMat(new THREE.MeshStandardMaterial({ map: distTextures["50"], roughness: 0.4 })),
  };
  let lastBrakeSeg = -100;
  for (let i = 45; i < len - 20; i++) {
    const prevCurve = Math.abs(segments[i - 1].curve);
    const curCurve = Math.abs(segments[i].curve);
    if (curCurve > 2.1 && prevCurve <= 2.1 && i - lastBrakeSeg > 55) {
      lastBrakeSeg = i;
      const outside = segments[i].curve > 0 ? -1 : 1;
      for (const [label, offsetSegs] of [
        ["150", 18],
        ["100", 12],
        ["50", 6],
      ] as const) {
        const bi = Math.max(0, i - offsetSegs);
        const p = getPoint(bi);
        const r = boundaryVectors[bi % len].right;
        const d = boundaryVectors[bi % len].dir;
        const bGroup = new THREE.Group();
        bGroup.position.copy(p).addScaledVector(r, outside * (wBarrier + 95));
        bGroup.lookAt(bGroup.position.clone().sub(d));

        const pole = new THREE.Mesh(distPoleGeom, bbFrameMat);
        pole.position.y = 60;
        const mat = distMats[label];
        const board = new THREE.Mesh(distBoardGeom, [bbFrameMat, bbFrameMat, bbFrameMat, bbFrameMat, mat, bbFrameMat]);
        board.position.y = 140;
        bGroup.add(pole, board);
        group.add(bGroup);
      }
    }
  }

  // --- Instanced Tall Circuit Floodlight Poles ---
  const lightStep = 40;
  const lightCount = Math.floor(len / lightStep);
  const poleHGeom = trackGeom(new THREE.CylinderGeometry(12, 22, 680, 6));
  poleHGeom.translate(0, 340, 0);
  const headGeom = trackGeom(new THREE.BoxGeometry(110, 34, 48));
  const headMat = trackMat(new THREE.MeshBasicMaterial({ color: "#fefce8" }));
  const lightPoleInst = new THREE.InstancedMesh(poleHGeom, gsSteelMat, lightCount);
  const lightHeadInst = new THREE.InstancedMesh(headGeom, headMat, lightCount);

  let lIdx = 0;
  for (let i = 15; i < len && lIdx < lightCount; i += lightStep) {
    const side = lIdx % 2 === 0 ? -1 : 1;
    const p = getPoint(i);
    const r = boundaryVectors[i % len].right;
    const pos = p.clone().addScaledVector(r, side * (wBarrier + 135));
    dummy.position.copy(pos);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lightPoleInst.setMatrixAt(lIdx, dummy.matrix);

    dummy.position.copy(pos).addScaledVector(r, -side * 42);
    dummy.position.y += 675;
    dummy.updateMatrix();
    lightHeadInst.setMatrixAt(lIdx, dummy.matrix);
    lIdx++;
  }
  lightPoleInst.count = lIdx;
  lightHeadInst.count = lIdx;
  lightPoleInst.instanceMatrix.needsUpdate = true;
  lightHeadInst.instanceMatrix.needsUpdate = true;
  group.add(lightPoleInst, lightHeadInst);

  // --- Instanced Multi-Tier Realistic Forest (Trunks + 3 Conifer Tiers + Broadleaf Clusters) ---
  const maxTrees = Math.min(2600, Math.floor(len * 0.52 * palette.treeDensity));
  const trunkGeom = trackGeom(new THREE.CylinderGeometry(18, 28, 170, 6));
  trunkGeom.translate(0, 85, 0);
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: palette.trunkColor, roughness: 0.96 }));

  const tier1Geom = trackGeom(new THREE.ConeGeometry(165, 250, 7));
  tier1Geom.translate(0, 220, 0);
  const tier2Geom = trackGeom(new THREE.ConeGeometry(130, 240, 7));
  tier2Geom.translate(0, 345, 0);
  const tier3Geom = trackGeom(new THREE.ConeGeometry(88, 210, 7));
  tier3Geom.translate(0, 465, 0);

  const canopyGeom = trackGeom(new THREE.IcosahedronGeometry(145, 0));
  canopyGeom.translate(0, 260, 0);

  const leafBaseMat = trackMat(new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.93, metalness: 0.02 }));
  const trunkInst = new THREE.InstancedMesh(trunkGeom, trunkMat, maxTrees);
  const t1Inst = new THREE.InstancedMesh(tier1Geom, leafBaseMat, maxTrees);
  const t2Inst = new THREE.InstancedMesh(tier2Geom, leafBaseMat, maxTrees);
  const t3Inst = new THREE.InstancedMesh(tier3Geom, leafBaseMat, maxTrees);
  const broadleafInst = new THREE.InstancedMesh(canopyGeom, leafBaseMat, Math.floor(maxTrees * 0.45));

  const shadeColors = palette.treeShades.map((hex) => new THREE.Color(hex));
  const tempColor = new THREE.Color();

  let pineIdx = 0;
  let broadIdx = 0;
  const maxBroad = broadleafInst.count;

  for (let i = 0; i < len && pineIdx < maxTrees; i += 2) {
    // Keep start/finish approach, grandstand & pit garage corridor uncluttered across the lap seam
    const inGrandstandZone = i >= len - 12 || i <= 62;

    const p = getPoint(i);
    const r = boundaryVectors[i % len].right;

    // 1–2 trees per step across both sides of the circuit
    const attempts = rand() < palette.treeDensity * 0.65 ? 2 : 1;
    for (let a = 0; a < attempts && pineIdx < maxTrees; a++) {
      const side = rand() > 0.5 ? 1 : -1;
      const minDist = inGrandstandZone ? wBarrier + 1350 : wBarrier + 320;
      const dist = minDist + rand() * 3400;
      const sc = 0.85 + rand() * 0.72;

      const x = p.x + r.x * side * dist;
      const z = p.z + r.z * side * dist;
      const y = p.y - 3;

      const isBroadleaf = rand() < 0.32 && broadIdx < maxBroad;
      const baseShade = shadeColors[Math.floor(rand() * shadeColors.length)];
      tempColor.copy(baseShade).offsetHSL((rand() - 0.5) * 0.03, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.07);

      if (isBroadleaf) {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(sc * (0.95 + rand() * 0.3), sc * (0.85 + rand() * 0.25), sc * (0.95 + rand() * 0.3));
        dummy.updateMatrix();
        trunkInst.setMatrixAt(pineIdx, dummy.matrix); // reuse trunk pool
        broadleafInst.setMatrixAt(broadIdx, dummy.matrix);
        broadleafInst.setColorAt(broadIdx, tempColor);
        broadIdx++;
        // Hide conifer tiers for this slot by zeroing scale
        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        t1Inst.setMatrixAt(pineIdx, dummy.matrix);
        t2Inst.setMatrixAt(pineIdx, dummy.matrix);
        t3Inst.setMatrixAt(pineIdx, dummy.matrix);
        pineIdx++;
      } else {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(sc, sc * (0.9 + rand() * 0.35), sc);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(pineIdx, dummy.matrix);
        t1Inst.setMatrixAt(pineIdx, dummy.matrix);
        t2Inst.setMatrixAt(pineIdx, dummy.matrix);
        t3Inst.setMatrixAt(pineIdx, dummy.matrix);
        t1Inst.setColorAt(pineIdx, tempColor);
        t2Inst.setColorAt(pineIdx, tempColor);
        t3Inst.setColorAt(pineIdx, tempColor);
        pineIdx++;
      }
    }
  }

  trunkInst.count = pineIdx;
  t1Inst.count = pineIdx;
  t2Inst.count = pineIdx;
  t3Inst.count = pineIdx;
  broadleafInst.count = broadIdx;

  trunkInst.instanceMatrix.needsUpdate = true;
  t1Inst.instanceMatrix.needsUpdate = true;
  t2Inst.instanceMatrix.needsUpdate = true;
  t3Inst.instanceMatrix.needsUpdate = true;
  broadleafInst.instanceMatrix.needsUpdate = true;
  if (t1Inst.instanceColor) t1Inst.instanceColor.needsUpdate = true;
  if (t2Inst.instanceColor) t2Inst.instanceColor.needsUpdate = true;
  if (t3Inst.instanceColor) t3Inst.instanceColor.needsUpdate = true;
  if (broadleafInst.instanceColor) broadleafInst.instanceColor.needsUpdate = true;

  group.add(trunkInst, t1Inst, t2Inst, t3Inst, broadleafInst);

  // --- Distant Layered Hills & Mountain Ridges flanking the circuit ---
  const hillGeom = trackGeom(new THREE.ConeGeometry(1, 1, 7));
  hillGeom.translate(0, 0.45, 0);
  const hillMatA = trackMat(
    new THREE.MeshStandardMaterial({ color: palette.hillColors[0], roughness: 0.96, metalness: 0.01, flatShading: true })
  );
  const hillMatB = trackMat(
    new THREE.MeshStandardMaterial({ color: palette.hillColors[1], roughness: 0.96, metalness: 0.01, flatShading: true })
  );

  const hillCount = 52;
  const hillInstA = new THREE.InstancedMesh(hillGeom, hillMatA, Math.ceil(hillCount / 2));
  const hillInstB = new THREE.InstancedMesh(hillGeom, hillMatB, Math.floor(hillCount / 2));
  let hA = 0;
  let hB = 0;

  for (let i = 0; i < hillCount; i++) {
    const segIdx = Math.floor((i / hillCount) * len);
    const side = i % 2 === 0 ? -1 : 1;
    const p = getPoint(segIdx);
    const r = boundaryVectors[segIdx % len].right;
    const dist = 12500 + rand() * 9500;
    const widthXZ = 5200 + rand() * 5800;
    const height = currentTrack.id === "bathurst" ? 3200 + rand() * 3400 : 2100 + rand() * 2900;

    dummy.position.copy(p).addScaledVector(r, side * dist);
    dummy.position.y = p.y - 250;
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(widthXZ, height, widthXZ * (0.7 + rand() * 0.5));
    dummy.updateMatrix();

    if (i % 2 === 0 && hA < hillInstA.count) {
      hillInstA.setMatrixAt(hA++, dummy.matrix);
    } else if (hB < hillInstB.count) {
      hillInstB.setMatrixAt(hB++, dummy.matrix);
    }
  }
  hillInstA.count = hA;
  hillInstB.count = hB;
  hillInstA.instanceMatrix.needsUpdate = true;
  hillInstB.instanceMatrix.needsUpdate = true;
  group.add(hillInstA, hillInstB);

  scene.add(group);

  // Seamless lap-wrap clones (share all GPU geometries, materials, and textures)
  // so the next lap stretches continuously beyond the finish line and the final straight
  // continues behind the start line with zero visual cliff or pop.
  const totalTrackLengthZ = len * segmentLength;
  const seamWindow = 50000; // slightly wider than camera.far (45000)

  const headClone = group.clone(true);
  headClone.position.z = totalTrackLengthZ;
  headClone.visible = false;
  headClone.updateMatrixWorld(true);
  scene.add(headClone);

  const tailClone = group.clone(true);
  tailClone.position.z = -totalTrackLengthZ;
  tailClone.visible = true;
  tailClone.updateMatrixWorld(true);
  scene.add(tailClone);

  const updateLapSeam = (playerWrappedZ: number) => {
    headClone.visible = playerWrappedZ >= totalTrackLengthZ - seamWindow;
    tailClone.visible = playerWrappedZ <= seamWindow;
  };

  return {
    group,
    updateLapSeam,
    dispose: () => {
      scene.remove(group);
      scene.remove(headClone);
      scene.remove(tailClone);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
