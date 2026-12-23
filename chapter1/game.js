import {
  SIGNALS, chord, clamp, closeIris, drawAperture, lerp, load, openIris, reach, reducedMotion,
  save, signalPath, signalTone, soundButton, thud, tone, travel,
} from '../game/shared.js';
import { WALL, buildFloor, canSee, castRay, distances, isWall, openTiles, slide } from './maze.js';

const TAU = Math.PI * 2;
const PLAYER_SPEED = 4.5; // tiles a second, the original pace at 60 frames a second
const WATCHER_SPEED = 2.3;
const WATCHER_HEARING = 9; // steps
const TORCH = { low: 1.9, high: 3.9, burn: 1 / 48 };
const LAMP_REACH = 3.4;
const FINAL_FLOOR = 2;

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const lightCanvas = document.createElement('canvas');
const light = lightCanvas.getContext('2d');
const floorEl = document.getElementById('floor');
const captionEl = document.getElementById('caption');
soundButton(document.getElementById('sound'));

let view = { width: 0, height: 0, ratio: 1, tile: 56 };
let world = null;
let backdrop = null;
let floorIndex = 0;
let player;
let watcher = null;
let sparks = [];
let phase = 'closed'; // closed, playing
let clock = 0;
let pingIn = 0;
let shake = 0;
let captionTimer = 0;

/* ---------- words ---------- */

function say(text, seconds = 4.5) {
  clearTimeout(captionTimer);
  captionEl.textContent = text;
  captionEl.classList.add('shown');
  if (seconds) captionTimer = setTimeout(() => captionEl.classList.remove('shown'), seconds * 1000);
}

const touchFirst = matchMedia('(hover: none) and (pointer: coarse)').matches;
const OPENING_LINES = [
  touchFirst ? 'Find the exit. Drag anywhere to move.' : 'Find the exit. Arrow keys, WASD or drag to move.',
  'The torch is burning down. Embers will feed it.',
  'Light all four lamps to open the door. You are not alone down here.',
];

/* ---------- floors ---------- */

function startFloor(index) {
  floorIndex = index;
  const floor = buildFloor(index);
  world = {
    ...floor,
    seen: floor.map.map((row) => row.map(() => 0)),
    embers: floor.embers.map((tile) => ({ x: tile.x + 0.5, y: tile.y + 0.5, taken: false })),
    lamps: floor.lamps.map((tile, i) => ({
      x: tile.x + 0.5, y: tile.y + 0.5, signal: i, lit: false, glow: 0,
      shape: visibleFrom(floor.map, tile.x + 0.5, tile.y + 0.5, LAMP_REACH),
    })),
    exit: {
      x: floor.exit.x + 0.5, y: floor.exit.y + 0.5, open: index === FINAL_FLOOR ? 0 : 0.8,
      shape: visibleFrom(floor.map, floor.exit.x + 0.5, floor.exit.y + 0.5, 2.6),
    },
    order: [],
  };
  player = {
    x: floor.start.x + 0.5, y: floor.start.y + 0.5, vx: 0, vy: 0, fuel: 1, stride: 0, tile: '', field: null,
  };
  watcher = null;
  sparks = [];
  floorEl.textContent = `Floor ${index + 1} of 3`;
  drawBackdrop();
  say(OPENING_LINES[index], index ? 6 : 0);
  phase = 'playing';
  canvas.focus({ preventScroll: true });
  openIris({ time: 900 });
}

async function leaveFloor() {
  phase = 'closed';
  chord([392, 523.25, 659.25]);
  if (floorIndex === FINAL_FLOOR) {
    const time = (load().mazeRun || 0) + clock;
    const best = load().mazeBest;
    save({ mazeRun: 0, mazeFloor: 0, mazeBest: best ? Math.min(best, time) : time, lampOrder: world.order });
    reach(2);
    travel('/chapter2/', { time: 900 });
    return;
  }
  save({ mazeFloor: floorIndex + 1, mazeRun: (load().mazeRun || 0) + clock });
  clock = 0;
  await closeIris({ time: 700 });
  startFloor(floorIndex + 1);
}

/* ---------- input ---------- */

const held = new Set();
let stick = null;
const KEYS = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};

window.addEventListener('keydown', (event) => {
  const way = KEYS[event.code];
  if (!way || event.metaKey || event.ctrlKey || event.altKey) return;
  event.preventDefault();
  held.add(way);
});
window.addEventListener('keyup', (event) => held.delete(KEYS[event.code]));

canvas.addEventListener('pointerdown', (event) => {
  if (stick || event.button) return;
  canvas.setPointerCapture(event.pointerId);
  stick = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
});
canvas.addEventListener('pointermove', (event) => {
  if (event.pointerId !== stick?.id) return;
  stick.dx = event.clientX - stick.x;
  stick.dy = event.clientY - stick.y;
  // The base trails the finger, so reversing never needs a long drag back.
  const far = Math.hypot(stick.dx, stick.dy);
  if (far > 56) {
    stick.x += stick.dx * (1 - 56 / far);
    stick.y += stick.dy * (1 - 56 / far);
  }
});
const dropStick = (event) => {
  if (event.pointerId === stick?.id) stick = null;
};
canvas.addEventListener('pointerup', dropStick);
canvas.addEventListener('pointercancel', dropStick);
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
window.addEventListener('blur', () => {
  held.clear();
  stick = null;
});

function wish() {
  let x = held.has('right') - held.has('left');
  let y = held.has('down') - held.has('up');
  if (stick) {
    const far = Math.hypot(stick.dx, stick.dy);
    if (far > 8) {
      const push = Math.min(1, far / 36);
      x = (stick.dx / far) * push;
      y = (stick.dy / far) * push;
    }
  }
  const size = Math.hypot(x, y);
  return size > 1 ? { x: x / size, y: y / size } : { x, y };
}

/* ---------- rules ---------- */

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const panTo = (thing) => (thing.x - player.x) / 6;
const inLampLight = (x, y) => world.lamps.some((lamp) => lamp.lit && gap(lamp, { x, y }) < 1.9);

function burst(x, y, colour, count) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * TAU;
    const speed = 0.5 + Math.random() * 2;
    sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 0.5 + Math.random() * 0.6, colour });
  }
}

function update(dt) {
  clock += dt;
  const want = wish();
  const grip = 1 - Math.exp(-dt * 16);
  player.vx = lerp(player.vx, want.x * PLAYER_SPEED, grip);
  player.vy = lerp(player.vy, want.y * PLAYER_SPEED, grip);
  player.stride += slide(world.map, player, player.vx * dt, player.vy * dt);
  if (player.stride > 1.15) {
    player.stride = 0;
    if (floorIndex === 0 && clock > 2) captionEl.classList.remove('shown');
    tone(85 + Math.random() * 20, { slide: 55, length: 0.07, gain: 0.12 });
  }

  const tx = Math.floor(player.x);
  const ty = Math.floor(player.y);
  if (player.tile !== `${tx},${ty}`) {
    player.tile = `${tx},${ty}`;
    player.field = distances(world.map, { x: tx, y: ty });
    remember();
  }

  if (floorIndex > 0) {
    const before = player.fuel;
    const sheltered = inLampLight(player.x, player.y);
    player.fuel = clamp(player.fuel + (sheltered ? dt * 0.5 : -dt * TORCH.burn), 0, 1);
    if (before > 0.2 && player.fuel <= 0.2) say('The torch is almost out.');
  }

  for (const ember of world.embers) {
    if (ember.taken || gap(ember, player) > 0.55) continue;
    ember.taken = true;
    player.fuel = Math.min(1, player.fuel + 0.55);
    burst(ember.x, ember.y, '#ffb347', 14);
    tone(330, { slide: 660, length: 0.25, type: 'triangle', gain: 0.35 });
  }

  for (const lamp of world.lamps) {
    if (lamp.lit) lamp.glow = Math.min(1, lamp.glow + dt * 2.5);
    else if (gap(lamp, player) < 0.6) lightLamp(lamp);
  }

  if (watcher) moveWatcher(dt);
  if (phase !== 'playing') return;

  const ready = world.lamps.every((lamp) => lamp.lit);
  const wide = ready ? 0.9 : 0.12 * world.order.length;
  world.exit.open = lerp(world.exit.open, wide, 1 - Math.exp(-dt * 3));
  if (ready && gap(world.exit, player) < 0.45) {
    leaveFloor();
    return;
  }
  pingExit(dt, ready);
}

/** The way out hums. It gets quicker and louder as the walk to it gets shorter. */
function pingExit(dt, ready) {
  pingIn -= dt;
  if (pingIn > 0 || !ready) return;
  const steps = player.field[Math.floor(world.exit.y)][Math.floor(world.exit.x)];
  const near = clamp(1 - steps / 30, 0, 1);
  pingIn = lerp(2.6, 0.55, near);
  tone(587.33, { length: 0.5, gain: 0.03 + near * 0.16, pan: panTo(world.exit) });
}

function lightLamp(lamp) {
  lamp.lit = true;
  world.order.push(lamp.signal);
  player.fuel = 1;
  burst(lamp.x, lamp.y, SIGNALS[lamp.signal].colour, 26);
  signalTone(lamp.signal, { length: 0.9 });
  const left = 4 - world.order.length;
  if (left === 3) {
    wakeWatcher();
    say('One. Something noticed. It will not cross lamplight.', 6);
  } else say(['The door is open.', 'Three. One left.', 'Two. Halfway.'][left]);
  if (!left) chord(SIGNALS.map((signal) => signal.note), 0.12);
}

function wakeWatcher() {
  const field = distances(world.map, { x: Math.floor(player.x), y: Math.floor(player.y) });
  const tiles = openTiles(world.map).filter(({ x, y }) => !inLampLight(x + 0.5, y + 0.5));
  const far = tiles.reduce((a, b) => (field[b.y][b.x] > field[a.y][a.x] ? b : a));
  watcher = { x: far.x + 0.5, y: far.y + 0.5, blink: 2, step: null, last: '', alert: false };
}

function moveWatcher(dt) {
  watcher.blink -= dt;
  if (watcher.blink < -0.14) watcher.blink = 1.5 + Math.random() * 4;

  if (!watcher.step) {
    const x = Math.floor(watcher.x);
    const y = Math.floor(watcher.y);
    const { field } = player;
    const alert = field[y][x] <= WATCHER_HEARING && !inLampLight(player.x, player.y);
    if (alert && !watcher.alert) {
      tone(98, { slide: 73, length: 0.9, type: 'sawtooth', gain: 0.16, pan: panTo(watcher) });
    }
    watcher.alert = alert;
    let ways = [[1, 0], [0, 1], [-1, 0], [0, -1]]
      .map(([dx, dy]) => ({ x: x + dx, y: y + dy }))
      .filter((t) => !isWall(world.map, t.x, t.y) && !inLampLight(t.x + 0.5, t.y + 0.5));
    if (!ways.length) return;
    if (alert) ways.sort((a, b) => field[a.y][a.x] - field[b.y][b.x]);
    else {
      // Wander, and only turn back at a dead end.
      const onward = ways.filter((t) => `${t.x},${t.y}` !== watcher.last);
      if (onward.length) ways = [onward[Math.floor(Math.random() * onward.length)]];
    }
    watcher.last = `${x},${y}`;
    [watcher.step] = ways;
  }

  const tx = watcher.step.x + 0.5;
  const ty = watcher.step.y + 0.5;
  const far = Math.hypot(tx - watcher.x, ty - watcher.y);
  const pace = WATCHER_SPEED * (watcher.alert ? 1.25 : 0.7) * dt;
  if (far <= pace) {
    watcher.x = tx;
    watcher.y = ty;
    watcher.step = null;
  } else {
    watcher.x += ((tx - watcher.x) / far) * pace;
    watcher.y += ((ty - watcher.y) / far) * pace;
  }

  if (gap(watcher, player) < 0.6 && !inLampLight(player.x, player.y)) caught();
}

async function caught() {
  phase = 'closed';
  shake = 1;
  thud();
  tone(196, { slide: 49, length: 0.8, type: 'sawtooth', gain: 0.2 });
  await closeIris({ time: 380 });
  const lamp = world.lamps.find((one) => one.signal === world.order.at(-1));
  Object.assign(player, { x: lamp.x, y: lamp.y, vx: 0, vy: 0, fuel: 1, tile: '' });
  wakeWatcher();
  say('It blew the torch out. You wake beside the last lamp.', 5);
  phase = 'playing';
  openIris({ time: 700 });
}

/* ---------- light ---------- */

/** Everything visible from a point: the open floor, plus each wall block the light lands on. */
function visibleFrom(map, x, y, far, rays = 260) {
  const points = [];
  const blocks = new Map();
  for (let i = 0; i < rays; i++) {
    const angle = (i / rays) * TAU;
    const hit = castRay(map, x, y, angle, far) + 0.02;
    const px = x + Math.cos(angle) * hit;
    const py = y + Math.sin(angle) * hit;
    points.push(px, py);
    const tx = Math.floor(px);
    const ty = Math.floor(py);
    if (hit < far && isWall(map, tx, ty)) blocks.set(ty * map.length + tx, [tx, ty]);
  }
  return { points, blocks: [...blocks.values()] };
}

function torchReach() {
  if (floorIndex === 0) return 3.7;
  return lerp(TORCH.low, TORCH.high, Math.sqrt(player.fuel));
}

/** Mark tiles as explored, so the way back stays faintly visible. */
function remember() {
  const { map, seen } = world;
  const far = torchReach() - 0.4;
  map.forEach((row, y) => row.forEach((tile, x) => {
    const centre = { x: x + 0.5, y: y + 0.5 };
    if (tile === WALL || seen[y][x] || gap(centre, player) > far || !canSee(map, player, centre)) return;
    // A floor tile brings the walls around it.
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || map[y + dy][x + dx] === WALL) seen[y + dy][x + dx] = 1;
      }
    }
  }));
}

function shine({ points, blocks }, x, y, far, colour, strength) {
  const glow = light.createRadialGradient(x, y, 0, x, y, far);
  glow.addColorStop(0, colour);
  glow.addColorStop(0.35, `${colour}c0`);
  glow.addColorStop(0.7, `${colour}48`);
  glow.addColorStop(1, `${colour}00`);
  light.globalAlpha = clamp(strength, 0, 1);
  light.fillStyle = glow;
  light.beginPath();
  for (let i = 0; i < points.length; i += 2) light.lineTo(points[i], points[i + 1]);
  light.closePath();
  for (const [bx, by] of blocks) light.rect(bx, by, 1.01, 1.01);
  light.fill();
}

/* ---------- drawing ---------- */

const grain = (x, y, n = 0) => {
  const v = Math.sin(x * 127.1 + y * 311.7 + n * 74.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Paint the whole floor once, fully lit. The light canvas darkens it every frame. */
function drawBackdrop() {
  const { map } = world;
  const size = map.length;
  const px = Math.min(Math.round(view.tile * view.ratio), Math.floor(4096 / size));
  backdrop = document.createElement('canvas');
  backdrop.width = backdrop.height = size * px;
  const g = backdrop.getContext('2d');
  g.scale(px, px);
  map.forEach((row, y) => row.forEach((tile, x) => (tile === WALL ? drawWall(g, x, y) : drawSlab(g, x, y))));
}

function drawSlab(g, x, y) {
  const line = 0.03;
  g.fillStyle = `hsl(30 9% ${40 + grain(x, y) * 7}%)`;
  g.fillRect(x, y, 1.01, 1.01);
  g.fillStyle = 'rgb(20 16 14 / 0.4)';
  g.fillRect(x, y, 1, line);
  g.fillRect(x, y, line, 1);
  if (grain(x, y, 1) > 0.5) g.fillRect(x + 0.5, y, line, 0.5);
  else g.fillRect(x, y + 0.5, 0.6, line);
  g.fillStyle = 'rgb(20 16 14 / 0.25)';
  for (let i = 0; i < 4; i++) g.fillRect(x + grain(x, y, i + 2) * 0.95, y + grain(y, x, i + 7) * 0.95, 0.04, 0.03);
  if (!isWall(world.map, x, y - 1)) return;
  const shade = g.createLinearGradient(0, y, 0, y + 0.35);
  shade.addColorStop(0, 'rgb(0 0 0 / 0.55)');
  shade.addColorStop(1, 'rgb(0 0 0 / 0)');
  g.fillStyle = shade;
  g.fillRect(x, y, 1, 0.35);
}

function drawWall(g, x, y) {
  g.fillStyle = `hsl(222 13% ${41 + grain(x, y) * 5}%)`;
  g.fillRect(x, y, 1.01, 1.01);
  if (isWall(world.map, x, y + 1)) return;
  // Where the wall faces you, show courses of brick.
  g.fillStyle = '#2a2623';
  g.fillRect(x, y + 0.4, 1.01, 0.61);
  for (let course = 0; course < 3; course++) {
    const shift = course % 2 ? 0.25 : 0;
    for (let brick = -1; brick < 2; brick++) {
      const left = Math.max(x, x + brick * 0.5 + shift + 0.015);
      const right = Math.min(x + 1, x + (brick + 1) * 0.5 + shift - 0.015);
      if (right <= left) continue;
      g.fillStyle = `hsl(20 24% ${46 + grain(x + brick, y, course) * 12}%)`;
      g.fillRect(left, y + 0.42 + course * 0.195, right - left, 0.17);
    }
  }
  g.fillStyle = 'rgb(255 255 255 / 0.22)';
  g.fillRect(x, y + 0.38, 1.01, 0.025);
}

function resize() {
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const width = innerWidth;
  const height = innerHeight;
  view = { width, height, ratio, tile: Math.round(clamp(Math.min(width, height) / 8.5, 42, 92)) };
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  lightCanvas.width = Math.ceil(width / 2);
  lightCanvas.height = Math.ceil(height / 2);
  if (world) drawBackdrop();
}
window.addEventListener('resize', resize);

// The way out stays secret until you could really see it. The last door, once open, calls out.
const exitShows = () => world.exit.open > 0.5 && (floorIndex === FINAL_FLOOR || canSee(world.map, player, world.exit));

function draw(now) {
  const { width, height, ratio, tile } = view;
  const calm = reducedMotion.matches;
  const jolt = calm ? 0 : shake * 8;
  const ox = width / 2 - player.x * tile + (Math.random() - 0.5) * jolt;
  const oy = height / 2 - player.y * tile + (Math.random() - 0.5) * jolt;
  const place = (target, scale) => target.setTransform(tile * scale, 0, 0, tile * scale, ox * scale, oy * scale);

  // Build the light: explored tiles faintly, then every flame.
  light.setTransform(1, 0, 0, 1, 0, 0);
  light.globalCompositeOperation = 'source-over';
  light.globalAlpha = 1;
  light.fillStyle = '#000';
  light.fillRect(0, 0, lightCanvas.width, lightCanvas.height);
  place(light, 0.5);
  light.fillStyle = '#1c2233';
  world.seen.forEach((row, y) => row.forEach((known, x) => known && light.fillRect(x, y, 1.02, 1.02)));
  light.globalCompositeOperation = 'lighter';
  const flicker = calm ? 1 : 0.94 + Math.sin(now / 90) * 0.025 + Math.sin(now / 37) * 0.02 + Math.random() * 0.015;
  const far = torchReach() * (0.6 + flicker * 0.4);
  shine(visibleFrom(world.map, player.x, player.y, far, 540), player.x, player.y, far, '#ffd9a0', flicker);
  for (const lamp of world.lamps) {
    if (lamp.lit) shine(lamp.shape, lamp.x, lamp.y, LAMP_REACH, SIGNALS[lamp.signal].colour, lamp.glow);
  }
  if (exitShows()) shine(world.exit.shape, world.exit.x, world.exit.y, 2.6, '#5dffa9', 0.7);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  place(ctx, ratio);
  const size = world.map.length;
  ctx.drawImage(backdrop, 0, 0, size, size);
  for (const lamp of world.lamps) drawLampPost(lamp);
  drawAperture(ctx, world.exit.x, world.exit.y, 0.44, world.exit.open, { blade: '#5b6474', edge: '#aeb8ca', inside: '#8dffc4' });

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(lightCanvas, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'source-over';
  place(ctx, ratio);

  // Things that glow on their own go on top of the dark.
  for (const lamp of world.lamps) drawLampFlame(lamp, now, calm);
  for (const ember of world.embers) if (!ember.taken) drawEmber(ember, now, calm);
  if (watcher) drawWatcher();
  drawSparks();
  drawPlayer(now, calm);
  if (stick) drawStick();
}

function halo(x, y, radius, colour, strength) {
  const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
  glow.addColorStop(0, colour);
  glow.addColorStop(1, `${colour}00`);
  ctx.globalAlpha = strength;
  ctx.fillStyle = glow;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  ctx.globalAlpha = 1;
}

function disc(x, y, radius, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
}

function drawLampPost({ x, y }) {
  disc(x, y, 0.36, '#4b4238');
  ctx.strokeStyle = '#b39a78';
  ctx.lineWidth = 0.05;
  ctx.stroke();
}

function drawLampFlame(lamp, now, calm) {
  const { colour } = SIGNALS[lamp.signal];
  const pulse = calm ? 0.5 : 0.5 + Math.sin(now / 420 + lamp.signal) * 0.5;
  halo(lamp.x, lamp.y, lamp.lit ? 0.95 : 0.6, colour, lamp.lit ? 0.6 : 0.2 + pulse * 0.2);
  signalPath(ctx, lamp.signal, lamp.x, lamp.y, 0.19);
  if (lamp.lit) {
    ctx.fillStyle = colour;
    ctx.fill();
  }
  ctx.strokeStyle = lamp.lit ? 'rgb(255 255 255 / 0.75)' : colour;
  ctx.lineWidth = 0.04;
  ctx.globalAlpha = lamp.lit ? 1 : 0.55 + pulse * 0.35;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawEmber(ember, now, calm) {
  if (gap(ember, player) > torchReach() + 1.5 || !canSee(world.map, player, ember)) return;
  const pulse = calm ? 0.5 : 0.5 + Math.sin(now / 200 + ember.x * 5) * 0.5;
  halo(ember.x, ember.y, 0.5, '#ff7a2e', 0.4 + pulse * 0.25);
  disc(ember.x, ember.y, 0.08 + pulse * 0.02, '#ffcf87');
}

function drawWatcher() {
  const near = gap(watcher, player);
  if (near > 7) return;
  halo(watcher.x, watcher.y, 0.55, '#000000', 0.95);
  const lids = watcher.blink < 0 ? 0.1 : watcher.alert ? 1 : 0.6;
  const lean = Math.atan2(player.y - watcher.y, player.x - watcher.x);
  ctx.globalAlpha = clamp(1.4 - near / 6, 0.15, 1);
  for (const side of [-1, 1]) {
    const x = watcher.x + side * 0.14 + Math.cos(lean) * 0.05;
    const y = watcher.y + Math.sin(lean) * 0.05;
    ctx.fillStyle = watcher.alert ? '#fff3cf' : '#b9c2d6';
    ctx.beginPath();
    ctx.ellipse(x, y, 0.085, 0.1 * lids, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(lean) * 0.03, y + Math.sin(lean) * 0.03, 0.03, 0.05 * lids, 0, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawSparks() {
  for (const spark of sparks) {
    ctx.globalAlpha = clamp(spark.life * 2, 0, 1);
    disc(spark.x, spark.y, 0.02 + spark.life * 0.035, spark.colour);
  }
  ctx.globalAlpha = 1;
}

/** You: a small flame that leans back as it runs, and shrinks as the torch burns down. */
function drawPlayer(now, calm) {
  const { x, y, vx, vy } = player;
  const power = floorIndex ? 0.55 + player.fuel * 0.45 : 1;
  const sway = calm ? 0 : Math.sin(now / 110) * 0.025;
  halo(x, y, 0.85 * power, '#ff9d2e', 0.45);
  ctx.fillStyle = '#ffaa00';
  ctx.beginPath();
  ctx.moveTo(x - 0.2, y + 0.05);
  ctx.quadraticCurveTo(x - 0.2, y - 0.12, x + sway - vx * 0.035, y - 0.36 * power - vy * 0.025);
  ctx.quadraticCurveTo(x + 0.2, y - 0.12, x + 0.2, y + 0.05);
  ctx.arc(x, y + 0.05, 0.2, 0, Math.PI);
  ctx.fill();
  disc(x, y + 0.08, 0.105, '#fff1c4');
}

function drawStick() {
  const { ratio } = view;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgb(255 255 255 / 0.22)';
  ctx.beginPath();
  ctx.arc(stick.x, stick.y, 44, 0, TAU);
  ctx.stroke();
  disc(stick.x + stick.dx * 0.7, stick.y + stick.dy * 0.7, 17, 'rgb(255 255 255 / 0.28)');
}

/* ---------- loop ---------- */

let last = performance.now();
function loop(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05); // steady speed on any screen, no leaps after a pause
  last = now;
  if (phase === 'playing') update(dt);
  shake = Math.max(0, shake - dt * 2.5);
  for (const spark of sparks) {
    spark.life -= dt;
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
    spark.vx *= 1 - dt * 2.5;
    spark.vy *= 1 - dt * 2.5;
  }
  sparks = sparks.filter((spark) => spark.life > 0);
  draw(now);
  requestAnimationFrame(loop);
}

function begin() {
  clock = 0;
  startFloor(clamp(Math.floor(Number(load().mazeFloor)) || 0, 0, FINAL_FLOOR));
}
window.addEventListener('iris:return', begin);

resize();
begin();
requestAnimationFrame(loop);
