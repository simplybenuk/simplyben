// Pure maze rules for chapter 1. No DOM in here, so the tests can walk every floor.

export const FLOOR = 0;
export const WALL = 1;
export const START = 2;
export const EXIT = 3;

// The original hand-drawn maze. Still the first thing you get lost in.
export const FIRST_FLOOR = [
  [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
  [1,3,0,0,1,0,0,0,0,0,1,0,0,0,1],
  [1,1,1,0,1,0,1,1,1,0,1,0,1,0,1],
  [1,0,0,0,0,0,1,0,0,0,1,0,1,0,1],
  [1,0,1,1,1,1,1,0,1,1,1,0,1,0,1],
  [1,0,0,0,0,0,0,0,0,0,0,0,1,0,1],
  [1,1,1,0,1,1,1,1,1,1,1,1,1,0,1],
  [1,0,0,0,1,0,0,0,0,0,0,0,0,0,1],
  [1,0,1,1,1,0,1,1,1,1,1,0,1,1,1],
  [1,0,0,0,0,0,1,0,0,0,1,0,0,0,1],
  [1,1,1,1,1,0,1,0,1,0,1,1,1,0,1],
  [1,0,0,0,1,0,0,0,1,0,0,0,0,0,1],
  [1,0,1,0,1,1,1,1,1,1,1,1,1,0,1],
  [1,0,1,0,0,0,0,0,2,0,0,0,0,0,1],
  [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
];

export const isWall = (map, x, y) => (map[y]?.[x] ?? WALL) === WALL;

const STEPS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Walking distance from a tile to everywhere else. Unreachable tiles are -1. */
export function distances(map, from) {
  const out = map.map((row) => row.map(() => -1));
  const queue = [from];
  out[from.y][from.x] = 0;
  for (let i = 0; i < queue.length; i++) {
    const { x, y } = queue[i];
    for (const [dx, dy] of STEPS) {
      if (isWall(map, x + dx, y + dy) || out[y + dy][x + dx] !== -1) continue;
      out[y + dy][x + dx] = out[y][x] + 1;
      queue.push({ x: x + dx, y: y + dy });
    }
  }
  return out;
}

export function openTiles(map) {
  const tiles = [];
  map.forEach((row, y) => row.forEach((tile, x) => tile !== WALL && tiles.push({ x, y })));
  return tiles;
}

const exitsFrom = (map, { x, y }) => STEPS.filter(([dx, dy]) => !isWall(map, x + dx, y + dy)).length;

/** Depth-first maze on odd tiles, then knock through some dead ends so there are loops. */
export function carve(size, rng, braid) {
  const map = Array.from({ length: size }, () => Array(size).fill(WALL));
  const stack = [{ x: 1, y: 1 }];
  map[1][1] = FLOOR;
  while (stack.length) {
    const { x, y } = stack[stack.length - 1];
    const ways = STEPS.filter(([dx, dy]) => map[y + dy * 2]?.[x + dx * 2] === WALL);
    if (!ways.length) {
      stack.pop();
      continue;
    }
    const [dx, dy] = ways[Math.floor(rng() * ways.length)];
    map[y + dy][x + dx] = FLOOR;
    map[y + dy * 2][x + dx * 2] = FLOOR;
    stack.push({ x: x + dx * 2, y: y + dy * 2 });
  }
  for (const tile of openTiles(map)) {
    if (exitsFrom(map, tile) !== 1 || rng() > braid) continue;
    const ways = STEPS.filter(([dx, dy]) =>
      isWall(map, tile.x + dx, tile.y + dy) && map[tile.y + dy * 2]?.[tile.x + dx * 2] === FLOOR);
    if (!ways.length) continue;
    const [dx, dy] = ways[Math.floor(rng() * ways.length)];
    map[tile.y + dy][tile.x + dx] = FLOOR;
  }
  return map;
}

/** Pick tiles far from each other and from everything already placed. */
function spread(map, count, taken) {
  const fields = taken.map((tile) => distances(map, tile));
  const picks = [];
  const tiles = openTiles(map).filter(({ x, y }) => x % 2 && y % 2);
  while (picks.length < count) {
    let best = null;
    let bestScore = 0;
    for (const tile of tiles) {
      const nearest = Math.min(...fields.map((field) => field[tile.y][tile.x]));
      const score = nearest + (exitsFrom(map, tile) === 1 ? 3 : 0);
      if (nearest > 0 && score > bestScore) {
        best = tile;
        bestScore = score;
      }
    }
    picks.push(best);
    fields.push(distances(map, best));
  }
  return picks;
}

/**
 * Floor 0 is the original. Floor 1 is bigger and the torch burns down.
 * Floor 2 has four lamps to light before the door will open.
 */
export function buildFloor(index, rng = Math.random) {
  if (index === 0) {
    const map = FIRST_FLOOR.map((row) => [...row]);
    const tiles = openTiles(map);
    return {
      map,
      start: tiles.find(({ x, y }) => map[y][x] === START),
      exit: tiles.find(({ x, y }) => map[y][x] === EXIT),
      embers: [],
      lamps: [],
    };
  }

  const map = carve(index === 1 ? 19 : 21, rng, index === 1 ? 0.35 : 0.75);
  const middle = (map.length - 1) / 2;
  const start = index === 1
    ? { x: 1, y: map.length - 2 }
    : { x: middle | 1, y: middle | 1 };
  const field = distances(map, start);
  const exit = openTiles(map).reduce((a, b) => (field[b.y][b.x] > field[a.y][a.x] ? b : a));
  map[start.y][start.x] = START;
  map[exit.y][exit.x] = EXIT;
  const lamps = index === 2 ? spread(map, 4, [start, exit]) : [];
  const embers = spread(map, index === 1 ? 7 : 6, [start, exit, ...lamps]);
  return { map, start, exit, embers, lamps };
}

/** Distance along a ray to the first wall, in tiles. */
export function castRay(map, x, y, angle, max) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let tx = Math.floor(x);
  let ty = Math.floor(y);
  const stepX = Math.sign(dx);
  const stepY = Math.sign(dy);
  const gapX = dx ? Math.abs(1 / dx) : Infinity;
  const gapY = dy ? Math.abs(1 / dy) : Infinity;
  let sideX = dx ? (dx > 0 ? tx + 1 - x : x - tx) * gapX : Infinity;
  let sideY = dy ? (dy > 0 ? ty + 1 - y : y - ty) * gapY : Infinity;
  let far = 0;
  while (far < max) {
    if (sideX < sideY) {
      far = sideX;
      sideX += gapX;
      tx += stepX;
    } else {
      far = sideY;
      sideY += gapY;
      ty += stepY;
    }
    if (isWall(map, tx, ty)) return Math.min(far, max);
  }
  return max;
}

export function canSee(map, a, b) {
  const far = Math.hypot(b.x - a.x, b.y - a.y);
  return castRay(map, a.x, a.y, Math.atan2(b.y - a.y, b.x - a.x), far) >= far - 0.01;
}

/**
 * Move a small square body, sliding along walls. When a wall clips a corner,
 * ease the body toward the open lane so turnings are easy to take.
 */
export function slide(map, body, dx, dy, half = 0.2) {
  const fits = (x, y) =>
    !isWall(map, Math.floor(x - half), Math.floor(y - half)) &&
    !isWall(map, Math.floor(x + half), Math.floor(y - half)) &&
    !isWall(map, Math.floor(x - half), Math.floor(y + half)) &&
    !isWall(map, Math.floor(x + half), Math.floor(y + half));
  const { x: x0, y: y0 } = body;
  const centre = (v) => Math.floor(v) + 0.5;
  const ease = (from, to, most) => from + Math.max(-most, Math.min(most, to - from));

  if (dx && fits(body.x + dx, body.y)) body.x += dx;
  else if (dx && Math.abs(dx) > Math.abs(dy) && !isWall(map, Math.floor(body.x) + Math.sign(dx), Math.floor(body.y))) {
    body.y = ease(body.y, centre(body.y), Math.abs(dx));
  }
  if (dy && fits(body.x, body.y + dy)) body.y += dy;
  else if (dy && Math.abs(dy) > Math.abs(dx) && !isWall(map, Math.floor(body.x), Math.floor(body.y) + Math.sign(dy))) {
    body.x = ease(body.x, centre(body.x), Math.abs(dy));
  }
  return Math.hypot(body.x - x0, body.y - y0);
}
