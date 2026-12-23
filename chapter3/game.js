import {
  SIGNALS, chord, clamp, drawAperture, lerp, load, openIris, reach, reducedMotion, save, signalPath, signalTone,
  soundButton, tone, travel,
} from '../game/shared.js';
import { DIRS, countEyes, isEye, isGlass, isHalf, isLamp, isTurnable, lampDirection, leansRight, parse, trace, turn } from './beams.js';
import { LEVELS } from './levels.js';

const TAU = Math.PI * 2;
const WHITE = '#fff2d6';
const SIGNAL_OF = { r: 0, b: 1, a: 2, g: 3 };
const colourOf = (key) => (key in SIGNAL_OF ? SIGNALS[SIGNAL_OF[key]].colour : WHITE);
const BEAM_SPEED = 26; // tiles a second

const $ = (id) => document.getElementById(id);
const canvas = $('board');
const ctx = canvas.getContext('2d');
const mirrorsEl = $('mirrors');
const statusEl = $('status');
const nextButton = $('next');
soundButton($('sound'));

let level = 0;
let grid = [];
let light = null;
let turns = 0;
let done = false;
let front = 0; // how far the light has travelled, in tiles
let angles = new Map(); // drawn mirror angles, easing toward the real ones
let eyes = new Map(); // drawn eye openings
let heard = new Set();
let running = false;

const id = (x, y) => `${x},${y}`;
const targetAngle = (tile) => (leansRight(tile) ? -Math.PI / 4 : Math.PI / 4);

function begin(index) {
  level = index;
  grid = parse(LEVELS[index].rows);
  turns = 0;
  done = false;
  angles = new Map();
  eyes = new Map();
  heard = new Set();
  nextButton.hidden = true;
  $('progress').textContent = `Light ${index + 1} of ${LEVELS.length}`;
  statusEl.textContent = LEVELS[index].caption;
  mirrorsEl.replaceChildren();
  const step = 100 / grid.length;
  grid.forEach((row, y) => row.forEach((tile, x) => {
    if (isEye(tile)) eyes.set(id(x, y), 0);
    if (!isTurnable(tile)) return;
    angles.set(id(x, y), targetAngle(tile));
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mirror';
    button.dataset.x = x;
    button.dataset.y = y;
    button.style.cssText = `left:${x * step}%;top:${y * step}%;width:${step}%;height:${step}%`;
    button.addEventListener('click', () => turnMirror(button, x, y));
    mirrorsEl.append(button);
    describe(button, tile, x, y);
  }));
  relight();
}

function describe(button, tile, x, y) {
  button.setAttribute('aria-label',
    `${isHalf(tile) ? 'Half-mirror' : 'Mirror'}, row ${y + 1}, column ${x + 1}, leaning ${leansRight(tile) ? 'right' : 'left'}`);
}

function relight(from = 0) {
  light = trace(grid);
  front = from;
  heard = new Set([...heard].filter((eye) => light.lit.has(eye)));
  wake();
}

function turnMirror(button, x, y) {
  if (done) return;
  turns++;
  grid[y][x] = turn(grid[y][x]);
  describe(button, grid[y][x], x, y);
  tone(420, { slide: 300, length: 0.08, type: 'triangle', gain: 0.3 });
  // Light already on its way to this mirror does not need to travel again.
  const arrives = light.segments.filter((s) => s.nx === x && s.ny === y).map((s) => s.depth + 1);
  relight(arrives.length ? Math.min(...arrives) : Infinity);
  if (light.lit.size === countEyes(grid)) solved();
  else if (light.lit.size) statusEl.textContent = `${light.lit.size} of ${countEyes(grid)} awake.`;
  else statusEl.textContent = LEVELS[level].caption;
}

function solved() {
  done = true;
  const { par } = LEVELS[level];
  const best = { ...load().lightBest };
  best[level] = Math.min(turns, best[level] ?? Infinity);
  const last = level === LEVELS.length - 1;
  save({ lightBest: best, lightLevel: last ? 0 : level + 1 });
  if (last) reach(4);
  const score = turns <= par
    ? `${turns} turns. It cannot be done in fewer.`
    : `${turns} turns. It can be done in ${par}.`;
  statusEl.textContent = last ? `Everything is awake. ${score}` : score;
  setTimeout(() => {
    if (!done) return;
    chord(last ? SIGNALS.map((signal) => signal.note) : [392, 523.25, 659.25], 0.1);
    nextButton.textContent = last ? 'Follow the light' : 'Next light';
    nextButton.hidden = false;
    nextButton.focus({ preventScroll: true });
  }, reducedMotion.matches ? 0 : 750);
}

/* ---------- drawing ---------- */

function wake() {
  if (running) return;
  running = true;
  last = performance.now();
  requestAnimationFrame(frame);
}

let last = 0;
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  const calm = reducedMotion.matches;
  const ease = calm ? 1 : 1 - Math.exp(-dt * 18);
  const longest = Math.max(0, ...light.segments.map((s) => s.depth + 1));
  front = calm ? longest : Math.min(front + dt * BEAM_SPEED, longest);
  let settled = front >= longest;

  for (const [key, angle] of angles) {
    const [x, y] = key.split(',').map(Number);
    const goal = targetAngle(grid[y][x]);
    const next = Math.abs(goal - angle) < 0.01 ? goal : lerp(angle, goal, ease);
    if (next !== goal) settled = false;
    angles.set(key, next);
  }
  for (const [key, open] of eyes) {
    const [x, y] = key.split(',').map(Number);
    const arrival = Math.min(...light.segments.filter((s) => id(s.nx, s.ny) === key).map((s) => s.depth + 1));
    const awake = light.lit.has(key) && front >= arrival;
    if (awake && !heard.has(key)) {
      heard.add(key);
      signalTone(SIGNAL_OF[grid[y][x].toLowerCase()] ?? 2, { length: 0.6 });
    }
    const goal = awake ? 1 : 0;
    const next = Math.abs(goal - open) < 0.01 ? goal : lerp(open, goal, calm ? 1 : 1 - Math.exp(-dt * 9));
    if (next !== goal) settled = false;
    eyes.set(key, next);
  }
  draw();
  if (settled) running = false;
  else requestAnimationFrame(frame);
}

function draw() {
  const n = grid.length;
  const size = Math.round(canvas.clientWidth * Math.min(devicePixelRatio || 1, 2));
  if (!size) return;
  if (canvas.width !== size) canvas.width = canvas.height = size;
  ctx.setTransform(size / n, 0, 0, size / n, 0, 0);
  ctx.fillStyle = '#0e1119';
  ctx.fillRect(0, 0, n, n);

  grid.forEach((row, y) => row.forEach((tile, x) => {
    if (tile === '#') {
      ctx.fillStyle = '#2a3040';
      ctx.beginPath();
      ctx.roundRect(x + 0.06, y + 0.06, 0.88, 0.88, 0.08);
      ctx.fill();
      ctx.fillStyle = '#384054';
      ctx.beginPath();
      ctx.roundRect(x + 0.06, y + 0.06, 0.88, 0.7, 0.08);
      ctx.fill();
    } else {
      ctx.fillStyle = '#262c3b';
      ctx.beginPath();
      ctx.arc(x + 0.5, y + 0.5, 0.025, 0, TAU);
      ctx.fill();
    }
    if (isTurnable(tile)) {
      ctx.fillStyle = '#171c28';
      ctx.beginPath();
      ctx.arc(x + 0.5, y + 0.5, 0.42, 0, TAU);
      ctx.fill();
    }
  }));

  drawBeams();

  grid.forEach((row, y) => row.forEach((tile, x) => {
    const cx = x + 0.5;
    const cy = y + 0.5;
    if (isTurnable(tile)) drawMirror(cx, cy, angles.get(id(x, y)), isHalf(tile));
    else if (isLamp(tile)) drawLamp(cx, cy, lampDirection(tile));
    else if (isGlass(tile)) drawGlass(cx, cy, tile);
    else if (isEye(tile)) drawEye(cx, cy, tile, eyes.get(id(x, y)));
  }));
}

function drawBeams() {
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'butt';
  // Wide and faint first, then a bright core.
  for (const [width, alpha] of [[0.34, 0.1], [0.17, 0.22], [0.055, 1]]) {
    ctx.lineWidth = width;
    ctx.globalAlpha = alpha;
    for (const { x, y, nx, ny, dir, colour, depth, blocked } of light.segments) {
      const along = clamp(front - depth, 0, 1) * (blocked ? 0.5 : 1);
      if (!along) continue;
      ctx.strokeStyle = colourOf(colour);
      ctx.beginPath();
      ctx.moveTo(x + 0.5, y + 0.5);
      ctx.lineTo(x + 0.5 + DIRS[dir][0] * along, y + 0.5 + DIRS[dir][1] * along);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

function drawMirror(x, y, angle, half) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineCap = 'round';
  ctx.strokeStyle = half ? '#8fb7d8' : '#e9eef8';
  ctx.lineWidth = half ? 0.05 : 0.09;
  if (half) {
    // Two thin panes with a gap: light goes through as well as off it.
    for (const side of [-0.055, 0.055]) {
      ctx.beginPath();
      ctx.moveTo(-0.34, side);
      ctx.lineTo(0.34, side);
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    ctx.moveTo(-0.34, 0);
    ctx.lineTo(0.34, 0);
    ctx.stroke();
  }
  ctx.restore();
}

function drawLamp(x, y, dir) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((dir * Math.PI) / 2);
  ctx.fillStyle = '#5a4a35';
  ctx.beginPath();
  ctx.roundRect(-0.36, -0.28, 0.56, 0.56, 0.12);
  ctx.fill();
  ctx.fillStyle = '#ffb347';
  ctx.beginPath();
  ctx.moveTo(0.14, -0.2);
  ctx.lineTo(0.38, -0.3);
  ctx.lineTo(0.38, 0.3);
  ctx.lineTo(0.14, 0.2);
  ctx.fill();
  ctx.fillStyle = WHITE;
  ctx.beginPath();
  ctx.arc(-0.08, 0, 0.13, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawGlass(x, y, tile) {
  ctx.fillStyle = `${colourOf(tile)}59`;
  ctx.strokeStyle = colourOf(tile);
  ctx.lineWidth = 0.04;
  ctx.beginPath();
  ctx.roundRect(x - 0.34, y - 0.34, 0.68, 0.68, 0.08);
  ctx.fill();
  ctx.stroke();
  signalPath(ctx, SIGNAL_OF[tile], x, y, 0.13);
  ctx.fillStyle = '#fff';
  ctx.fill();
}

function drawEye(x, y, tile, open) {
  const key = tile.toLowerCase();
  const colour = colourOf(key);
  if (open > 0) {
    const glow = ctx.createRadialGradient(x, y, 0.2, x, y, 0.95);
    glow.addColorStop(0, colour);
    glow.addColorStop(1, `${colour}00`);
    ctx.globalAlpha = open * 0.55;
    ctx.fillStyle = glow;
    ctx.fillRect(x - 1, y - 1, 2, 2);
    ctx.globalAlpha = 1;
  }
  drawAperture(ctx, x, y, 0.42, 0.12 + open * 0.8, { blade: '#232a3a', edge: '#68748f', inside: open ? colour : '#05060a' });
  ctx.strokeStyle = colour;
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.arc(x, y, 0.42, 0, TAU);
  ctx.stroke();
  if (!(key in SIGNAL_OF)) return;
  signalPath(ctx, SIGNAL_OF[key], x, y, 0.15);
  ctx.fillStyle = open > 0.5 ? '#10131b' : colour;
  ctx.fill();
}

new ResizeObserver(() => light && draw()).observe(canvas);

/* ---------- input ---------- */

// Arrow keys hop to the nearest mirror in that direction.
mirrorsEl.addEventListener('keydown', (event) => {
  const dir = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].indexOf(event.key);
  const here = event.target.dataset;
  if (dir < 0 || !here.x) return;
  event.preventDefault();
  const [dx, dy] = DIRS[dir];
  const options = [...mirrorsEl.children]
    .map((button) => {
      const ox = button.dataset.x - here.x;
      const oy = button.dataset.y - here.y;
      return { button, ahead: ox * dx + oy * dy, aside: Math.abs(ox * dy) + Math.abs(oy * dx) };
    })
    .filter(({ ahead }) => ahead > 0)
    .sort((a, b) => a.ahead + a.aside * 2 - b.ahead - b.aside * 2);
  options[0]?.button.focus();
});

$('reset').addEventListener('click', () => begin(level));
nextButton.addEventListener('click', () => {
  if (level === LEVELS.length - 1) {
    travel('/chapter4/');
    return;
  }
  begin(level + 1);
  mirrorsEl.firstElementChild.focus({ preventScroll: true });
});

begin(clamp(Math.floor(Number(load().lightLevel)) || 0, 0, LEVELS.length - 1));
openIris({ time: 800 });
