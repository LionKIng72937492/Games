import { clamp, random } from './math.js';

const FIGURES = {
  ui: [[620, .05, .08, 'sine', 730]], place: [[107, .1, .17, 'triangle', 62]],
  mine: [[177, .08, .13, 'triangle', 62], [411, .045, .025, 'square', 151]],
  step: [[87, .08, .095, 'triangle', 50]], splash: [[212, .13, .095, 'sine', 55], [85, .17, .075, 'triangle', 44]],
  swing: [[171, .11, .12, 'triangle', 254]], hit: [[107, .13, .23, 'triangle', 58]],
  hurt: [[167, .18, .16, 'triangle', 71]], pickup: [[740, .11, .07, 'sine', 1046]],
  magic: [[294, .27, .105, 'triangle', 588], [453, .18, .05, 'sine', 842]],
  warn: [[92, .42, .12, 'sine', 146]], boss: [[82, .36, .19, 'triangle', 39], [126, .23, .09, 'sine', 61]],
  reward: [[523, .28, .095, 'sine', 659], [784, .35, .08, 'sine', 1046]],
};
const NOTES = [0, 2, 4, 7, 9, 12, 14, 16];
const CHORDS = [[0, 4, 7], [-3, 0, 4], [-5, 0, 4], [-7, -3, 2]];
const hz = note => 261.626 * 2 ** (note / 12);

export class AudioEngine {
  constructor(settings) { this.settings = settings; this.beat = 0; }
  unlock() {
    try {
      if (!this.ctx) {
        const ctx = this.ctx = new AudioContext();
        this.master = ctx.createGain();
        this.master.connect(ctx.destination);
        this.buses = Object.fromEntries(['music', 'effects', 'ambience'].map(name => {
          const gain = ctx.createGain(); gain.connect(this.master); return [name, gain];
        }));
        const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() - .5) * 2;
        const wind = ctx.createBufferSource(); wind.buffer = noise; wind.loop = true;
        const filter = this.airFilter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 600;
        this.air = ctx.createGain(); this.air.gain.value = .008;
        wind.connect(filter); filter.connect(this.air); this.air.connect(this.buses.ambience); wind.start();
        this.update();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    } catch { this.unavailable = true; }
  }
  update() {
    if (!this.buses) return;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.settings.master, now, .1);
    for (const [key, bus] of Object.entries(this.buses)) bus.gain.setTargetAtTime(this.settings[key], now, .1);
  }
  tone(bus, base, duration, volume, shape = 'sine', end = base, delay = 0) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.buses || !this.settings[bus] || !this.settings.master) return;
    const now = ctx.currentTime + delay;
    const source = ctx.createOscillator(), envelope = ctx.createGain();
    source.type = shape;
    source.frequency.setValueAtTime(base, now);
    if (base !== end) source.frequency.exponentialRampToValueAtTime(Math.max(24, end), now + duration);
    envelope.gain.setValueAtTime(.0001, now);
    envelope.gain.exponentialRampToValueAtTime(volume, now + Math.min(.075, duration * .22));
    envelope.gain.exponentialRampToValueAtTime(.0001, now + duration);
    source.connect(envelope); envelope.connect(this.buses[bus]);
    source.start(now); source.stop(now + duration + .01);
  }
  effect(name, pitch = 1) {
    (FIGURES[name] || []).forEach(([hz, duration, volume, shape, end], index) => {
      this.tone('effects', hz * pitch, duration, volume, shape, end * pitch, index * (name === 'reward' ? .105 : .019));
    });
  }
  tick(sim, paused) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.air) return;
    const now = ctx.currentTime;
    if (now < (this.next || 0)) return;
    const p = sim?.player;
    const region = p ? sim.world.region(p.x, p.y) : 0;
    const depth = p && [6, 7, 8, 10].includes(region);
    const storm = p && sim.weather === 'rain';
    const boss = !paused && sim?.enemies.some(enemy => enemy.boss);
    const beat = this.beat++, part = beat % 8;
    this.next = now + (boss ? .28 : .63);
    this.air.gain.setTargetAtTime(clamp(paused ? .006 : storm ? .10 : depth ? .024 : region === 5 ? .057 : .027, .005, .12), now, .35);
    this.airFilter.frequency.setTargetAtTime(storm ? 1420 : depth ? 330 : region === 3 ? 780 : 510, now, .45);
    if (paused) return;
    const chord = CHORDS[Math.floor(beat / 8) % CHORDS.length];
    if (part === 0) for (const [index, pitch] of chord.entries()) {
      this.tone('music', hz(pitch - (boss ? 12 : depth ? 7 : 0)), boss ? .76 : 2.9, index === 0 ? .078 : .043, boss ? 'triangle' : 'sine', undefined, index * .075);
    }
    if (part === 0 || part === 3 || part === 5 || boss) {
      const pitch = NOTES[Math.floor(random(78 + region, beat % 32, 6) * NOTES.length)] - (boss ? 12 : 0);
      this.tone('music', hz(pitch + (boss ? -5 : 12)), boss ? .25 : .93, boss ? .062 : .052, boss ? 'triangle' : 'sine');
    }
    if (sim?.light < .25 && !depth && beat % 6 === 0) this.tone('ambience', 3500, .19, .018, 'sine', 3200);
  }
}
