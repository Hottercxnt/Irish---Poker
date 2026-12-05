// Sound effects synthesised with the Web Audio API (no audio files needed).
let ctx = null;
let noise = null;
let muted = false;
try { muted = localStorage.getItem('irishPokerMuted') === '1'; } catch {}

export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem('irishPokerMuted', m ? '1' : '0'); } catch {}
}

/** Browsers only allow audio after a tap, so unlock on the first one. */
function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
}
window.addEventListener('pointerdown', unlock, { capture: true });
window.addEventListener('keydown', unlock, { capture: true });

const ready = () => !muted && ctx && ctx.state === 'running';

function noiseBurst({ at = 0, dur = 0.06, freq = 2600, q = 0.9, type = 'bandpass', gain = 0.5, sweepTo = null }) {
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, t);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t, Math.random() * 0.5, dur + 0.05);
}

function tone({ at = 0, dur = 0.2, freq = 440, to = null, type = 'sine', gain = 0.25, attack = 0.005 }) {
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

const NOTE = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI note -> Hz

export const sfx = {
  /** A single card snapping onto the table. */
  card() {
    if (!ready()) return;
    noiseBurst({ dur: 0.05 + Math.random() * 0.02, freq: 2200 + Math.random() * 1200, gain: 0.45 });
  },
  /** A card sliding onto the felt. */
  slide() {
    if (!ready()) return;
    noiseBurst({ dur: 0.16, freq: 1200, sweepTo: 4000, q: 0.6, gain: 0.3 });
    noiseBurst({ at: 0.14, dur: 0.04, freq: 2600, gain: 0.35 });
  },
  /** A riffle: lots of quick flicks. */
  riffle(duration = 0.55) {
    if (!ready()) return;
    const flicks = 22;
    for (let i = 0; i < flicks; i++) {
      noiseBurst({ at: (i / flicks) * duration + Math.random() * 0.01, dur: 0.025, freq: 3000 + Math.random() * 1500, gain: 0.18 + Math.random() * 0.12 });
    }
    noiseBurst({ at: duration + 0.02, dur: 0.07, freq: 900, type: 'lowpass', gain: 0.5 }); // cards squared up
  },
  /** Picking up your hand. */
  fan() {
    if (!ready()) return;
    for (let i = 0; i < 4; i++) noiseBurst({ at: i * 0.045, dur: 0.04, freq: 2800 + i * 300, gain: 0.3 });
  },
  flip() {
    if (!ready()) return;
    noiseBurst({ dur: 0.08, freq: 1800, sweepTo: 5000, q: 0.7, gain: 0.4 });
  },
  /** Two raps of knuckles on a wooden table. */
  knock() {
    if (!ready()) return;
    for (const at of [0, 0.17]) {
      tone({ at, dur: 0.16, freq: 190, to: 70, type: 'sine', gain: 0.9, attack: 0.002 });
      tone({ at, dur: 0.06, freq: 420, to: 180, type: 'triangle', gain: 0.35, attack: 0.002 });
      noiseBurst({ at, dur: 0.03, freq: 700, type: 'lowpass', gain: 0.8 });
    }
  },
  yourTurn() {
    if (!ready()) return;
    tone({ freq: NOTE(84), dur: 0.25, type: 'triangle', gain: 0.12 });
    tone({ at: 0.09, freq: NOTE(88), dur: 0.35, type: 'triangle', gain: 0.12 });
  },
  showdown() {
    if (!ready()) return;
    [72, 76, 79, 84].forEach((n, i) => tone({ at: i * 0.08, freq: NOTE(n), dur: 0.4, type: 'triangle', gain: 0.18 }));
  },
  /** Sad trombone for taking a tally. */
  tally() {
    if (!ready()) return;
    [[62, 0], [61, 0.28], [60, 0.56]].forEach(([n, at]) => tone({ at, freq: NOTE(n), dur: 0.26, type: 'sawtooth', gain: 0.07 }));
    tone({ at: 0.84, freq: NOTE(59), to: NOTE(57), dur: 0.7, type: 'sawtooth', gain: 0.07 });
  },
  quads() {
    if (!ready()) return;
    [67, 72, 76, 79, 84, 88].forEach((n, i) => tone({ at: i * 0.06, freq: NOTE(n), dur: 0.3, type: 'square', gain: 0.06 }));
  },
  win() {
    if (!ready()) return;
    const tune = [[72, 0, 0.15], [72, 0.16, 0.15], [72, 0.32, 0.15], [76, 0.48, 0.5], [74, 0.98, 0.15], [77, 1.14, 0.15], [79, 1.3, 0.8]];
    for (const [n, at, dur] of tune) {
      tone({ at, freq: NOTE(n), dur, type: 'square', gain: 0.07 });
      tone({ at, freq: NOTE(n - 12), dur, type: 'triangle', gain: 0.12 });
    }
  },
  click() {
    if (!ready()) return;
    tone({ freq: 900, to: 600, dur: 0.05, type: 'triangle', gain: 0.08 });
  },
};
