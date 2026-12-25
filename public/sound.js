// The finish sound, made with Web Audio (no audio files): the cup slurps, pops, the ring bell goes
// ding-ding, then a small voice reacts. Slurp and bell never change, so people learn them; the voice is random.
const KEY = 'sound';
let on = true, ac = null, last = -9999, sleep = 0;
try { on = localStorage.getItem(KEY) !== 'off'; } catch { /* private mode */ }

const env = (c, out, pts) => { const g = c.createGain(); g.gain.setValueAtTime(0.0001, pts[0][0]); for (const [t, v] of pts) g.gain.linearRampToValueAtTime(v, t); g.connect(out); return g; };
const glide = (param, pts) => { param.setValueAtTime(pts[0][1], pts[0][0]); for (const [t, v] of pts.slice(1)) param.exponentialRampToValueAtTime(v, t); };
function noise(c, t, len) {
  const b = c.createBuffer(1, Math.ceil(c.sampleRate * len), c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = c.createBufferSource(); s.buffer = b; s.start(t); return s;
}
function slurp(c, out, t, len) {
  const g = env(c, out, [[t, 0], [t + len * 0.25, 2.2], [t + len * 0.85, 4], [t + len, 0]]);
  const wob = c.createGain(); wob.gain.value = 0.55; wob.connect(g);
  const lfo = c.createOscillator(), depth = c.createGain(); depth.gain.value = 0.45; glide(lfo.frequency, [[t, 16], [t + len, 38]]); lfo.connect(depth).connect(wob.gain); lfo.start(t); lfo.stop(t + len);
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 5; glide(f.frequency, [[t, 420], [t + len, 2900]]);
  noise(c, t, len).connect(f).connect(wob);
}
function pop(c, out, t) {
  const o = c.createOscillator(); glide(o.frequency, [[t, 260], [t + 0.07, 1250]]);
  o.connect(env(c, out, [[t, 0], [t + 0.006, 0.7], [t + 0.08, 0]])); o.start(t); o.stop(t + 0.1);
}
function bell(c, out, t, len) { // uneven overtones are what make it a ring bell, not a chime
  [[1, 0.34], [1.51, 0.2], [2.03, 0.22], [2.76, 0.14], [3.92, 0.08]].forEach(([r, v], i) => {
    const o = c.createOscillator(), g = c.createGain(), stop = t + len / (1 + i * 0.35); o.frequency.value = 1040 * r;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, stop);
    o.connect(g).connect(out); o.start(t); o.stop(stop);
  });
}
// a cartoon voice: a buzz pushed through three moving mouth shapes
const OO = [320, 800, 2300], AH = [780, 1250, 2600], EE = [300, 2250, 3000];
function voice(c, out, t, len, pitch, mouth, breath) {
  const g = env(c, out, [[t, 0], [t + 0.05, 2.4], [t + len * 0.6, 1.8], [t + len, 0]]);
  const o = c.createOscillator(); o.type = 'sawtooth'; glide(o.frequency, pitch.map(([p, hz]) => [t + p * len, hz])); o.start(t); o.stop(t + len);
  const vib = c.createOscillator(), vd = c.createGain(); vib.frequency.value = 6.5; vd.gain.value = 7; vib.connect(vd).connect(o.frequency); vib.start(t); vib.stop(t + len);
  const air = noise(c, t, len), ag = c.createGain(); ag.gain.value = breath; air.connect(ag);
  [1, 0.6, 0.28].forEach((v, i) => {
    const f = c.createBiquadFilter(), k = c.createGain(); f.type = 'bandpass'; f.Q.value = 8; k.gain.value = v;
    glide(f.frequency, mouth.map(([p, m]) => [t + p * len, m[i]])); o.connect(f); ag.connect(f); f.connect(k).connect(g);
  });
}
const VOICES = {
  aah: (c, o, t, k) => voice(c, o, t, 0.75, [[0, 300 * k], [0.2, 330 * k], [1, 165 * k]], [[0, AH], [1, AH]], 0.5), // after the first sip
  wow: (c, o, t, k) => voice(c, o, t, 0.6, [[0, 190 * k], [0.45, 430 * k], [1, 170 * k]], [[0, OO], [0.45, AH], [1, OO]], 0.1),
  yeehoo: (c, o, t, k) => { voice(c, o, t, 0.24, [[0, 330 * k], [1, 520 * k]], [[0, EE], [1, EE]], 0.1); voice(c, o, t + 0.22, 0.42, [[0, 700 * k], [1, 360 * k]], [[0, OO], [1, OO]], 0.1); },
  hehheh: (c, o, t, k) => [0, 0.15, 0.3].forEach((d, i) => voice(c, o, t + d, 0.13, [[0, (360 - i * 40) * k], [1, (270 - i * 35) * k]], [[0, AH], [1, AH]], 0.9)),
};
/** Schedule the sound on any audio context. Also used by the tests with an offline one. */
export function score(c, t, kind = 'win', who = null) {
  const lim = c.createDynamicsCompressor(), out = c.createGain(); lim.threshold.value = -14; lim.ratio.value = 8; out.gain.value = 0.42; out.connect(lim).connect(c.destination);
  if (kind === 'copy') { slurp(c, out, t, 0.12); pop(c, out, t + 0.11); return; }
  const names = Object.keys(VOICES), v = who || names[Math.floor(Math.random() * names.length)];
  slurp(c, out, t, 0.36); pop(c, out, t + 0.36); bell(c, out, t + 0.46, 0.5); bell(c, out, t + 0.62, 1);
  VOICES[v](c, out, t + 0.84, 0.92 + Math.random() * 0.2);
}
export const VOICE_NAMES = Object.keys(VOICES);

// phones only allow sound that was first unlocked by a tap
const wake = () => { if (!on) return; try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state !== 'running') ac.resume().catch(() => {}); clearTimeout(sleep); sleep = setTimeout(() => ac.suspend().catch(() => {}), 20000); } catch { /* no audio here */ } };
addEventListener('pointerup', wake); addEventListener('keydown', wake);

/** kind: 'win' when a tool finishes, 'copy' for a copied result. Never throws: a sound must not break a tool. */
export async function cheer(kind = 'win') {
  if (!on || performance.now() - last < 1200) return;
  last = performance.now(); wake();
  try { if (ac.state !== 'running') await Promise.race([ac.resume(), new Promise((r) => setTimeout(r, 2500))]); if (ac.state === 'running') score(ac, ac.currentTime + 0.03, kind); } catch { /* stay silent */ }
}
export const soundOn = () => on;
export function setSound(v) { on = v; try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* private mode */ } if (!v) { ac?.close().catch(() => {}); ac = null; } last = -9999; }
