import {
  SIGNALS, chord, drawAperture, lerp, load, openIris, reach, save, signalTone, soundButton, thud, tone,
} from '../game/shared.js';

const ROUNDS = [
  { length: 3, line: 'Send it back.' },
  { length: 4, line: 'Send it back.' },
  { length: 5, line: 'Send it back.' },
  { length: 4, reverse: true, line: 'This one goes back in reverse. Last signal first.' },
  { length: 5, turn: true, line: 'The dial has turned. Follow the colours, not the places.' },
];
const SHAPES = [
  '<circle cx="12" cy="12" r="9"/>',
  '<rect x="4" y="4" width="16" height="16"/>',
  '<path d="M12 2 22 20H2Z"/>',
  '<path d="M12 1 23 12 12 23 1 12Z"/>',
];
const KEYS = { KeyQ: 0, KeyW: 1, KeyA: 2, KeyS: 3 }; // by place on the dial, not by colour

const $ = (id) => document.getElementById(id);
const dial = $('dial');
const padsEl = $('pads');
const core = $('core');
const coreText = $('core-text');
const progressEl = $('progress');
const statusEl = $('status');
const nextLink = $('next-link');
const endlessButton = $('endless');
const iris = core.querySelector('canvas');
soundButton($('sound'));

padsEl.innerHTML = SIGNALS.map((signal, i) =>
  `<button class="pad" type="button" style="--colour:${signal.colour}" aria-label="${signal.name} ${signal.shape}">
    <svg viewBox="0 0 24 24" aria-hidden="true">${SHAPES[i]}</svg></button>`).join('');
const pads = [...padsEl.children];

let state = 'idle'; // idle, playing, listening, done
let run = 0; // a new run cancels everything still waiting from the last one
let round = 0;
let endless = false;
let pattern = [];
let answer = [];
let cursor = 0;
let misses = 0;
let quarter = 0;
const flashes = new Map();

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function setState(next) {
  state = next;
  dial.classList.toggle('listening', next === 'listening');
  coreText.textContent = { idle: 'Start', playing: 'Watch', listening: 'Again', done: '' }[next];
  core.setAttribute('aria-disabled', String(next === 'playing' || next === 'done'));
  core.setAttribute('aria-label', { idle: 'Start', playing: 'Watch the signal', listening: 'Play the signal again', done: 'The way is open' }[next]);
}

function flash(index, time) {
  clearTimeout(flashes.get(index));
  pads[index].classList.add('active');
  flashes.set(index, setTimeout(() => pads[index].classList.remove('active'), time));
}

function turnDial(to) {
  quarter = to;
  padsEl.style.rotate = `${to * 90}deg`;
  for (const pad of pads) pad.firstElementChild.style.rotate = `${-to * 90}deg`;
}

/** Never the same pad three times running. It reads as a stutter. */
function nextSignal(before) {
  const [a, b] = before.slice(-2);
  let pick;
  do pick = Math.floor(Math.random() * 4); while (a === b && pick === a);
  return pick;
}

function makePattern(length) {
  const made = [];
  while (made.length < length) made.push(nextSignal(made));
  return made;
}

const rule = () => (endless ? { turn: pattern.length >= 7, line: 'Send it back.' } : ROUNDS[round]);

function showProgress() {
  progressEl.textContent = endless
    ? `Signal ${pattern.length}, best ${load().relayBest || 0}`
    : `Round ${round + 1} of ${ROUNDS.length}`;
}

async function play() {
  const mine = ++run;
  setState('playing');
  cursor = 0;
  showProgress();
  statusEl.textContent = misses ? 'Watch again.' : 'Watch.';
  if (quarter % 4) {
    turnDial(Math.ceil(quarter / 4) * 4); // back upright before the signal plays
    await wait(750);
  }
  await wait(450);
  // Slows down for anyone having a hard time, speeds up on a long open line.
  const beat = endless ? Math.max(210, 400 - pattern.length * 14) : misses >= 2 ? 560 : 400;
  for (const signal of pattern) {
    if (mine !== run) return;
    flash(signal, beat * 0.65);
    signalTone(signal, { length: beat / 1000 });
    await wait(beat);
  }
  if (mine !== run) return;
  const { turn, reverse, line } = rule();
  if (turn) {
    await wait(200);
    if (mine !== run) return;
    turnDial(quarter + 1 + Math.floor(Math.random() * 3));
    tone(160, { slide: 240, length: 0.6, gain: 0.25 });
    await wait(750);
    if (mine !== run) return;
  }
  answer = reverse ? [...pattern].reverse() : pattern;
  statusEl.textContent = line;
  setState('listening');
}

function startRound(index) {
  round = index;
  misses = 0;
  const order = load().lampOrder;
  // The first signal is the first three lamps you lit downstairs.
  const remembered = index === 0 && Array.isArray(order) && order.length === 4 && order.every((n) => SIGNALS[n]);
  pattern = remembered ? order.slice(0, 3) : makePattern(ROUNDS[index].length);
  play();
}

function start() {
  endless = false;
  nextLink.hidden = true;
  endlessButton.hidden = true;
  openCore(0);
  startRound(0);
}

function startEndless() {
  endless = true;
  misses = 0;
  nextLink.hidden = true;
  endlessButton.hidden = true;
  openCore(0);
  pattern = makePattern(4);
  play();
  core.focus({ preventScroll: true });
}

function finish(line, focus = nextLink) {
  run++;
  setState('done');
  statusEl.textContent = line;
  nextLink.hidden = false;
  endlessButton.hidden = false;
  endlessButton.textContent = endless ? 'Try again' : 'Keep the line open';
  openCore(1);
  focus.focus({ preventScroll: true });
}

async function press(index) {
  if (state !== 'listening') return;
  flash(index, 160);

  if (index !== answer[cursor]) {
    thud();
    dial.classList.remove('wrong');
    void dial.offsetWidth; // restart the animation
    dial.classList.add('wrong');
    if (endless) {
      const reached = pattern.length - 1;
      finish(`Line lost after a signal of ${reached}. Your best is ${load().relayBest || 0}.`, endlessButton);
      return;
    }
    misses++;
    const mine = ++run;
    setState('playing');
    statusEl.textContent = 'Not that one.';
    await wait(900);
    if (mine === run) play();
    return;
  }

  signalTone(index);
  cursor++;
  if (cursor < answer.length) return;

  const mine = ++run;
  setState('playing');
  if (endless) {
    save({ relayBest: Math.max(load().relayBest || 0, pattern.length) });
    showProgress();
    statusEl.textContent = 'Received.';
    await wait(700);
    if (mine !== run) return;
    pattern = [...pattern, nextSignal(pattern)];
    play();
    return;
  }

  chord([523.25, 659.25], 0.08, { gain: 0.2 });
  openCore((round + 1) / ROUNDS.length);
  if (round + 1 === ROUNDS.length) {
    reach(3);
    await wait(500);
    if (mine !== run) return;
    chord(SIGNALS.map((signal) => signal.note), 0.12);
    finish('Received. The relay is open.');
    return;
  }
  statusEl.textContent = round === 0 && load().lampOrder ? 'Received. It remembers the lamps you lit.' : 'Received.';
  await wait(round === 0 ? 1500 : 900);
  if (mine === run) startRound(round + 1);
}

/* ---------- the iris in the middle ---------- */

let shown = 0;
let target = 0;
let drawing = false;

function openCore(to) {
  target = to;
  if (drawing) return;
  drawing = true;
  requestAnimationFrame(paintCore);
}

function paintCore() {
  const size = Math.round(core.clientWidth * Math.min(devicePixelRatio || 1, 2));
  if (iris.width !== size) iris.width = iris.height = size;
  shown = Math.abs(target - shown) < 0.004 ? target : lerp(shown, target, 0.12);
  const g = iris.getContext('2d');
  g.clearRect(0, 0, size, size);
  drawAperture(g, size / 2, size / 2, size / 2 - 1, shown * 0.95, { blade: '#1d2333', edge: '#4d5975', inside: state === 'done' ? '#ffd08a' : '#8a6632' });
  if (shown === target) drawing = false;
  else requestAnimationFrame(paintCore);
}
window.addEventListener('resize', () => openCore(target));

/* ---------- input ---------- */

pads.forEach((pad, index) => {
  pad.addEventListener('pointerdown', (event) => event.button === 0 && press(index));
  pad.addEventListener('click', (event) => event.detail === 0 && press(index)); // Enter and Space
});

window.addEventListener('keydown', (event) => {
  const place = KEYS[event.code];
  if (place === undefined || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  // Find which pad now sits in that corner.
  const clockwise = [0, 1, 3, 2];
  const spot = clockwise.indexOf(place);
  press(clockwise[(((spot - quarter) % 4) + 4) % 4]);
});

core.addEventListener('click', () => {
  if (state === 'idle') start();
  else if (state === 'listening' && !endless) play();
  else if (state === 'listening') statusEl.textContent = 'No repeats on an open line.';
});
$('reset').addEventListener('click', start);
endlessButton.addEventListener('click', startEndless);

setState('idle');
openCore(0);
openIris({ time: 800 });
