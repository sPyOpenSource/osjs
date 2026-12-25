import * as THREE from "three";

export interface Weapon3DInstance {
  rootGroup: THREE.Group;
  type: "pistol" | "shotgun" | "plasma";
  slideMesh?: THREE.Group;
  pumpMesh?: THREE.Group;
  magMesh?: THREE.Group;
  plasmaCoreMesh?: THREE.Mesh;
  topProng?: THREE.Group;
  bottomProng?: THREE.Group;
  muzzleFlashMesh: THREE.Group;
  muzzleLight: THREE.PointLight;
  laserMesh?: THREE.Line;
  laserLensMesh?: THREE.Object3D;
  laserLensMat?: THREE.MeshBasicMaterial;
  updateAmmoDisplay?: (ammo: number) => void;
  dispose: () => void;
}

// Procedural texture generator for gunmetal brushing & carbon grip pattern
function createGripTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, 128, 128);
    // Stippling diamond grid
    ctx.fillStyle = "#1f2937";
    for (let y = 0; y < 128; y += 4) {
      for (let x = 0; x < 128; x += 4) {
        if ((x + y) % 8 === 0) {
          ctx.fillRect(x, y, 2, 2);
        }
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Procedural hazard stripes for shotgun receiver
function createHazardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#09090b";
    ctx.fillRect(0, 0, 128, 32);
    ctx.fillStyle = "#f59e0b";
    for (let x = -32; x < 160; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 12, 0);
      ctx.lineTo(x + 24, 32);
      ctx.lineTo(x + 12, 32);
      ctx.closePath();
      ctx.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Procedural dynamic digital ammo HUD on the pistol's rear sight plate
function createAmmoDisplayTexture(): { texture: THREE.CanvasTexture; update: (val: number) => void } {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");

  const update = (val: number) => {
    if (!ctx) return;
    ctx.fillStyle = "#020617";
    ctx.fillRect(0, 0, 128, 64);

    // Glowing border
    ctx.strokeStyle = "#0891b2";
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 120, 56);

    // Digital readout
    ctx.fillStyle = "#22d3ee";
    ctx.font = "bold 34px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "#06b6d4";
    ctx.shadowBlur = 10;
    const text = String(Math.max(0, val)).padStart(2, "0");
    ctx.fillText(text, 64, 34);
    ctx.shadowBlur = 0;
    texture.needsUpdate = true;
  };

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  update(99);

  return { texture, update };
}

// Build 3D Muzzle Flash Geometry (Universal for FPS Viewmodels)
function createMuzzleFlashMesh(colorHex: number, scale = 1.0): { group: THREE.Group; light: THREE.PointLight } {
  const group = new THREE.Group();

  const flashMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 1.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Center white-hot fireball
  const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.04 * scale, 8, 8), coreMat);
  group.add(coreMesh);

  // Cross 4-point star burst flares
  const starGeo = new THREE.ConeGeometry(0.06 * scale, 0.22 * scale, 4);
  const angles = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2];
  angles.forEach((ang) => {
    const spike = new THREE.Mesh(starGeo, flashMat);
    spike.rotation.z = ang;
    spike.rotation.x = Math.PI / 2;
    spike.position.z = -0.06 * scale;
    group.add(spike);
  });

  // Forward blast cone
  const forwardCone = new THREE.Mesh(new THREE.ConeGeometry(0.07 * scale, 0.28 * scale, 8), flashMat);
  forwardCone.rotation.x = -Math.PI / 2;
  forwardCone.position.z = -0.12 * scale;
  group.add(forwardCone);

  const light = new THREE.PointLight(colorHex, 0, 4);
  group.add(light);

  group.visible = false;
  return { group, light };
}

/**
 * 1. GAUSS-PISTOL C12 (3D PROCEDURAL VIEWMODEL)
 * Features: High-detail titanium receiver, textured cyber-grip, detachable battery mag,
 * blowback slide with moving breach, cyan induction coils, digital ammo sight display,
 * and under-barrel laser targeting module.
 */
export function buildPistol3D(): Weapon3DInstance {
  const root = new THREE.Group();
  root.name = "pistol_root";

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

  const gripTex = createGripTexture();
  const { texture: ammoTex, update: updateAmmo } = createAmmoDisplayTexture();

  // Materials
  const frameMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.85,
      roughness: 0.3,
    })
  );
  const gripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      map: gripTex,
      metalness: 0.2,
      roughness: 0.85,
    })
  );
  const slideMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.95,
      roughness: 0.18,
    })
  );
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.98,
      roughness: 0.12,
    })
  );
  const cyanEmissiveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.6,
      metalness: 0.5,
      roughness: 0.2,
    })
  );

  // A. LOWER RECEIVER FRAME
  const frameMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.046, 0.065, 0.21)), frameMat);
  frameMesh.position.set(0, 0, 0);
  root.add(frameMesh);

  // B. ERGONOMIC PISTOL GRIP (Angled back realistically)
  const gripGroup = new THREE.Group();
  const gripMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.042, 0.15, 0.062)), gripMat);
  gripMesh.position.set(0, -0.075, 0);
  gripGroup.add(gripMesh);

  // Cyber grip accent panels
  const panelGeo = trackGeom(new THREE.BoxGeometry(0.005, 0.11, 0.045));
  const leftPanel = new THREE.Mesh(panelGeo, frameMat);
  leftPanel.position.set(-0.022, -0.075, 0);
  const rightPanel = new THREE.Mesh(panelGeo, frameMat);
  rightPanel.position.set(0.022, -0.075, 0);
  gripGroup.add(leftPanel);
  gripGroup.add(rightPanel);

  // Trigger Guard Loop
  const guardGeo = trackGeom(new THREE.TorusGeometry(0.028, 0.0045, 6, 16, Math.PI));
  const guardMesh = new THREE.Mesh(guardGeo, frameMat);
  guardMesh.rotation.y = Math.PI / 2;
  guardMesh.rotation.x = -Math.PI / 2;
  guardMesh.position.set(0, -0.035, -0.045);
  root.add(guardMesh);

  // Metallic Trigger
  const triggerGeo = trackGeom(new THREE.BoxGeometry(0.006, 0.022, 0.008));
  const triggerMesh = new THREE.Mesh(triggerGeo, cyanEmissiveMat);
  triggerMesh.rotation.x = 0.2;
  triggerMesh.position.set(0, -0.028, -0.038);
  root.add(triggerMesh);

  // Battery Magazine Base
  const magGroup = new THREE.Group();
  const magBaseMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.044, 0.014, 0.068)), frameMat);
  magBaseMesh.position.set(0, -0.155, 0);
  magGroup.add(magBaseMesh);

  // Status LED on Mag Base
  const ledMesh = new THREE.Mesh(
    trackGeom(new THREE.SphereGeometry(0.004, 8, 8)),
    cyanEmissiveMat
  );
  ledMesh.position.set(0, -0.162, 0.028);
  magGroup.add(ledMesh);
  gripGroup.add(magGroup);

  gripGroup.rotation.x = -0.32; // Ergonomic 18-degree backward rake
  gripGroup.position.set(0, -0.025, 0.05);
  root.add(gripGroup);

  // C. UNDER-BARREL TACTICAL RAIL & TARGETING LASER
  const railMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.034, 0.02, 0.1)), frameMat);
  railMesh.position.set(0, -0.038, -0.05);
  root.add(railMesh);

  const laserEmitter = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.006, 0.006, 0.03, 10)), chromeMat);
  laserEmitter.rotation.x = Math.PI / 2;
  laserEmitter.position.set(0, -0.038, -0.1);
  root.add(laserEmitter);

  const laserLensMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
    })
  );
  const laserLens = new THREE.Mesh(trackGeom(new THREE.SphereGeometry(0.004, 8, 8)), laserLensMat);
  laserLens.position.set(0, -0.038, -0.116);
  root.add(laserLens);

  // D. BLOWBACK SLIDE ASSEMBLY (Moves along Z when fired)
  const slideGroup = new THREE.Group();
  slideGroup.name = "slide_group";

  // Slide Body
  const slideMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.048, 0.044, 0.23)), slideMat);
  slideMesh.position.set(0, 0.042, 0);
  slideGroup.add(slideMesh);

  // Rear Slide Grip Serrations
  for (let i = 0; i < 4; i++) {
    const serration = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.05, 0.035, 0.006)), chromeMat);
    serration.position.set(0, 0.042, 0.06 + i * 0.014);
    slideGroup.add(serration);
  }

  // Gauss Induction Coils on top
  for (let i = 0; i < 4; i++) {
    const coil = new THREE.Mesh(trackGeom(new THREE.TorusGeometry(0.015, 0.003, 6, 12)), cyanEmissiveMat);
    coil.position.set(0, 0.065, -0.04 + i * 0.024);
    slideGroup.add(coil);
  }

  // Muzzle Brake / Compensator with porting vents
  const compMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.05, 0.046, 0.04)), chromeMat);
  compMesh.position.set(0, 0.042, -0.13);
  slideGroup.add(compMesh);

  // Barrel Bore opening
  const boreMesh = new THREE.Mesh(
    trackGeom(new THREE.CylinderGeometry(0.01, 0.01, 0.03, 12)),
    trackMat(new THREE.MeshBasicMaterial({ color: 0x020617 }))
  );
  boreMesh.rotation.x = Math.PI / 2;
  boreMesh.position.set(0, 0.042, -0.145);
  slideGroup.add(boreMesh);

  // Digital Ammo Display HUD on Rear Slide Bevel
  const ammoDisplayMesh = new THREE.Mesh(
    trackGeom(new THREE.PlaneGeometry(0.032, 0.018)),
    trackMat(new THREE.MeshBasicMaterial({ map: ammoTex }))
  );
  ammoDisplayMesh.rotation.x = -0.4;
  ammoDisplayMesh.position.set(0, 0.062, 0.108);
  slideGroup.add(ammoDisplayMesh);

  root.add(slideGroup);

  // E. 3D MUZZLE FLASH
  const { group: flashGroup, light: muzzleLight } = createMuzzleFlashMesh(0x22d3ee, 1.0);
  flashGroup.position.set(0, 0.042, -0.16);
  root.add(flashGroup);

  return {
    rootGroup: root,
    type: "pistol",
    slideMesh: slideGroup,
    magMesh: magGroup,
    muzzleFlashMesh: flashGroup,
    muzzleLight,
    laserLensMesh: laserLens,
    laserLensMat,
    updateAmmoDisplay: updateAmmo,
    dispose: () => {
      gripTex.dispose();
      ammoTex.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/**
 * 2. FLAK-SHOTGUN S8 (3D PROCEDURAL VIEWMODEL)
 * Features: Massive dual over-under heavy cast steel barrels, perforated heat shield rib,
 * heavy steel receiver with hazard markings, combat stock with rubber recoil pad,
 * moving grooved polymer pump fore-end on guide rods, exposed brass-rimmed shell,
 * and high-intensity fiery muzzle fireball.
 */
export function buildShotgun3D(): Weapon3DInstance {
  const root = new THREE.Group();
  root.name = "shotgun_root";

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

  const hazardTex = createHazardTexture();

  // Materials
  const receiverMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x27272a,
      metalness: 0.8,
      roughness: 0.38,
    })
  );
  const barrelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x18181b,
      metalness: 0.95,
      roughness: 0.16,
    })
  );
  const stockMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1c1917,
      metalness: 0.15,
      roughness: 0.9,
    })
  );
  const pumpMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262626,
      metalness: 0.3,
      roughness: 0.75,
    })
  );
  const steelGuideMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x71717a,
      metalness: 0.98,
      roughness: 0.1,
    })
  );
  const hazardMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: hazardTex,
    })
  );
  const shellRedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.4,
      metalness: 0.1,
    })
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      metalness: 0.92,
      roughness: 0.2,
    })
  );

  // A. RECEIVER BODY
  const receiverMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.068, 0.088, 0.28)), receiverMat);
  receiverMesh.position.set(0, 0, 0);
  root.add(receiverMesh);

  // Hazard warning decals on both sides of receiver
  const hazardMeshLeft = new THREE.Mesh(trackGeom(new THREE.PlaneGeometry(0.12, 0.024)), hazardMat);
  hazardMeshLeft.rotation.y = -Math.PI / 2;
  hazardMeshLeft.position.set(-0.035, 0.018, 0);
  root.add(hazardMeshLeft);

  const hazardMeshRight = new THREE.Mesh(trackGeom(new THREE.PlaneGeometry(0.12, 0.024)), hazardMat);
  hazardMeshRight.rotation.y = Math.PI / 2;
  hazardMeshRight.position.set(0.035, 0.018, 0);
  root.add(hazardMeshRight);

  // B. TACTICAL COMBAT STOCK & PISTOL GRIP
  const stockGroup = new THREE.Group();
  const stockMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.048, 0.08, 0.22)), stockMat);
  stockMesh.position.set(0, -0.04, 0.22);
  stockGroup.add(stockMesh);

  // Rubberized Butt-Pad
  const padMesh = new THREE.Mesh(
    trackGeom(new THREE.BoxGeometry(0.052, 0.11, 0.03)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x09090b, roughness: 0.98 }))
  );
  padMesh.position.set(0, -0.045, 0.33);
  stockGroup.add(padMesh);
  root.add(stockGroup);

  // C. DUAL HEAVY OVER-UNDER BARRELS
  const barrelLen = 0.46;
  const topBarrel = new THREE.Mesh(
    trackGeom(new THREE.CylinderGeometry(0.018, 0.018, barrelLen, 16)),
    barrelMat
  );
  topBarrel.rotation.x = Math.PI / 2;
  topBarrel.position.set(0, 0.024, -0.32);
  root.add(topBarrel);

  const bottomBarrel = new THREE.Mesh(
    trackGeom(new THREE.CylinderGeometry(0.018, 0.018, barrelLen, 16)),
    barrelMat
  );
  bottomBarrel.rotation.x = Math.PI / 2;
  bottomBarrel.position.set(0, -0.016, -0.32);
  root.add(bottomBarrel);

  // Heavy Muzzle Choke Crowns
  const topChoke = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.022, 0.02, 0.04, 16)), brassMat);
  topChoke.rotation.x = Math.PI / 2;
  topChoke.position.set(0, 0.024, -0.54);
  root.add(topChoke);

  const bottomChoke = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.022, 0.02, 0.04, 16)), brassMat);
  bottomChoke.rotation.x = Math.PI / 2;
  bottomChoke.position.set(0, -0.016, -0.54);
  root.add(bottomChoke);

  // Barrel Bore openings
  const boreMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x09090b }));
  const topBore = new THREE.Mesh(trackGeom(new THREE.CircleGeometry(0.014, 16)), boreMat);
  topBore.position.set(0, 0.024, -0.561);
  root.add(topBore);

  const bottomBore = new THREE.Mesh(trackGeom(new THREE.CircleGeometry(0.014, 16)), boreMat);
  bottomBore.position.set(0, -0.016, -0.561);
  root.add(bottomBore);

  // Perforated Barrel Heat Shield
  const shieldMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.052, 0.014, 0.32)), steelGuideMat);
  shieldMesh.position.set(0, 0.046, -0.32);
  root.add(shieldMesh);

  // D. EXPOSED CHAMBER & 12-GAUGE BUCKSHOT SHELL
  const shellMesh = new THREE.Group();
  const shellBody = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 12)), shellRedMat);
  shellBody.rotation.x = Math.PI / 2;
  shellMesh.add(shellBody);
  const shellBrass = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.0125, 0.0125, 0.016, 12)), brassMat);
  shellBrass.rotation.x = Math.PI / 2;
  shellBrass.position.z = 0.025;
  shellMesh.add(shellBrass);
  shellMesh.position.set(0.026, 0.018, 0.04);
  root.add(shellMesh);

  // E. PUMP ACTION FORE-END (Slides along Z on guides during pump animation)
  const pumpGroup = new THREE.Group();
  pumpGroup.name = "pump_group";

  // Guide rails
  const guideL = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.004, 0.004, 0.32, 8)), steelGuideMat);
  guideL.rotation.x = Math.PI / 2;
  guideL.position.set(-0.026, -0.016, 0);
  pumpGroup.add(guideL);

  const guideR = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.004, 0.004, 0.32, 8)), steelGuideMat);
  guideR.rotation.x = Math.PI / 2;
  guideR.position.set(0.026, -0.016, 0);
  pumpGroup.add(guideR);

  // Ribbed Pump Handle
  const pumpHandle = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.062, 0.062, 0.16)), pumpMat);
  pumpHandle.position.set(0, -0.022, 0);
  pumpGroup.add(pumpHandle);

  // Pump grip grooves
  for (let i = 0; i < 5; i++) {
    const groove = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.065, 0.065, 0.01)), receiverMat);
    groove.position.set(0, -0.022, -0.05 + i * 0.025);
    pumpGroup.add(groove);
  }

  pumpGroup.position.set(0, 0, -0.3);
  root.add(pumpGroup);

  // F. 3D MUZZLE FLASH (Heavy Fiery Burst)
  const { group: flashGroup, light: muzzleLight } = createMuzzleFlashMesh(0xf97316, 1.6);
  flashGroup.position.set(0, 0.005, -0.58);
  root.add(flashGroup);

  return {
    rootGroup: root,
    type: "shotgun",
    pumpMesh: pumpGroup,
    muzzleFlashMesh: flashGroup,
    muzzleLight,
    dispose: () => {
      hazardTex.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/**
 * 3. PLASMA PULSAR M4 (3D PROCEDURAL VIEWMODEL)
 * Features: Obsidian titanium carbine chassis, glowing purple circuit conduits,
 * transparent glass containment cylinder with spinning, pulsing 3D plasma crystal core,
 * concentric magnetic accelerator rings, articulated magnetic emitter prongs
 * that flare open on trigger pull, and brilliant ionization corona discharge flash.
 */
export function buildPlasma3D(): Weapon3DInstance {
  const root = new THREE.Group();
  root.name = "plasma_root";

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

  // Materials
  const chassisMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.8,
      roughness: 0.22,
    })
  );
  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x312e81,
      metalness: 0.9,
      roughness: 0.2,
    })
  );
  const ringMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4338ca,
      metalness: 0.95,
      roughness: 0.12,
    })
  );
  const purpleNeonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0xd946ef,
      emissiveIntensity: 2.2,
      roughness: 0.15,
      metalness: 0.6,
    })
  );
  const cyanNeonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x22d3ee,
      emissiveIntensity: 2.0,
      roughness: 0.15,
      metalness: 0.6,
    })
  );
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1e1b4b,
      roughness: 0.05,
      metalness: 0.1,
      transmission: 0.92,
      thickness: 0.05,
      transparent: true,
      opacity: 0.65,
    })
  );

  // A. MAIN CHASSIS BODY
  const chassisMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.065, 0.09, 0.28)), chassisMat);
  chassisMesh.position.set(0, 0, 0);
  root.add(chassisMesh);

  // Glowing side circuit stripes
  const circuitL = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.004, 0.016, 0.22)), purpleNeonMat);
  circuitL.position.set(-0.034, 0.01, 0);
  root.add(circuitL);

  const circuitR = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.004, 0.016, 0.22)), purpleNeonMat);
  circuitR.position.set(0.034, 0.01, 0);
  root.add(circuitR);

  // Futuristic Angled Stock
  const stockMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.046, 0.075, 0.22)), accentMat);
  stockMesh.rotation.x = 0.18;
  stockMesh.position.set(0, -0.04, 0.21);
  root.add(stockMesh);

  // Futuristic Pistol Grip
  const gripMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.042, 0.14, 0.058)), chassisMat);
  gripMesh.rotation.x = -0.35;
  gripMesh.position.set(0, -0.095, 0.06);
  root.add(gripMesh);

  // B. TRANSPARENT PLASMA CONTAINMENT CHAMBER
  const glassCylinder = new THREE.Mesh(
    trackGeom(new THREE.CylinderGeometry(0.032, 0.032, 0.2, 16)),
    glassMat
  );
  glassCylinder.rotation.x = Math.PI / 2;
  glassCylinder.position.set(0, 0.024, -0.24);
  root.add(glassCylinder);

  // C. INNER FLOATING PLASMA CORE (Pulsing, rotating crystal)
  const coreMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xd946ef,
      emissiveIntensity: 2.8,
      roughness: 0.1,
      metalness: 0.8,
    })
  );
  const plasmaCoreMesh = new THREE.Mesh(trackGeom(new THREE.IcosahedronGeometry(0.018, 1)), coreMat);
  plasmaCoreMesh.position.set(0, 0.024, -0.24);
  root.add(plasmaCoreMesh);

  // D. CONCENTRIC MAGNETIC ACCELERATOR RINGS
  const ringGeo = trackGeom(new THREE.TorusGeometry(0.038, 0.0045, 8, 16));
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(0, 0.024, -0.17 - i * 0.065);
    root.add(ring);

    // Glowing LED emitter dots on rings
    const dot = new THREE.Mesh(trackGeom(new THREE.SphereGeometry(0.004, 8, 8)), cyanNeonMat);
    dot.position.set(0, 0.066, -0.17 - i * 0.065);
    root.add(dot);
  }

  // Radiator Cooling Vents on Top
  for (let i = 0; i < 5; i++) {
    const fin = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.042, 0.014, 0.006)), accentMat);
    fin.position.set(0, 0.055, -0.06 + i * 0.026);
    root.add(fin);
  }

  // E. ARTICULATED MAGNETIC EMITTER PRONGS (Muzzle claws that expand during firing)
  const muzzleExtension = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.048, 0.05, 0.06)), chassisMat);
  muzzleExtension.position.set(0, 0.024, -0.37);
  root.add(muzzleExtension);

  const prongGeo = trackGeom(new THREE.ConeGeometry(0.014, 0.09, 4));

  // Top Prong (Pivots around its base)
  const topProngGroup = new THREE.Group();
  topProngGroup.position.set(0, 0.045, -0.38);
  const topProng = new THREE.Mesh(prongGeo, purpleNeonMat);
  topProng.rotation.x = -Math.PI / 2;
  topProng.position.set(0, 0, -0.045);
  topProngGroup.add(topProng);
  root.add(topProngGroup);

  // Bottom Prong (Pivots opposite around its base)
  const bottomProngGroup = new THREE.Group();
  bottomProngGroup.position.set(0, 0.003, -0.38);
  const bottomProng = new THREE.Mesh(prongGeo, purpleNeonMat);
  bottomProng.rotation.x = Math.PI / 2;
  bottomProng.position.set(0, 0, -0.045);
  bottomProngGroup.add(bottomProng);
  root.add(bottomProngGroup);

  // F. 3D MUZZLE FLASH (Electric Violet / Magenta Corona)
  const { group: flashGroup, light: muzzleLight } = createMuzzleFlashMesh(0xd946ef, 1.4);
  flashGroup.position.set(0, 0.024, -0.48);
  root.add(flashGroup);

  return {
    rootGroup: root,
    type: "plasma",
    plasmaCoreMesh,
    topProng: topProngGroup,
    bottomProng: bottomProngGroup,
    muzzleFlashMesh: flashGroup,
    muzzleLight,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
