import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFloor, canSee, castRay, distances, isWall, slide } from '../chapter1/maze.js';
import { LEVELS } from '../chapter3/levels.js';
import { isSolved, parse, solve, trace } from '../chapter3/beams.js';

function seeded(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('every floor can be finished, whatever the maze', () => {
  for (let seed = 0; seed < 300; seed++) {
    for (const index of [0, 1, 2]) {
      const { map, start, exit, embers, lamps } = buildFloor(index, seeded(seed));
      const field = distances(map, start);
      const things = [exit, ...embers, ...lamps];
      for (const { x, y } of things) assert.ok(field[y][x] > 0, `floor ${index} seed ${seed}`);
      assert.equal(new Set(things.map(({ x, y }) => `${x},${y}`)).size, things.length);
      assert.equal(lamps.length, index === 2 ? 4 : 0);
      map.forEach((row, y) => row.forEach((_, x) => {
        if (!x || !y || x === row.length - 1 || y === map.length - 1) assert.ok(isWall(map, x, y));
      }));
    }
  }
});

test('the body never ends up inside a wall', () => {
  const rng = seeded(7);
  const { map, start } = buildFloor(2, rng);
  const body = { x: start.x + 0.5, y: start.y + 0.5 };
  let angle = 0;
  for (let i = 0; i < 20000; i++) {
    if (rng() < 0.05) angle = rng() * Math.PI * 2;
    slide(map, body, Math.cos(angle) * 0.15, Math.sin(angle) * 0.15);
    for (const ox of [-0.2, 0.2]) for (const oy of [-0.2, 0.2]) {
      assert.ok(!isWall(map, Math.floor(body.x + ox), Math.floor(body.y + oy)));
    }
  }
});

test('light stops at walls', () => {
  const map = [[1, 1, 1, 1, 1], [1, 0, 1, 0, 1], [1, 1, 1, 1, 1]];
  assert.ok(Math.abs(castRay(map, 1.5, 1.5, 0, 9) - 0.5) < 1e-9);
  assert.equal(canSee(map, { x: 1.5, y: 1.5 }, { x: 3.5, y: 1.5 }), false);
});

test('mirrors, half-mirrors and glass bend light as drawn', () => {
  assert.ok(isSolved(parse(['.W', '>/'])));
  assert.ok(isSolved(parse(['>\\', '.W'])));
  assert.ok(isSolved(parse(['.W.', '>YW'])));
  assert.ok(isSolved(parse(['>rR'])));
  assert.ok(!isSolved(parse(['>R'])));
  assert.ok(!isSolved(parse(['>rbB'])));
});

LEVELS.forEach((level, i) => {
  test(`light level ${i + 1} is solvable in ${level.par} and starts unsolved`, () => {
    const grid = parse(level.rows);
    assert.ok(grid.every((row) => row.length === grid.length));
    assert.equal(trace(grid).lit.size, 0);
    assert.equal(solve(grid)[0].turns, level.par);
  });
});
