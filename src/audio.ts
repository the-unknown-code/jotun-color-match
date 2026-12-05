// Everything is synthesised live with Web Audio: no samples, no network.
export class Sound {
  enabled = true;
  private ac: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private pour: { s: AudioBufferSourceNode; f: BiquadFilterNode; g: GainNode } | null = null;

  private ctx(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ac) {
      try {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ac = new AC();
        const n = this.ac.sampleRate * 2; this.noise = this.ac.createBuffer(1, n, this.ac.sampleRate);
        const d = this.noise.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      } catch { return null; }
    }
    if (this.ac.state === 'suspended') void this.ac.resume();
    return this.ac;
  }
  unlock() { this.ctx(); }
  private noiseNode(freq: number, type: BiquadFilterType, q = 1.2) {
    const c = this.ctx(); if (!c || !this.noise) return null;
    const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.value = 0; s.connect(f).connect(g).connect(c.destination); s.start();
    return { s, f, g, c };
  }
  private tone(freq: number, t0: number, dur: number, vol = 0.12, type: OscillatorType = 'sine', f2?: number) {
    const c = this.ctx(); if (!c) return;
    const o = c.createOscillator(), g = c.createGain(); o.type = type; const t = c.currentTime + t0;
    o.frequency.setValueAtTime(freq, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  pourOn() { const n = this.noiseNode(420, 'bandpass', 0.9); if (!n) return; n.g.gain.linearRampToValueAtTime(0.1, n.c.currentTime + 0.1); this.pour = n; }
  pourRate(r: number) { if (this.pour) { this.pour.f.frequency.value = 300 + r * 380; this.pour.g.gain.value = 0.06 + r * 0.07; } }
  pourOff() { const n = this.pour; if (!n) return; this.pour = null; const t = n.s.context.currentTime; n.g.gain.cancelScheduledValues(t); n.g.gain.setValueAtTime(n.g.gain.value, t); n.g.gain.linearRampToValueAtTime(0, t + 0.12); setTimeout(() => n.s.stop(), 200); }
  drop() { this.tone(820, 0.25, 0.1, 0.1, 'sine', 240); }
  stir(dur: number) {
    const n = this.noiseNode(240, 'lowpass', 2); if (!n) return; const t = n.c.currentTime;
    n.g.gain.linearRampToValueAtTime(0.16, t + 0.5);
    for (let i = 0; i < dur * 3; i++) n.f.frequency.setValueAtTime(180 + 140 * Math.abs(Math.sin(i * 0.9)), t + i / 3);
    n.g.gain.linearRampToValueAtTime(0, t + dur); setTimeout(() => n.s.stop(), dur * 1000 + 200);
  }
  chime(score: number) {
    const notes = score >= 95 ? [523, 659, 784, 1047] : score >= 75 ? [523, 659, 784] : [440, 523];
    notes.forEach((f, i) => this.tone(f, i * 0.11, 0.7, 0.1, 'triangle'));
  }
  click() { this.tone(1500, 0, 0.035, 0.04, 'square'); }
}

export class Haptics {
  enabled = true;
  tap(ms: number | number[] = 8) { if (this.enabled && navigator.vibrate) try { navigator.vibrate(ms); } catch { /* unsupported */ } }
}
