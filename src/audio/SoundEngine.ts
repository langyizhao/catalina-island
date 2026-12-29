export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private motorOsc: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private surfGain: GainNode | null = null;
  private muted = false;
  private initialized = false;

  unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.28;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Smooth electric golf-cart motor hum
      const motorOsc = ctx.createOscillator();
      motorOsc.type = 'triangle';
      motorOsc.frequency.value = 95;
      const motorFilter = ctx.createBiquadFilter();
      motorFilter.type = 'lowpass';
      motorFilter.frequency.value = 380;
      const motorGain = ctx.createGain();
      motorGain.gain.value = 0;

      motorOsc.connect(motorFilter);
      motorFilter.connect(motorGain);
      motorGain.connect(master);
      motorOsc.start();
      this.motorOsc = motorOsc;
      this.motorGain = motorGain;

      // Gentle coastal ocean surf (filtered white noise)
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;

      const surfFilter = ctx.createBiquadFilter();
      surfFilter.type = 'lowpass';
      surfFilter.frequency.value = 260;
      const surfGain = ctx.createGain();
      surfGain.gain.value = 0.06;

      noiseSrc.connect(surfFilter);
      surfFilter.connect(surfGain);
      surfGain.connect(master);
      noiseSrc.start();
      this.surfGain = surfGain;

      this.initialized = true;
    } catch {
      // Ignore environments without audio support
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.28, this.ctx.currentTime, 0.06);
    }
    return this.muted;
  }

  update(speedMph: number, elevationMeters: number, slopePercent: number): void {
    if (!this.initialized || !this.ctx || !this.motorOsc || !this.motorGain || !this.surfGain) return;
    const t = this.ctx.currentTime;

    const absSpeed = Math.abs(speedMph);
    const freq = 92 + absSpeed * 7.8 + Math.max(0, slopePercent) * 1.4;
    const vol = absSpeed > 0.3 ? Math.min(0.22, 0.04 + absSpeed * 0.004) : 0.0;
    this.motorOsc.frequency.setTargetAtTime(freq, t, 0.08);
    this.motorGain.gain.setTargetAtTime(vol, t, 0.08);

    // Coastal surf fades gently as you climb into Avalon Canyon / Stage Rd
    const coastalFactor = Math.max(0.08, 1 - Math.max(0, elevationMeters - 4) / 85);
    this.surfGain.gain.setTargetAtTime(0.09 * coastalFactor, t, 0.3);
  }

  playHorn(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;

    for (const freq of [392, 493.88]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 1200;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.025);
      g.gain.setValueAtTime(0.2, t + 0.22);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);

      osc.connect(filt);
      filt.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.34);
    }
  }
}
