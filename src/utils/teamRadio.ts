// Authentic Formula 1 team radio voice player with bandpass headset filtering,
// static squelch chirps, real WAV TTS playback, and seamless browser SpeechSynthesis fallback.

export class TeamRadioPlayer {
  private audioCtx: AudioContext | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private isSpeaking = false;
  private disposed = false;

  private ensureContext(): AudioContext | null {
    if (this.disposed || typeof window === "undefined") return null;
    if (this.audioCtx && this.audioCtx.state !== "closed") {
      if (this.audioCtx.state === "suspended") {
        this.audioCtx.resume().catch(() => {});
      }
      return this.audioCtx;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.audioCtx = new AudioCtx();
      return this.audioCtx;
    } catch {
      return null;
    }
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private playSquelch(ctx: AudioContext, isOpen: boolean): void {
    try {
      const now = ctx.currentTime;
      // Crisp F1 telemetry chirp
      const beep = ctx.createOscillator();
      const beepGain = ctx.createGain();
      beep.type = "triangle";
      if (isOpen) {
        beep.frequency.setValueAtTime(1180, now);
        beep.frequency.setValueAtTime(1760, now + 0.045);
      } else {
        beep.frequency.setValueAtTime(1320, now);
        beep.frequency.setValueAtTime(880, now + 0.04);
      }
      beepGain.gain.setValueAtTime(0.0001, now);
      beepGain.gain.linearRampToValueAtTime(0.11, now + 0.008);
      beepGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
      beep.connect(beepGain);
      beepGain.connect(ctx.destination);
      beep.start(now);
      beep.stop(now + 0.105);

      // Brief bandpass radio static burst
      const burst = ctx.createBufferSource();
      burst.buffer = this.createNoiseBuffer(ctx, 0.09);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(1850, now);
      bp.Q.setValueAtTime(1.8, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.06, now);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
      burst.connect(bp);
      bp.connect(ng);
      ng.connect(ctx.destination);
      burst.start(now);
      burst.stop(now + 0.09);
    } catch {}
  }

  private pickEngineerVoice(): SpeechSynthesisVoice | null {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;

    const preferred = [
      "Daniel",
      "Google UK English Male",
      "Arthur",
      "Oliver",
      "Alex",
      "Google US English",
    ];
    for (const name of preferred) {
      const match = voices.find((v) => v.name.toLowerCase().includes(name.toLowerCase()));
      if (match) return match;
    }
    return voices.find((v) => v.lang.startsWith("en")) || voices[0];
  }

  private speakWithBrowserTTS(spokenText: string, ctx: AudioContext | null): void {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !spokenText) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(spokenText);
      const voice = this.pickEngineerVoice();
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang || "en-GB";
      utterance.rate = 1.07;
      utterance.pitch = 0.92;
      utterance.volume = 0.95;

      utterance.onend = () => {
        this.isSpeaking = false;
        if (!this.disposed && ctx && ctx.state !== "closed") {
          this.playSquelch(ctx, false);
        }
      };
      utterance.onerror = () => {
        this.isSpeaking = false;
      };

      this.isSpeaking = true;
      window.speechSynthesis.speak(utterance);
    } catch {
      this.isSpeaking = false;
    }
  }

  private stopActiveAudio(): void {
    if (this.activeSource) {
      try { this.activeSource.stop(); } catch {}
      this.activeSource = null;
    }
    if (this.noiseSource) {
      try { this.noiseSource.stop(); } catch {}
      this.noiseSource = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    this.isSpeaking = false;
  }

  public async playMessage(opts: {
    spokenText: string;
    audioBase64?: string;
    audioMimeType?: string;
    muted?: boolean;
    priority?: boolean;
  }): Promise<void> {
    if (this.disposed || opts.muted || !opts.spokenText) return;
    if (this.isSpeaking && !opts.priority) return;

    this.stopActiveAudio();
    const ctx = this.ensureContext();
    if (ctx && ctx.state !== "closed") {
      this.playSquelch(ctx, true);
    }

    // Primary: decode real Gemini TTS WAV audio through an F1 helmet-radio bandpass filter
    if (opts.audioBase64 && ctx && ctx.state !== "closed") {
      try {
        const binary = atob(opts.audioBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const buffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
        if (this.disposed || opts.muted || this.audioCtx !== ctx) return;

        const source = ctx.createBufferSource();
        source.buffer = buffer;

        // Classic motorsport intercom EQ: roll off rumble & harsh sibilance, boost mid presence
        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.setValueAtTime(340, ctx.currentTime);

        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(3100, ctx.currentTime);

        const mid = ctx.createBiquadFilter();
        mid.type = "peaking";
        mid.frequency.setValueAtTime(1550, ctx.currentTime);
        mid.Q.setValueAtTime(1.1, ctx.currentTime);
        mid.gain.setValueAtTime(5.5, ctx.currentTime);

        const comp = ctx.createDynamicsCompressor();
        comp.threshold.setValueAtTime(-20, ctx.currentTime);
        comp.knee.setValueAtTime(12, ctx.currentTime);
        comp.ratio.setValueAtTime(6, ctx.currentTime);
        comp.attack.setValueAtTime(0.005, ctx.currentTime);
        comp.release.setValueAtTime(0.12, ctx.currentTime);

        const outGain = ctx.createGain();
        outGain.gain.setValueAtTime(1.05, ctx.currentTime);

        source.connect(hp);
        hp.connect(lp);
        lp.connect(mid);
        mid.connect(comp);
        comp.connect(outGain);
        outGain.connect(ctx.destination);

        // Very subtle carrier hiss underneath the engineer's voice
        const bed = ctx.createBufferSource();
        bed.buffer = this.createNoiseBuffer(ctx, buffer.duration + 0.12);
        const bedFilter = ctx.createBiquadFilter();
        bedFilter.type = "bandpass";
        bedFilter.frequency.setValueAtTime(1900, ctx.currentTime);
        bedFilter.Q.setValueAtTime(1.2, ctx.currentTime);
        const bedGain = ctx.createGain();
        bedGain.gain.setValueAtTime(0.012, ctx.currentTime);
        bed.connect(bedFilter);
        bedFilter.connect(bedGain);
        bedGain.connect(ctx.destination);

        this.activeSource = source;
        this.noiseSource = bed;
        this.isSpeaking = true;

        source.onended = () => {
          this.activeSource = null;
          if (this.noiseSource === bed) {
            try { bed.stop(); } catch {}
            this.noiseSource = null;
          }
          this.isSpeaking = false;
          if (!this.disposed && ctx.state !== "closed") {
            this.playSquelch(ctx, false);
          }
        };

        const startAt = ctx.currentTime + 0.08;
        bed.start(startAt);
        source.start(startAt);
        return;
      } catch {
        // Fall through cleanly to browser SpeechSynthesis
      }
    }

    // Seamless fallback: spoken F1 engineer voice via browser SpeechSynthesis
    setTimeout(() => {
      if (!this.disposed && !opts.muted) {
        this.speakWithBrowserTTS(opts.spokenText, ctx);
      }
    }, 95);
  }

  public stop(): void {
    this.stopActiveAudio();
  }

  public dispose(): void {
    this.disposed = true;
    this.stopActiveAudio();
    const ctx = this.audioCtx;
    this.audioCtx = null;
    if (ctx && ctx.state !== "closed") {
      try { ctx.close().catch(() => {}); } catch {}
    }
  }
}
