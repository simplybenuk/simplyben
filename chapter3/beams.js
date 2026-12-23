// Pure rules for chapter 3. No DOM in here, so the tests can solve every level.
//
//   .        empty            #        wall
//   / \      mirror (turns)   Y Z      half-mirror, leaning like / or \ (turns)
//   > < ^ v  lamp             r b a g  coloured glass
//   W        eye, any light   R B A G  eye that wants one colour

export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // right, down, left, up
const LAMPS = { '>': 0, v: 1, '<': 2, '^': 3 };
const FLIP = { '/': '\\', '\\': '/', Y: 'Z', Z: 'Y' };

export const isTurnable = (tile) => tile in FLIP;
export const isEye = (tile) => 'WRBAG'.includes(tile);
export const isGlass = (tile) => 'rbag'.includes(tile);
export const isLamp = (tile) => tile in LAMPS;
export const lampDirection = (tile) => LAMPS[tile];
export const isHalf = (tile) => tile === 'Y' || tile === 'Z';
export const leansRight = (tile) => tile === '/' || tile === 'Y';
export const turn = (tile) => FLIP[tile];

export const parse = (rows) => rows.map((row) => [...row]);

// "/" swaps right with up and left with down. "\" swaps right with down and left with up.
const reflect = (dir, tile) => (leansRight(tile) ? 3 - dir : dir ^ 1);

/** Follow the light. Returns the drawn segments, the lit eyes and every eye touched. */
export function trace(grid) {
  const segments = [];
  const lit = new Set();
  const touched = new Set();
  const seen = new Set();
  const queue = [];

  grid.forEach((row, y) => row.forEach((tile, x) => {
    if (isLamp(tile)) queue.push({ x, y, dir: LAMPS[tile], colour: 'w', depth: 0 });
  }));

  while (queue.length) {
    const { x, y, dir, colour, depth } = queue.shift();
    const key = `${x},${y},${dir},${colour}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const nx = x + DIRS[dir][0];
    const ny = y + DIRS[dir][1];
    const tile = grid[ny]?.[nx];
    const blocked = tile === undefined || tile === '#' || isLamp(tile);
    segments.push({ x, y, nx, ny, dir, colour, depth, blocked });
    if (blocked) continue;

    const next = { x: nx, y: ny, dir, colour, depth: depth + 1 };
    if (isEye(tile)) {
      const id = `${nx},${ny}`;
      touched.add(id);
      if (tile === 'W' || tile.toLowerCase() === colour) lit.add(id);
    } else if (isGlass(tile)) {
      if (colour === 'w' || colour === tile) queue.push({ ...next, colour: tile });
    } else if (isTurnable(tile)) {
      queue.push({ ...next, dir: reflect(dir, tile) });
      if (isHalf(tile)) queue.push(next);
    } else {
      queue.push(next);
    }
  }
  return { segments, lit, touched };
}

export const countEyes = (grid) => grid.flat().filter(isEye).length;
export const isSolved = (grid) => trace(grid).lit.size === countEyes(grid);

/** Try every arrangement. Returns the number of turns each solution needs, fewest first. */
export function solve(grid) {
  const spots = [];
  grid.forEach((row, y) => row.forEach((tile, x) => isTurnable(tile) && spots.push([x, y])));
  const solutions = [];
  for (let mask = 0; mask < 1 << spots.length; mask++) {
    const attempt = grid.map((row) => [...row]);
    let turns = 0;
    spots.forEach(([x, y], i) => {
      if (mask & (1 << i)) {
        attempt[y][x] = turn(attempt[y][x]);
        turns++;
      }
    });
    if (isSolved(attempt)) solutions.push({ turns, grid: attempt });
  }
  return solutions.sort((a, b) => a.turns - b.turns);
}
