// Web Audio API procedural synthesizer for the Battlefield Tactics FPS.
// Keeps state for sound toggling and lazily builds AudioContext on user interaction.

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let isMuted = false;

// Background ambient drone state variables
let ambientOsc: OscillatorNode | null = null;
let ambientOsc2: OscillatorNode | null = null;
let ambientGain: GainNode | null = null;

function ensureAudioGraph(): AudioContext | null {
  if (!audioCtx) {
    initAudioContext();
  }
  if (!audioCtx) return null;
  if (!masterGain) {
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.85;
    masterGain.connect(audioCtx.destination);
  }
  if (!noiseBuffer) {
    const length = Math.floor(audioCtx.sampleRate * 1.0);
    noiseBuffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockAudio() {
  if (isMuted) return;
  const ctx = ensureAudioGraph();
  if (!ctx) return;
  if (ctx.state === "running" && !ambientOsc) {
    startAmbientDrone();
  } else if (ctx.state === "suspended") {
    ctx
      .resume()
      .then(() => {
        if (!isMuted && !ambientOsc) startAmbientDrone();
      })
      .catch(() => {});
  }
}

export function setMuted(muted: boolean) {
  isMuted = muted;
  if (!muted) {
    ensureAudioGraph();
    startAmbientDrone();
  } else {
    stopAmbientDrone();
  }
}

export function getMuted(): boolean {
  return isMuted;
}

function initAudioContext() {
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  } catch (e) {
    console.warn("Failed to initialize AudioContext:", e);
  }
}

function playTone(freqStart: number, freqEnd: number, duration: number, type: OscillatorType = "sine", gainValStart = 0.1) {
  if (isMuted) return;
  const ctx = ensureAudioGraph();
  if (!ctx || !masterGain) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(1, freqStart), now);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), now + duration);
  }

  gainNode.gain.setValueAtTime(gainValStart, now);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gainNode);
  gainNode.connect(masterGain);

  osc.start(now);
  osc.stop(now + duration);
}

function playNoiseBurst(
  duration: number,
  gainValStart: number,
  filterType: BiquadFilterType = "bandpass",
  freqStart = 1200,
  freqEnd = 300,
  q = 1.0
) {
  if (isMuted) return;
  const ctx = ensureAudioGraph();
  if (!ctx || !masterGain || !noiseBuffer) return;

  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.Q.setValueAtTime(q, now);
  filter.frequency.setValueAtTime(Math.max(20, freqStart), now);
  if (freqEnd !== freqStart) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
  }

  const gainNode = ctx.createGain();
  gainNode.gain.setValueAtTime(gainValStart, now);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  src.connect(filter);
  filter.connect(gainNode);
  gainNode.connect(masterGain);

  src.start(now);
  src.stop(now + duration);
}

// Crisp ballistic pop + subtle noise snap for pistol shots
export function playPistol() {
  if (isMuted) return;
  playTone(680, 120, 0.09, "triangle", 0.22);
  playNoiseBurst(0.075, 0.24, "bandpass", 2400, 700, 0.9);
}

// Deep, heavy overlapping blast + concussion roar for shotgun fire
export function playShotgun() {
  if (isMuted) return;
  playTone(190, 38, 0.28, "sawtooth", 0.26);
  playNoiseBurst(0.32, 0.36, "lowpass", 1900, 220, 0.7);
  setTimeout(() => {
    playNoiseBurst(0.14, 0.16, "bandpass", 3200, 900, 1.2);
  }, 15);
}

// Fast futuristic laser chime + energy crackle for Plasma gun
export function playPlasma() {
  if (isMuted) return;
  playTone(960, 2200, 0.11, "sine", 0.11);
  playTone(540, 180, 0.1, "sawtooth", 0.09);
  playNoiseBurst(0.06, 0.11, "highpass", 2600, 1400, 1.5);
}

// Tactile crisp hit marker tick when shots connect on enemies
export function playHitMarker() {
  if (isMuted) return;
  playTone(1850, 1100, 0.045, "triangle", 0.14);
}

// Crisp mechanical pump action (back then forward clack)
export function playPumpAction() {
  if (isMuted) return;
  // Slide back: friction click
  playTone(320, 180, 0.08, "triangle", 0.14);
  setTimeout(() => {
    // Heavy slide forward locking into battery
    playTone(180, 480, 0.07, "sawtooth", 0.16);
    setTimeout(() => {
      playTone(600, 250, 0.04, "triangle", 0.1);
    }, 40);
  }, 120);
}

// Metallic weapon cock / holster draw ready snap
export function playWeaponSwitch() {
  if (isMuted) return;
  playTone(450, 680, 0.06, "triangle", 0.1);
  setTimeout(() => {
    playTone(720, 320, 0.08, "sawtooth", 0.12);
  }, 60);
}

// Ejected brass / shell ping
export function playShellEject() {
  if (isMuted) return;
  playTone(1400, 1800, 0.04, "sine", 0.04);
}

// Multi-phase mechanical reload sounds
export function playReloadMechanical(phase: "start" | "insert" | "ready") {
  if (isMuted) return;
  if (phase === "start") {
    // Mag drop / breach open
    playTone(380, 190, 0.09, "sawtooth", 0.12);
  } else if (phase === "insert") {
    // Battery slam / shell insertion click
    playTone(280, 620, 0.08, "triangle", 0.15);
    setTimeout(() => {
      playTone(750, 950, 0.05, "sine", 0.08);
    }, 50);
  } else {
    // Slide rack / chamber ready
    playTone(520, 220, 0.09, "sawtooth", 0.15);
    setTimeout(() => {
      playTone(180, 120, 0.07, "triangle", 0.12);
    }, 70);
  }
}

// Combat selection chime
export function playSelect() {
  playTone(550, 750, 0.06, "sine", 0.05);
}

// Player movement stepping bob
export function playStep() {
  if (isMuted) return;
  playTone(85, 35, 0.055, "triangle", 0.06);
  playNoiseBurst(0.045, 0.055, "lowpass", 650, 200, 0.8);
}

// Heavy wall crash / kill impact
export function playExplosion() {
  if (isMuted) return;
  playTone(110, 22, 0.45, "sawtooth", 0.28);
  playNoiseBurst(0.55, 0.34, "lowpass", 1200, 140, 0.6);
}

// Deep impact oof when player takes damage
export function playOof() {
  playTone(140, 70, 0.18, "sawtooth", 0.25);
}

// Generic backup pickup chime
export function playPickup() {
  if (isMuted) return;
  playTone(440, 880, 0.15, "sine", 0.1);
  setTimeout(() => {
    playTone(660, 1320, 0.2, "sine", 0.08);
  }, 70);
}

// Specific Health powerup rising synthesizer chime
export function playHealthPickup() {
  if (isMuted) return;
  const notes = [440, 554.37, 659.25, 880]; // A major arpeggio
  notes.forEach((freq, idx) => {
    setTimeout(() => {
      playTone(freq, freq * 1.05, 0.2, "sine", 0.06);
    }, idx * 55);
  });
}

// Specific Ammunition mechanical clatter loading chime
export function playAmmoPickup() {
  if (isMuted) return;
  playTone(220, 440, 0.1, "triangle", 0.1);
  setTimeout(() => {
    playTone(380, 760, 0.12, "sawtooth", 0.08);
  }, 80);
}

// Specific Deflector Shield energy sweep glow
export function playShieldPickup() {
  if (isMuted) return;
  playTone(160, 960, 0.35, "sine", 0.1);
  setTimeout(() => {
    playTone(280, 1680, 0.25, "sine", 0.05);
  }, 45);
}

// Clicking action when attempting to fire with depleted ammunition clips
export function playOutOfAmmo() {
  if (isMuted) return;
  playTone(1500, 1500, 0.03, "triangle", 0.08);
  setTimeout(() => {
    playTone(1100, 1100, 0.03, "triangle", 0.07);
  }, 50);
}

// Tactical team Chat transceiver intercept audio tone
export function playChatNotification() {
  if (isMuted) return;
  playTone(1100, 1400, 0.07, "sine", 0.05);
  setTimeout(() => {
    playTone(1500, 1800, 0.07, "sine", 0.05);
  }, 65);
}

// Different echoing firing tone of remote peer clients shooting weapons
export function playPeerFired() {
  if (isMuted) return;
  playTone(550, 120, 0.14, "sawtooth", 0.04);
}

// Teleporting action sweeping sound when progressing to higher difficulty quadrants
export function playTeleport() {
  if (isMuted) return;
  playTone(120, 3600, 0.95, "sine", 0.12);
}

// Alien/Cyber beast alarm alert shout
export function playEnemyAlert() {
  if (isMuted) return;
  playTone(330, 110, 0.3, "sawtooth", 0.12);
}

// Victory fanfare
export function playVictory() {
  if (isMuted) return;
  const notes = [261.63, 329.63, 392.00, 523.25, 659.25, 783.99]; // ascending arpeggio
  notes.forEach((freq, idx) => {
    setTimeout(() => {
      playTone(freq, freq, 0.25, "sine", 0.12);
    }, idx * 100);
  });
}

// Defeat funeral arpeggio
export function playDefeat() {
  if (isMuted) return;
  const notes = [220.00, 196.00, 164.81, 110.00]; // descending notes
  notes.forEach((freq, idx) => {
    setTimeout(() => {
      playTone(freq, freq * 0.9, 0.4, "sawtooth", 0.15);
    }, idx * 150);
  });
}

// Internal Space Station engine hum generators
function startAmbientDrone() {
  if (isMuted) return;
  const ctx = ensureAudioGraph();
  if (!ctx || !masterGain) return;

  // Prevent multiple overlapping instances
  stopAmbientDrone();

  try {
    ambientGain = ctx.createGain();
    ambientGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    // Subtle atmospheric bed representing cooling fans / open wind hum
    ambientGain.gain.linearRampToValueAtTime(0.022, ctx.currentTime + 2.0);

    ambientOsc = ctx.createOscillator();
    ambientOsc.type = "triangle";
    ambientOsc.frequency.setValueAtTime(51.91, ctx.currentTime); // Deep Ab1 hum

    ambientOsc2 = ctx.createOscillator();
    ambientOsc2.type = "sine";
    ambientOsc2.frequency.setValueAtTime(104.3, ctx.currentTime); // Ab2 slight detuned note

    ambientOsc.connect(ambientGain);
    ambientOsc2.connect(ambientGain);
    ambientGain.connect(masterGain);

    ambientOsc.start();
    ambientOsc2.start();
  } catch (e) {
    console.warn("Could not fire ambient loop:", e);
  }
}

function stopAmbientDrone() {
  try {
    if (ambientOsc) {
      ambientOsc.stop();
      ambientOsc = null;
    }
    if (ambientOsc2) {
      ambientOsc2.stop();
      ambientOsc2 = null;
    }
    if (ambientGain) {
      ambientGain.disconnect();
      ambientGain = null;
    }
  } catch (e) {
    // Fail silently or log
  }
}
