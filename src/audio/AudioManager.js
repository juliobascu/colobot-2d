/**
 * Audio procedural suave (Web Audio API).
 * SFX = tonos cortos. Música = buffer en loop (no osciladores infinitos).
 */
export class AudioManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.enabled = true;
    this.musicOn = true;
    this._musicSource = null;
    this._musicBuffer = null;
    this._unlocked = false;
    this._unlocking = null;
    this.volumes = { master: 0.5, sfx: 0.6, music: 0.18 };
  }

  async unlock() {
    if (this._unlocked) return;
    if (this._unlocking) return this._unlocking;
    this._unlocking = (async () => {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain.connect(this.master);
      this.musicGain.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.#applyVolumes();
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      this._musicBuffer = this.#buildMusicBuffer();
      this._unlocked = true;
      if (this.musicOn && this.enabled) this.startMusic();
    })();
    await this._unlocking;
    this._unlocking = null;
  }

  #applyVolumes() {
    if (!this.master) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(this.enabled ? this.volumes.master : 0, t);
    this.sfxGain.gain.setValueAtTime(this.volumes.sfx, t);
    this.musicGain.gain.setValueAtTime(this.musicOn && this.enabled ? this.volumes.music : 0, t);
  }

  setEnabled(on) {
    this.enabled = !!on;
    this.#applyVolumes();
    if (!on) this.stopMusic();
    else if (this.musicOn && this._unlocked) this.startMusic();
  }

  setMusic(on) {
    this.musicOn = !!on;
    this.#applyVolumes();
    if (on && this.enabled && this._unlocked) this.startMusic();
    else this.stopMusic();
  }

  toggleMute() {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  /** Ambiente suave ~12s en loop: pads + pulso lento (sin zumbido pegado) */
  #buildMusicBuffer() {
    const sr = this.ctx.sampleRate;
    const dur = 12;
    const n = Math.floor(sr * dur);
    const buf = this.ctx.createBuffer(2, n, sr);
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);

    const notes = [130.81, 155.56, 196.0, 233.08, 261.63, 196.0, 155.56, 130.81];
    const step = dur / notes.length;

    for (let i = 0; i < n; i++) {
      const t = i / sr;
      // Envelope global suave en los bordes del loop
      const edge = Math.min(1, t / 0.8, (dur - t) / 0.8);
      let s = 0;

      // Pad bajo
      s += Math.sin(2 * Math.PI * 65.41 * t) * 0.07 * edge;
      s += Math.sin(2 * Math.PI * 98.0 * t) * 0.045 * edge;

      // Notas arpegiadas suaves
      const idx = Math.floor(t / step) % notes.length;
      const local = t - idx * step;
      const noteEnv = Math.sin(Math.PI * Math.min(1, local / step));
      const f = notes[idx];
      s += Math.sin(2 * Math.PI * f * t) * 0.055 * noteEnv * edge;
      s += Math.sin(2 * Math.PI * f * 2 * t) * 0.015 * noteEnv * edge;

      // Pulso lento tipo ordenador de nave
      const pulse = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.35 * t);
      s += Math.sin(2 * Math.PI * 55 * t) * 0.025 * pulse * edge;

      // Stereo leve
      const pan = Math.sin(2 * Math.PI * 0.07 * t) * 0.15;
      L[i] = s * (1 - pan);
      R[i] = s * (1 + pan);
    }
    return buf;
  }

  #tone(freq, dur, type = 'sine', gain = 0.08, when = 0, slideTo = null) {
    if (!this._unlocked || !this.enabled) return;
    const t0 = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  #noise(dur, gain = 0.04, when = 0, filterFreq = 1200) {
    if (!this._unlocked || !this.enabled) return;
    const t0 = this.ctx.currentTime + when;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    src.start(t0);
    src.stop(t0 + dur + 0.03);
  }

  play(name) {
    if (!this._unlocked) {
      this.unlock().then(() => this.play(name));
      return;
    }
    if (!this.enabled) return;
    switch (name) {
      case 'ui':
        this.#tone(660, 0.06, 'triangle', 0.05);
        this.#tone(990, 0.05, 'sine', 0.03, 0.02);
        break;
      case 'build':
        this.#tone(180, 0.12, 'square', 0.035);
        this.#tone(240, 0.18, 'triangle', 0.04, 0.05);
        this.#noise(0.1, 0.03, 0, 800);
        break;
      case 'select':
        this.#tone(440, 0.05, 'sine', 0.04);
        break;
      case 'grab':
        this.#tone(320, 0.07, 'triangle', 0.045, 0, 220);
        break;
      case 'drop':
        this.#tone(220, 0.08, 'triangle', 0.04, 0, 140);
        break;
      case 'convert':
        this.#tone(300, 0.15, 'sine', 0.04);
        this.#tone(450, 0.2, 'sine', 0.035, 0.1);
        this.#tone(600, 0.25, 'triangle', 0.03, 0.2);
        break;
      case 'factory':
        this.#tone(160, 0.2, 'sawtooth', 0.025);
        this.#noise(0.15, 0.025, 0.05, 600);
        this.#tone(400, 0.12, 'triangle', 0.04, 0.25);
        break;
      case 'radar':
        this.#tone(880, 0.35, 'sine', 0.035, 0, 220);
        this.#tone(660, 0.25, 'sine', 0.025, 0.08, 180);
        break;
      case 'shoot':
        this.#noise(0.08, 0.05, 0, 2800);
        this.#tone(520, 0.09, 'square', 0.03, 0, 180);
        break;
      case 'hit':
        this.#noise(0.12, 0.06, 0, 900);
        this.#tone(90, 0.15, 'triangle', 0.05);
        break;
      case 'error':
        this.#tone(180, 0.12, 'square', 0.04);
        this.#tone(140, 0.14, 'square', 0.035, 0.08);
        break;
      case 'charge':
        this.#tone(200, 0.4, 'sine', 0.03, 0, 480);
        break;
      case 'win':
        this.#tone(523, 0.15, 'sine', 0.05);
        this.#tone(659, 0.15, 'sine', 0.05, 0.12);
        this.#tone(784, 0.3, 'sine', 0.05, 0.24);
        break;
      case 'menu':
        this.#tone(392, 0.2, 'triangle', 0.04);
        this.#tone(523, 0.25, 'sine', 0.035, 0.12);
        break;
      default:
        this.#tone(500, 0.05, 'sine', 0.03);
    }
  }

  startMusic() {
    if (!this._unlocked || !this.musicOn || !this.enabled) return;
    if (this._musicSource) return;
    if (!this._musicBuffer) this._musicBuffer = this.#buildMusicBuffer();

    const src = this.ctx.createBufferSource();
    src.buffer = this._musicBuffer;
    src.loop = true;
    src.loopStart = 0;
    src.loopEnd = this._musicBuffer.duration;
    src.connect(this.musicGain);
    src.start(0);
    this._musicSource = src;
    src.onended = () => {
      if (this._musicSource === src) this._musicSource = null;
    };
  }

  stopMusic() {
    if (!this._musicSource) return;
    const src = this._musicSource;
    this._musicSource = null;
    try {
      src.stop(0);
      src.disconnect();
    } catch (_) {}
  }
}
