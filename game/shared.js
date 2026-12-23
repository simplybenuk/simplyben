// Shared by every chapter: saved progress, sound, the iris transition and the four signals.
// Plain browser JavaScript, because GitHub Pages serves this folder without a build.

const TAU = Math.PI * 2;
export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
export const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
export const lerp = (a, b, t) => a + (b - a) * t;

/* ---------- the four signals: same colour, shape and note in every chapter ---------- */

export const SIGNALS = [
  { name: 'rose', shape: 'circle', colour: '#e5526d', note: 261.63 },
  { name: 'blue', shape: 'square', colour: '#4f8ef7', note: 329.63 },
  { name: 'amber', shape: 'triangle', colour: '#f0c349', note: 392 },
  { name: 'green', shape: 'diamond', colour: '#49c983', note: 523.25 },
];

export function signalPath(ctx, index, x, y, r) {
  ctx.beginPath();
  if (index === 0) ctx.arc(x, y, r * 0.9, 0, TAU);
  else if (index === 1) ctx.rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6);
  else {
    const points = index === 2
      ? [[0, -1], [0.98, 0.75], [-0.98, 0.75]]
      : [[0, -1.12], [1.12, 0], [0, 1.12], [-1.12, 0]];
    points.forEach(([px, py], i) => ctx[i ? 'lineTo' : 'moveTo'](x + px * r, y + py * r));
    ctx.closePath();
  }
}

/* ---------- saved progress ---------- */

const KEY = 'simplyben_game';
let memory = null;

export function load() {
  if (memory) return memory;
  try {
    const stored = JSON.parse(localStorage.getItem(KEY));
    memory = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  } catch {
    memory = {};
  }
  return memory;
}

export function save(changes) {
  memory = { ...load(), ...changes };
  try {
    localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // Private windows can refuse storage. The game still works for this visit.
  }
}

export const reach = (chapter) => save({ reached: Math.max(chapter, Number(load().reached) || 1) });

/* ---------- sound ---------- */

let audio = null;
let master = null;

function wake() {
  if (load().muted) return;
  if (!audio) {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    audio = new Context();
    master = audio.createGain();
    master.gain.value = 0.35;
    master.connect(audio.destination);
  }
  if (audio.state === 'suspended') audio.resume().catch(() => {});
}
for (const type of ['pointerdown', 'pointerup', 'keydown']) {
  window.addEventListener(type, wake, { capture: true, passive: true });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) audio?.suspend().catch(() => {});
  else if (audio && !load().muted) audio.resume().catch(() => {});
});

export function tone(freq, { length = 0.25, type = 'sine', gain = 0.4, delay = 0, slide = freq, pan = 0 } = {}) {
  if (!audio || load().muted) return;
  const start = audio.currentTime + delay;
  const osc = audio.createOscillator();
  const amp = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slide !== freq) osc.frequency.exponentialRampToValueAtTime(slide, start + length);
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(amp);
  if (audio.createStereoPanner) {
    const panner = audio.createStereoPanner();
    panner.pan.value = clamp(pan, -1, 1);
    amp.connect(panner).connect(master);
  } else amp.connect(master);
  osc.start(start);
  osc.stop(start + length + 0.05);
}

export const signalTone = (index, options) =>
  tone(SIGNALS[index].note, { type: 'triangle', length: 0.35, gain: 0.5, ...options });
export const chord = (notes, gap = 0.09, options = {}) =>
  notes.forEach((note, i) => tone(note, { length: 0.6, type: 'triangle', gain: 0.3, ...options, delay: i * gap }));
export const thud = () => tone(120, { slide: 48, length: 0.32, gain: 0.6 });

export function soundButton(button) {
  const paint = () => {
    const on = !load().muted;
    button.setAttribute('aria-pressed', String(on));
    button.textContent = on ? 'Sound on' : 'Sound off';
  };
  button.addEventListener('click', () => {
    save({ muted: !load().muted });
    if (load().muted) audio?.suspend().catch(() => {});
    else wake();
    paint();
  });
  paint();
}

/* ---------- the iris ---------- */

const BLADES = 8;

/** Closed blades with an opening in the middle. `open` runs from 0 to 1. */
export function drawAperture(ctx, x, y, radius, open, { blade = '#1a1f2c', edge = '#46506a', inside = null, line = radius * 0.035 } = {}) {
  const hole = radius * 0.86 * clamp(open, 0, 1);
  const spin = open * 1.1;
  const corner = (i, r) => [x + Math.cos(spin + (i / BLADES) * TAU) * r, y + Math.sin(spin + (i / BLADES) * TAU) * r];
  if (inside) {
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.95, 0, TAU);
    ctx.fillStyle = inside;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  for (let i = BLADES; i >= 0; i--) ctx[i === BLADES ? 'moveTo' : 'lineTo'](...corner(i, hole));
  ctx.closePath();
  ctx.fillStyle = blade;
  ctx.fill('evenodd');

  // Each blade edge carries on past its corner until it meets the rim.
  ctx.beginPath();
  for (let i = 0; i < BLADES; i++) {
    const [ax, ay] = corner(i, Math.max(hole, 0.001));
    const lean = spin + (i / BLADES) * TAU + Math.PI / 2 + Math.PI / BLADES;
    const dx = Math.cos(lean);
    const dy = Math.sin(lean);
    const along = (ax - x) * dx + (ay - y) * dy;
    const reachRim = -along + Math.sqrt(Math.max(0, along * along - hole * hole + radius * radius));
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax + dx * reachRim, ay + dy * reachRim);
  }
  ctx.strokeStyle = edge;
  ctx.lineWidth = line;
  ctx.stroke();
}

let cover = null;
let coverRun = 0;
let coverRadius = 0;

function coverCanvas() {
  if (!cover) {
    cover = document.querySelector('canvas.iris') || document.createElement('canvas');
    cover.className = 'iris';
    cover.setAttribute('aria-hidden', 'true');
    if (!cover.isConnected) document.body.append(cover);
  }
  return cover;
}

const farCorner = (x, y) => Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) * 1.12;

export function paintIris(radius, x = innerWidth / 2, y = innerHeight / 2) {
  const canvas = coverCanvas();
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const width = Math.round(innerWidth * ratio);
  const height = Math.round(innerHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const full = farCorner(x, y);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  canvas.style.visibility = radius >= full ? 'hidden' : 'visible';
  coverRadius = radius;
  if (radius < full) drawAperture(ctx, x, y, full / 0.86, radius / full, { blade: '#050609', edge: '#1d2332', line: 2 });
}

/** Move the iris to a radius. Resolves true if it finished, false if something replaced it. */
export function moveIris(to, { x = innerWidth / 2, y = innerHeight / 2, from = coverRadius, time = 650 } = {}) {
  const run = ++coverRun;
  const full = farCorner(x, y);
  const end = Math.min(to, full);
  const begin = Math.min(from, full);
  if (reducedMotion.matches || document.hidden) {
    paintIris(end, x, y);
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let started = null;
    const step = (now) => {
      if (run !== coverRun) return resolve(false);
      started ??= now;
      const t = clamp((now - started) / time, 0, 1);
      paintIris(lerp(begin, end, t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2), x, y);
      if (t < 1) requestAnimationFrame(step);
      else resolve(true);
    };
    requestAnimationFrame(step);
  });
}

export const openIris = (options) => moveIris(Infinity, { from: 0, ...options });
export const closeIris = (options) => moveIris(0, { from: Infinity, ...options });

let leaving = false;
export async function travel(url, options) {
  if (leaving) return;
  leaving = true;
  await closeIris(options);
  location.href = url;
}

/** Links marked data-iris leave through the iris, unless the click asked for a new tab. */
document.addEventListener('click', (event) => {
  const link = event.target.closest?.('a[data-iris]');
  if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  travel(link.href);
});

// Going back can restore a page exactly as it was left: closed. Open it again.
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  leaving = false;
  window.dispatchEvent(new Event('iris:return'));
  openIris();
});

export function formatTime(seconds) {
  const whole = Math.round(seconds);
  return whole < 60 ? `${whole}s` : `${Math.floor(whole / 60)}m ${String(whole % 60).padStart(2, '0')}s`;
}
