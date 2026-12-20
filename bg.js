// Tetris + Snake background animation (Canvas 2D)
//
// Performance notes:
// - The board (empty cells) and the placed blocks are cached in offscreen layers and only
//   redrawn when they change; each frame just copies them and draws the few moving parts.
// - Colours are pre-blended over white so most drawing is opaque (no per-cell alpha state).
// - The AI evaluates placements in place (no grid copies) and the snake uses an index-based BFS.
// - On touch devices, the address bar showing/hiding no longer triggers a relayout.

const canvas = document.getElementById('bg');
const ctx = canvas.getContext('2d', { alpha: false });
const COARSE = window.matchMedia && matchMedia('(pointer: coarse)').matches;
const REDUCED_MOTION = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const DPR = Math.max(1, Math.min(COARSE ? 1.5 : 2, window.devicePixelRatio || 1));

// Dynamic view/layout config (computed on resize)
let gridW = 30;
let gridH = 22;
let CELL = 28; // px per cell (can be fractional)
const MARGIN = 2; // px gap between cells
let PITCH = CELL + MARGIN;
let padX = 20; // dynamic padding to center grid
let padY = 20;

// Colors (light mode)
const BG_COLOR = '#ffffff';
const EMPTY_COLOR = '#f1f3f5';
const BLOCK_COLOR = '#a8b2c1';
const SNAKE_COLOR = '#1e824c';
const SNAKE_TAIL = '#3db37a';
const APPLE_COLOR = '#d12f2f';
const FALLING_PIECE_COLOR = '#b9c4d8';

// Transparency controls
const ALPHA_BLOCK = 0.10;      // board cells and placed blocks
const ALPHA_PARTICLE = 0.1;    // particles
const ALPHA_SNAKE = 0.40;      // snake segments
const ALPHA_APPLE = 0.40;      // apple
// Falling piece alpha range by proximity to landing
const FALLING_ALPHA_FAR = 0.03;   // when far from landing
const FALLING_ALPHA_NEAR = 0.12;  // when very close to landing

// Pre-blend a colour at some alpha over the white background -> opaque colour string
function overWhite(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (c) => Math.round(255 * (1 - a) + c * a);
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}
const COL_EMPTY = overWhite(EMPTY_COLOR, ALPHA_BLOCK);
const COL_BLOCK = overWhite(BLOCK_COLOR, ALPHA_BLOCK);

// Logic config
const SNAKE_MIN_BUILD_ROWS = 6;
const SNAKE_MAX_LEN = 4;
const SNAKE_STEP_MS_SLOW = 320;
const SNAKE_STEP_MS_FAST = 10;
// Controls how strongly snake speed increases with number of filled rows
const SNAKE_SPEED_RATE = 3.0;
const PIECE_GRAVITY_MS_DEFAULT = 60;
const GRAVITY_MIN_MS = 10;
const BALANCE_INTERVAL_MS = 3000; // how often to balance the world speed with the snake speed
const AUTO_BALANCE = true;
const NEXT_PREVIEW = 5;
let maxConcurrentPieces = 10; // dynamic based on world size

// Global rates
const HEIGHT_TO_FALL_MS_RATE = 2;
const WIDTH_TO_CONCURRENCY_RATE = 0.3;
const BASE_W_BASELINE = 20;
const BASE_H_BASELINE = 22;
// Block size scaling with viewport: larger screens => larger blocks (fewer cells)
const BASE_VIEWPORT_W = 1280;
const BASE_VIEWPORT_H = 720;
const BASE_MIN_CELL_PX = 16;
const CELL_SIZE_SCALE_RATE = 1;
const MAX_CELL_PX = 64;

// Particles
const PARTICLE_GRAVITY = 0.0008;
const ROW_PARTICLES_PER_BLOCK = 3;
const APPLE_PARTICLES = 18;
const ROW_PARTICLE_COLOR = 'rgb(150,150,170)';
const APPLE_PARTICLE_COLOR = 'rgb(220,100,100)';

// AI Weights
const AI_WEIGHTS = {
  aggregate_height: -0.510066,
  complete_lines: 0.760666,
  holes: -0.35663,
  bumpiness: -0.184483,
  max_height: -0.350,
  top_heavy: -0.120,
  lines_delta: 0.400,
};

// Shapes
const SHAPES = {
  I: [
    [ [0,0],[1,0],[2,0],[3,0] ],
    [ [1,-1],[1,0],[1,1],[1,2] ],
  ],
  O: [
    [ [0,0],[1,0],[0,1],[1,1] ],
  ],
  T: [
    [ [0,0],[1,0],[2,0],[1,1] ],
    [ [1,-1],[1,0],[1,1],[0,0] ],
    [ [1,-1],[0,0],[1,0],[2,0] ],
    [ [1,-1],[1,0],[1,1],[2,0] ],
  ],
  S: [
    [ [1,0],[2,0],[0,1],[1,1] ],
    [ [1,-1],[1,0],[2,0],[2,1] ],
  ],
  Z: [
    [ [0,0],[1,0],[1,1],[2,1] ],
    [ [2,-1],[1,0],[2,0],[1,1] ],
  ],
  J: [
    [ [0,0],[0,1],[1,0],[2,0] ],
    [ [1,-1],[2,-1],[1,0],[1,1] ],
    [ [0,1],[1,1],[2,1],[2,0] ],
    [ [1,-1],[1,0],[0,1],[1,1] ],
  ],
  L: [
    [ [2,0],[0,0],[1,0],[2,1] ],
    [ [1,-1],[1,0],[1,1],[2,1] ],
    [ [0,0],[1,1],[2,1],[0,1] ],
    [ [0,-1],[1,-1],[1,0],[1,1] ],
  ],
};
const SHAPE_KEYS = Object.keys(SHAPES);
// Precompute bounds per shape (avoids recomputing in hot loops)
const SHAPE_BOUNDS = new Map();
for (const k of SHAPE_KEYS) for (const s of SHAPES[k]) {
  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
  for (const [dx, dy] of s) {
    if (dx < minx) minx = dx; if (dx > maxx) maxx = dx;
    if (dy < miny) miny = dy; if (dy > maxy) maxy = dy;
  }
  SHAPE_BOUNDS.set(s, [minx, maxx, miny, maxy]);
}

// Helpers
function emptyGrid() {
  return Array.from({ length: gridH }, () => new Uint8Array(gridW));
}
function inBounds(x, y) {
  return x >= 0 && x < gridW && y >= 0 && y < gridH;
}
function countNonEmptyRows(grid) {
  let c = 0;
  for (let y = 0; y < gridH; y++) {
    const row = grid[y];
    for (let x = 0; x < gridW; x++) if (row[x]) { c++; break; }
  }
  return c;
}
function lowestNonEmptyRow(grid) {
  for (let y = gridH - 1; y >= 0; y--) {
    const row = grid[y];
    for (let x = 0; x < gridW; x++) if (row[x]) return y;
  }
  return null;
}
function collides(grid, shape, sx, sy) {
  for (const [dx, dy] of shape) {
    const x = sx + dx, y = sy + dy;
    if (x < 0 || x >= gridW || y < 0 || y >= gridH) return true;
    if (grid[y][x] === 1) return true;
  }
  return false;
}
function shapeBounds(shape) {
  return SHAPE_BOUNDS.get(shape);
}
function validXRangeForShape(shape) {
  const [minx, maxx] = shapeBounds(shape);
  return [-minx, gridW - 1 - maxx];
}
function dropYForShape(grid, shape, sx) {
  const miny = shapeBounds(shape)[2];
  let y = Math.max(0, -miny);
  while (true) {
    if (collides(grid, shape, sx, y + 1)) break;
    y += 1;
    if (y > gridH) break;
  }
  if (collides(grid, shape, sx, y)) return null;
  return y;
}

// Placement scoring, done incrementally: a piece changes at most 4 columns and 4 rows, so we
// precompute per-column heights/holes and per-row fill counts once per piece and only rescan
// the touched columns for each candidate (instead of rescanning the whole grid every time).
function columnStats(grid, x) {
  let h = 0, holes = 0, seen = false;
  for (let y = 0; y < gridH; y++) {
    if (grid[y][x]) { if (!seen) { seen = true; h = gridH - y; } }
    else if (seen) holes++;
  }
  return [h, holes];
}
let baseHeights = new Int32Array(0), baseHoles = new Int32Array(0), workHeights = new Int32Array(0);
let rowFill = new Int32Array(0), rowAdd = new Int32Array(0);
function rankedPlacementsForPiece(grid, key) {
  if (baseHeights.length !== gridW) {
    baseHeights = new Int32Array(gridW); baseHoles = new Int32Array(gridW); workHeights = new Int32Array(gridW);
  }
  if (rowFill.length !== gridH) { rowFill = new Int32Array(gridH); rowAdd = new Int32Array(gridH); }
  let totalHoles = 0;
  for (let x = 0; x < gridW; x++) {
    const [h, holes] = columnStats(grid, x);
    baseHeights[x] = h; baseHoles[x] = holes; totalHoles += holes;
  }
  const topRows = Math.max(2, Math.floor(gridH * 0.25));
  let linesBefore = 0, topFilledBase = 0;
  for (let y = 0; y < gridH; y++) {
    let c = 0;
    const row = grid[y];
    for (let x = 0; x < gridW; x++) if (row[x]) c++;
    rowFill[y] = c;
    if (c === gridW) linesBefore++;
    if (y < topRows) topFilledBase += c;
  }

  const candidates = [];
  for (const shape of SHAPES[key]) {
    const [sxMin, sxMax] = validXRangeForShape(shape);
    for (let sx = sxMin; sx <= sxMax; sx++) {
      const sy = dropYForShape(grid, shape, sx);
      if (sy == null) continue;
      // Place in place, score the touched columns/rows, then undo (no grid copies)
      for (const [dx, dy] of shape) grid[sy + dy][sx + dx] = 1;
      workHeights.set(baseHeights);
      let holes = totalHoles, linesAfter = linesBefore, topFilled = topFilledBase;
      const cols = [];
      for (const [dx, dy] of shape) {
        const x = sx + dx, y = sy + dy;
        if (!cols.includes(x)) cols.push(x);
        if (rowAdd[y]++ === 0) { /* first touch of this row */ }
        if (y < topRows) topFilled++;
      }
      for (const x of cols) {
        const [h, hl] = columnStats(grid, x);
        workHeights[x] = h; holes += hl - baseHoles[x];
      }
      for (const [, dy] of shape) {
        const y = sy + dy;
        if (rowAdd[y] > 0) {
          if (rowFill[y] < gridW && rowFill[y] + rowAdd[y] === gridW) linesAfter++;
          rowAdd[y] = 0;
        }
      }
      let aggregateHeight = 0, maxHeight = 0, bumpiness = 0;
      for (let i = 0; i < gridW; i++) {
        const h = workHeights[i];
        aggregateHeight += h;
        if (h > maxHeight) maxHeight = h;
        if (i < gridW - 1) bumpiness += Math.abs(h - workHeights[i + 1]);
      }
      for (const [dx, dy] of shape) grid[sy + dy][sx + dx] = 0;
      let score =
        AI_WEIGHTS.aggregate_height * aggregateHeight +
        AI_WEIGHTS.holes * holes +
        AI_WEIGHTS.bumpiness * bumpiness +
        AI_WEIGHTS.complete_lines * linesAfter +
        AI_WEIGHTS.max_height * maxHeight +
        AI_WEIGHTS.top_heavy * topFilled +
        AI_WEIGHTS.lines_delta * Math.max(0, linesAfter - linesBefore);
      // Small random jitter to break ties and reduce left-bias
      score += (Math.random() - 0.5) * 0.001;
      candidates.push({ score, shape, sx, sy, cols });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

// Queue helpers
function generateBag() {
  const bag = SHAPE_KEYS.slice();
  for (let i = bag.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}
function refillQueue(q, minLen) {
  while (q.length < minLen) {
    for (const p of generateBag()) q.push(p);
  }
}

// Particles (positions in CSS px)
function spawnCellParticles(particles, gx, gy, count) {
  const cx = padX + gx * PITCH + CELL / 2;
  const cy = padY + gy * PITCH + CELL / 2;
  for (let i = 0; i < count; i++) {
    const vx = (Math.random() * 0.4 - 0.2);
    const vy = (Math.random() * 0.2 - 0.35);
    const life = (500 + Math.random() * 400) | 0;
    const size = (3 + Math.random() * 3) | 0;
    particles.push({ px: cx, py: cy, vx, vy, life, maxLife: life, size, color: ROW_PARTICLE_COLOR });
  }
}
function spawnAppleParticles(particles, pos) {
  if (!pos) return;
  const [gx, gy] = pos;
  const cx = padX + gx * PITCH + CELL / 2;
  const cy = padY + gy * PITCH + CELL / 2;
  for (let i = 0; i < APPLE_PARTICLES; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.08 + Math.random() * 0.20;
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed * -1.0;
    const life = (500 + Math.random() * 400) | 0;
    const size = (3 + Math.random() * 3) | 0;
    particles.push({ px: cx, py: cy, vx, vy, life, maxLife: life, size, color: APPLE_PARTICLE_COLOR });
  }
}
function updateParticles(particles, dtMs) {
  let i = 0;
  for (const p of particles) {
    p.life -= dtMs;
    if (p.life <= 0) continue;
    p.vy += PARTICLE_GRAVITY * dtMs;
    p.px += p.vx * dtMs;
    p.py += p.vy * dtMs;
    particles[i++] = p;
  }
  particles.length = i;
}

// Snake
const DIRS = [[1,0],[-1,0],[0,1],[0,-1]];
class Snake {
  constructor() {
    this.alive = false;
    this.body = []; // head at index 0
    this.len = SNAKE_MAX_LEN;
    this.apple = null;
    this.score = 0;
    this.lastAppleEatenPos = null;
  }
  neighborsFilled(grid, x, y) {
    const out = [];
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (inBounds(nx, ny) && grid[ny][nx] === 1) out.push([nx, ny]);
    }
    return out;
  }
  resetOnGrid(grid) {
    const filledCells = [];
    for (let y = 0; y < gridH; y++) for (let x = 0; x < gridW; x++) if (grid[y][x] === 1) filledCells.push([x,y]);
    if (filledCells.length < this.len) { this.alive = false; this.body = []; return false; }

    const findPathOfLength = (start, targetLen) => {
      const path = [start];
      const visited = new Set([start[1] * gridW + start[0]]);
      const dfs = (cur) => {
        if (path.length === targetLen) return true;
        const nbrs = this.neighborsFilled(grid, cur[0], cur[1]);
        for (let i = nbrs.length - 1; i > 0; i--) { const j = (Math.random() * (i+1))|0; [nbrs[i], nbrs[j]] = [nbrs[j], nbrs[i]]; }
        for (const nxt of nbrs) {
          const key = nxt[1] * gridW + nxt[0];
          if (visited.has(key)) continue;
          visited.add(key);
          path.push(nxt);
          if (dfs(nxt)) return true;
          path.pop();
          visited.delete(key);
        }
        return false;
      };
      return dfs(start) ? path.slice() : null;
    };

    const candidates = filledCells;
    for (let i = candidates.length - 1; i > 0; i--) { const j = (Math.random()*(i+1))|0; [candidates[i], candidates[j]] = [candidates[j], candidates[i]]; }
    const maxTries = Math.min(200, candidates.length);
    let found = null;
    for (let i = 0; i < maxTries; i++) {
      const path = findPathOfLength(candidates[i], this.len);
      if (path) { found = path; break; }
    }
    if (!found) { this.alive = false; this.body = []; return false; }

    this.body = found;
    this.alive = true;
    this.placeApple(grid);
    return true;
  }
  placeApple(grid) {
    const snakeSet = new Set(this.body.map(p => p[1] * gridW + p[0]));
    const candidates = [];
    for (let y = 0; y < gridH; y++) for (let x = 0; x < gridW; x++) if (grid[y][x]===1 && !snakeSet.has(y * gridW + x)) candidates.push([x,y]);
    if (!candidates.length) { this.apple = null; return false; }
    this.apple = candidates[(Math.random()*candidates.length)|0];
    return true;
  }
  // Index-based BFS over filled cells; returns the next cell to move to, or null
  nextStepTowards(grid, start, goal) {
    const W = gridW, N = gridW * gridH;
    const startK = start[1] * W + start[0];
    const goalK = goal[1] * W + goal[0];
    if (startK === goalK) return null;
    if (!bfsParent || bfsParent.length !== N) { bfsParent = new Int32Array(N); bfsQueue = new Int32Array(N); }
    const parent = bfsParent, queue = bfsQueue;
    parent.fill(-1);
    // Snake body blocks movement, except the tail (it moves away this step)
    const tail = this.body[this.body.length - 1];
    for (const p of this.body) parent[p[1] * W + p[0]] = -2;
    if (tail) parent[tail[1] * W + tail[0]] = -1;
    parent[startK] = startK;
    let head = 0, tailQ = 0;
    queue[tailQ++] = startK;
    while (head < tailQ) {
      const k = queue[head++];
      if (k === goalK) break;
      const x = k % W, y = (k / W) | 0;
      if (x + 1 < W && grid[y][x + 1] === 1 && parent[k + 1] === -1) { parent[k + 1] = k; queue[tailQ++] = k + 1; }
      if (x > 0 && grid[y][x - 1] === 1 && parent[k - 1] === -1) { parent[k - 1] = k; queue[tailQ++] = k - 1; }
      if (y + 1 < gridH && grid[y + 1][x] === 1 && parent[k + W] === -1) { parent[k + W] = k; queue[tailQ++] = k + W; }
      if (y > 0 && grid[y - 1][x] === 1 && parent[k - W] === -1) { parent[k - W] = k; queue[tailQ++] = k - W; }
    }
    if (parent[goalK] < 0) return null;
    let k = goalK;
    while (parent[k] !== startK) k = parent[k];
    return [k % W, (k / W) | 0];
  }
  randomSafeMove(grid) {
    const head = this.body[0];
    const tail = this.body[this.body.length-1];
    const candidates = [];
    for (const [dx, dy] of DIRS) {
      const nx = head[0]+dx, ny = head[1]+dy;
      if (!inBounds(nx, ny) || grid[ny][nx] !== 1) continue;
      let onBody = false;
      for (const p of this.body) if (p[0] === nx && p[1] === ny) { onBody = true; break; }
      if (onBody && !(tail[0]===nx && tail[1]===ny)) continue;
      candidates.push([nx, ny]);
    }
    if (!candidates.length) return false;
    this.body.unshift(candidates[(Math.random()*candidates.length)|0]);
    this.body.pop();
    return true;
  }
  step(grid) {
    if (!this.alive) return 'dead';
    if (!this.apple) { if (!this.placeApple(grid)) return 'dead'; }
    const next = this.nextStepTowards(grid, this.body[0], this.apple);
    if (!next) {
      if (!this.randomSafeMove(grid)) { this.alive = false; return 'dead'; }
    } else {
      this.body.unshift(next);
      this.body.pop();
    }
    if (this.body[0][0]===this.apple[0] && this.body[0][1]===this.apple[1]) {
      this.score += 1;
      this.lastAppleEatenPos = this.apple.slice();
      const removed = removeOneBuildingRow(grid);
      this.placeApple(grid);
      return removed ? 'apple' : 'apple_no_shrink';
    }
    return 'moved';
  }
}
let bfsParent = null, bfsQueue = null;

function removeOneBuildingRow(grid) {
  const y = lowestNonEmptyRow(grid);
  if (y == null) return false;
  const removedCells = [];
  for (let x = 0; x < gridW; x++) if (grid[y][x] === 1) removedCells.push(x);
  for (let yy = y; yy >= 1; yy--) grid[yy] = grid[yy-1];
  grid[0] = new Uint8Array(gridW);
  onRowRemoved(y, removedCells);
  return true;
}

// ---------------------------------------------------------------------------
// Rendering: cached layers + per-frame moving parts
// ---------------------------------------------------------------------------
const boardLayer = document.createElement('canvas');   // white bg + empty cells (redrawn on resize)
const blockLayer = document.createElement('canvas');   // placed blocks (transparent elsewhere)
const boardCtx = boardLayer.getContext('2d');
const blockCtx = blockLayer.getContext('2d');
let blocksDirty = true;          // full redraw of the block layer needed
const pendingBlockCells = [];    // cells to add incrementally ([x, y])

function addRoundRect(c, x, y, w, h, r) {
  if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h);
}
function cellPath(c, x, y, inset = 0) {
  addRoundRect(c, padX + x * PITCH + inset, padY + y * PITCH + inset, CELL - 2 * inset, CELL - 2 * inset, 6);
}
function redrawBoardLayer() {
  boardCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
  boardCtx.fillStyle = BG_COLOR;
  boardCtx.fillRect(0, 0, boardLayer.width, boardLayer.height);
  boardCtx.fillStyle = COL_EMPTY;
  boardCtx.beginPath();
  for (let y = 0; y < gridH; y++) for (let x = 0; x < gridW; x++) cellPath(boardCtx, x, y);
  boardCtx.fill();
}
function updateBlockLayer() {
  blockCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
  blockCtx.fillStyle = COL_BLOCK;
  if (blocksDirty) {
    blockCtx.clearRect(0, 0, blockLayer.width, blockLayer.height);
    blockCtx.beginPath();
    for (let y = 0; y < gridH; y++) {
      const row = grid[y];
      for (let x = 0; x < gridW; x++) if (row[x]) cellPath(blockCtx, x, y);
    }
    blockCtx.fill();
    blocksDirty = false;
    pendingBlockCells.length = 0;
  } else if (pendingBlockCells.length) {
    blockCtx.beginPath();
    for (const [x, y] of pendingBlockCells) cellPath(blockCtx, x, y);
    blockCtx.fill();
    pendingBlockCells.length = 0;
  }
}

function onRowRemoved(y, cellsX) {
  blocksDirty = true;
  for (const x of cellsX) spawnCellParticles(particles, x, y, ROW_PARTICLES_PER_BLOCK);
}

function drawFallingPieces() {
  if (!falling_pieces.length) return;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = FALLING_PIECE_COLOR;
  for (const fp of falling_pieces) {
    const { shape, sx, sy } = fp;
    const syTarget = fp.targetSy != null ? fp.targetSy : sy;
    const totalDrop = Math.max(1, fp.totalDrop != null ? fp.totalDrop : (syTarget - sy));
    const proximity = 1 - Math.min(1, Math.max(0, syTarget - sy) / totalDrop); // 0 far -> 1 near
    ctx.globalAlpha = FALLING_ALPHA_FAR + (FALLING_ALPHA_NEAR - FALLING_ALPHA_FAR) * proximity;
    ctx.beginPath();
    for (const [dx, dy] of shape) {
      const x = sx + dx, y = sy + dy;
      if (inBounds(x, y)) cellPath(ctx, x, y);
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawSnakeAndApple() {
  if (!snake.alive) return;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.globalAlpha = ALPHA_APPLE;
  if (snake.apple) {
    ctx.fillStyle = APPLE_COLOR;
    ctx.beginPath();
    cellPath(ctx, snake.apple[0], snake.apple[1]);
    ctx.fill();
  }
  // Snake with tapered segments
  ctx.globalAlpha = ALPHA_SNAKE;
  const n = snake.body.length;
  for (let i = 0; i < n; i++) {
    const [x, y] = snake.body[i];
    const scale = n === 1 ? 1.0 : (1.0 - (i / (n - 1)) * 0.3);
    const size = CELL * scale;
    const inset = (CELL - size) / 2;
    ctx.fillStyle = i === 0 ? SNAKE_COLOR : SNAKE_TAIL;
    ctx.beginPath();
    addRoundRect(ctx, padX + x * PITCH + inset, padY + y * PITCH + inset, size, size, 8);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawParticles() {
  if (!particles.length) return;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.globalAlpha = ALPHA_PARTICLE;
  for (const p of particles) {
    const lifeRatio = Math.max(0, Math.min(1, p.life / p.maxLife));
    const size = Math.max(1, p.size * lifeRatio);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    addRoundRect(ctx, p.px - size / 2, p.py - size / 2, size, size, 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function render(dt) {
  updateBlockLayer();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(boardLayer, 0, 0);
  ctx.drawImage(blockLayer, 0, 0);
  drawFallingPieces();
  drawSnakeAndApple();
  updateParticles(particles, dt);
  drawParticles();
}

// ---------------------------------------------------------------------------
// Simulation state
// ---------------------------------------------------------------------------
let grid = emptyGrid();
const snake = new Snake();
const pieceQueue = [];
refillQueue(pieceQueue, NEXT_PREVIEW + 5);
let falling_pieces = [];
let particles = [];

let fallTimer = 0;
let snakeTimer = 0;
let balanceTimer = 0;
let pieceGravityMs = PIECE_GRAVITY_MS_DEFAULT;
let piecesLockedCount = 0;
let applesEatenCount = 0;
let snakeStepMsCur = SNAKE_STEP_MS_SLOW;

// Spawn staggering
let spawnTimer = 0;
let nextSpawnDelayMs = 0;
let baseSpawnDelayMs = 220;

let sandReflowActive = false;
let sandStableFrames = 0;
let snakeFrozenDuringReflow = false;

function mapNormToGrid(norm, w, h) {
  const x = Math.min(w - 1, Math.max(0, Math.round((norm[0] || 0) * (w - 1))));
  const y = Math.min(h - 1, Math.max(0, Math.round((norm[1] || 0) * (h - 1))));
  return [x, y];
}

function startSandReflow(newCols, newRows) {
  const oldW = gridW, oldH = gridH;
  const denomX = Math.max(1, oldW - 1);
  const denomY = Math.max(1, oldH - 1);
  const snakeNorm = (snake.body && snake.body.length) ? snake.body.map(([x, y]) => [x / denomX, y / denomY]) : null;
  const appleNorm = snake.apple ? [snake.apple[0] / denomX, snake.apple[1] / denomY] : null;

  const filled = [];
  for (let y = 0; y < oldH; y++) for (let x = 0; x < oldW; x++) if (grid[y][x] === 1) filled.push([x, y]);
  gridW = newCols;
  gridH = newRows;
  grid = emptyGrid();
  for (const [ox, oy] of filled) {
    const nx = Math.min(gridW - 1, Math.max(0, Math.round((ox / denomX) * (gridW - 1))));
    const ny = Math.min(gridH - 1, Math.max(0, Math.round((oy / denomY) * (gridH - 1))));
    grid[ny][nx] = 1;
  }
  falling_pieces = [];

  if (snakeNorm) {
    snake.body = snakeNorm.map(n => mapNormToGrid(n, gridW, gridH));
    snake.alive = true;
  } else {
    snake.alive = false;
    snake.body = [];
  }
  snake.apple = appleNorm ? mapNormToGrid(appleNorm, gridW, gridH) : null;

  snakeFrozenDuringReflow = true;
  sandReflowActive = true;
  sandStableFrames = 0;
}

function snapSnakeAndAppleToSand() {
  if (!snake || !snake.body || snake.body.length === 0) return;
  const head = snake.body[0].slice();
  let yDrop = head[1];
  while (yDrop + 1 < gridH && grid[yDrop + 1][head[0]] === 0) yDrop++;
  const delta = yDrop - head[1];
  if (delta !== 0) {
    snake.body = snake.body.map(([x, y]) => [x, Math.min(gridH - 1, Math.max(0, y + delta))]);
  }
  snake.body = snake.body.map(([x, y]) => {
    let ny = y;
    while (ny + 1 < gridH && grid[ny][x] === 0) ny++;
    return [x, ny];
  });
  if (snake.apple) {
    let [ax, ay] = snake.apple;
    while (ay + 1 < gridH && grid[ay + 1][ax] === 0) ay++;
    if (grid[ay][ax] === 0) {
      for (let yy = gridH - 1; yy >= 0; yy--) {
        if (grid[yy][ax] === 1) { ay = yy; break; }
      }
    }
    snake.apple = [ax, ay];
  }
}

function settleSandStep() {
  let moved = false;
  for (let y = gridH - 2; y >= 0; y--) {
    const leftToRight = ((y * 9301 + 49297) % 233280) % 2 === 0;
    const xStart = leftToRight ? 0 : gridW - 1, xEnd = leftToRight ? gridW : -1, xStep = leftToRight ? 1 : -1;
    for (let x = xStart; x !== xEnd; x += xStep) {
      if (grid[y][x] !== 1) continue;
      if (grid[y + 1][x] === 0) {
        grid[y + 1][x] = 1; grid[y][x] = 0; moved = true; continue;
      }
      const hash = leftToRight ? ((x * 1103515245 + 12345) >>> 0) : ((x * 1664525 + 1013904223) >>> 0);
      const dirFirst = hash % 2 === 0 ? -1 : 1;
      for (const dx of [dirFirst, -dirFirst]) {
        const nx = x + dx;
        if (nx < 0 || nx >= gridW) continue;
        if (grid[y][nx] === 0 && grid[y + 1][nx] === 0) {
          grid[y + 1][nx] = 1; grid[y][x] = 0; moved = true; break;
        }
      }
    }
  }
  if (moved) blocksDirty = true;
  return moved;
}

function computeWorldParams() {
  const BASE_FALL_MS = 90;
  const BASE_CONCURRENCY = 3;
  const fallMs = Math.round(BASE_FALL_MS - HEIGHT_TO_FALL_MS_RATE * (gridH - BASE_H_BASELINE));
  const basePieceGravity = Math.max(GRAVITY_MIN_MS, Math.min(200, fallMs));
  const conc = Math.round(BASE_CONCURRENCY + WIDTH_TO_CONCURRENCY_RATE * (gridW - BASE_W_BASELINE));
  const concurrent = Math.max(1, Math.min(10, conc));
  const BASE_AREA = 30 * 22;
  const areaRatio = Math.max(0.5, Math.min(3.0, (gridW * gridH) / BASE_AREA));
  const tArea = (areaRatio - 0.5) / (3.0 - 0.5);
  const baseSpawnDelay = Math.round(320 + (100 - 320) * tArea);
  return { basePieceGravity, concurrent, baseSpawnDelayMs: baseSpawnDelay };
}

function randomSpawnDelay(base) {
  return Math.max(40, Math.round(base * (0.7 + Math.random() * 0.8)));
}

// ---------------------------------------------------------------------------
// Resize handling
// ---------------------------------------------------------------------------
let layoutW = 0, layoutH = 0;
function resizeCanvas() {
  const cssW = window.innerWidth;
  const viewH = window.innerHeight;
  const widthChanged = cssW !== layoutW;
  // On touch devices the address bar shows/hides while scrolling, changing the height slightly:
  // keep the larger height instead of relaying out (the canvas simply extends below the fold).
  if (COARSE && !widthChanged && viewH <= layoutH && layoutH - viewH < 220) return;
  const cssH = (COARSE && !widthChanged) ? Math.max(viewH, layoutH) : viewH;
  layoutW = cssW; layoutH = cssH;

  for (const c of [canvas, boardLayer, blockLayer]) {
    c.width = Math.floor(cssW * DPR);
    c.height = Math.floor(cssH * DPR);
  }
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';

  const areaRatio = (cssW * cssH) / (BASE_VIEWPORT_W * BASE_VIEWPORT_H);
  const lengthRatio = Math.max(0.4, Math.sqrt(Math.max(0.01, areaRatio)));
  const minCell = Math.max(8, Math.min(MAX_CELL_PX,
    Math.round(BASE_MIN_CELL_PX * (1 + CELL_SIZE_SCALE_RATE * (lengthRatio - 1)))));

  const colsMax = Math.max(10, Math.floor((cssW + MARGIN) / (minCell + MARGIN)));
  const rowsMax = Math.max(8, Math.floor((cssH + MARGIN) / (minCell + MARGIN)));

  let best = null;
  for (let cols = Math.max(10, colsMax - 4); cols <= colsMax; cols++) {
    for (let rows = Math.max(8, rowsMax - 4); rows <= rowsMax; rows++) {
      const cellW = (cssW + MARGIN) / cols - MARGIN;
      const cellH = (cssH + MARGIN) / rows - MARGIN;
      const cell = Math.min(cellW, cellH);
      if (cell < minCell) continue;
      const gridPxW = cols * (cell + MARGIN) - MARGIN;
      const gridPxH = rows * (cell + MARGIN) - MARGIN;
      const waste = (cssW - gridPxW) + (cssH - gridPxH);
      if (!best || waste < best.waste) best = { cols, rows, cell, gridPxW, gridPxH, waste };
    }
  }
  if (!best) {
    const cols = colsMax, rows = rowsMax;
    const cellW = (cssW + MARGIN) / cols - MARGIN;
    const cellH = (cssH + MARGIN) / rows - MARGIN;
    const cell = Math.max(6, Math.min(cellW, cellH));
    best = { cols, rows, cell, gridPxW: cols * (cell + MARGIN) - MARGIN, gridPxH: rows * (cell + MARGIN) - MARGIN };
  }

  const dimsChanged = (gridW !== best.cols || gridH !== best.rows);
  CELL = best.cell;
  PITCH = CELL + MARGIN;
  padX = (cssW - best.gridPxW) / 2;
  padY = (cssH - best.gridPxH) / 2;

  if (dimsChanged) startSandReflow(best.cols, best.rows);
  particles.length = 0;
  blocksDirty = true;
  redrawBoardLayer();

  const { basePieceGravity, concurrent, baseSpawnDelayMs: spawnBase } = computeWorldParams();
  pieceGravityMs = Math.max(GRAVITY_MIN_MS, basePieceGravity);
  maxConcurrentPieces = concurrent;
  baseSpawnDelayMs = spawnBase;
  if (nextSpawnDelayMs === 0) nextSpawnDelayMs = randomSpawnDelay(baseSpawnDelayMs);
}
let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { resizeCanvas(); if (REDUCED_MOTION) render(0); }, 120);
});
resizeCanvas();

// ---------------------------------------------------------------------------
// Spawn logic
// ---------------------------------------------------------------------------
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function trySpawnPieces() {
  if (falling_pieces.length >= maxConcurrentPieces) return;
  if (spawnTimer < nextSpawnDelayMs) return;
  if (pieceQueue.length < NEXT_PREVIEW + 1) refillQueue(pieceQueue, NEXT_PREVIEW + 5);

  // Avoid column overlap with existing falling pieces
  const reservedCols = new Set();
  for (const fp of falling_pieces) for (const c of fp.cols) reservedCols.add(c);

  if (!pieceQueue.length) return;
  const pieceKey = pieceQueue[0];
  const ranked = rankedPlacementsForPiece(grid, pieceKey);
  if (!ranked.length) {
    pieceQueue.push(pieceQueue.shift());
    nextSpawnDelayMs = randomSpawnDelay(Math.max(80, baseSpawnDelayMs * 0.6));
    spawnTimer = 0;
    return;
  }

  // Randomize among top candidates
  const k = Math.min(8, ranked.length);
  const ordered = shuffle(ranked.slice(0, k)).concat(shuffle(ranked.slice(k)));

  for (const cand of ordered) {
    const { shape, sx, sy, cols } = cand;
    let overlap = false;
    for (const c of cols) if (reservedCols.has(c)) { overlap = true; break; }
    if (overlap) continue;
    let sySpawn = Math.max(0, -shapeBounds(shape)[2]);
    while (sySpawn < sy && collides(grid, shape, sx, sySpawn)) sySpawn++;
    const totalDrop = Math.max(1, sy - sySpawn);
    falling_pieces.push({ key: pieceKey, shape, sx, sy: sySpawn, cols, targetSy: sy, totalDrop });
    pieceQueue.shift();
    nextSpawnDelayMs = randomSpawnDelay(baseSpawnDelayMs);
    spawnTimer = 0;
    return;
  }

  pieceQueue.push(pieceQueue.shift());
  nextSpawnDelayMs = randomSpawnDelay(Math.max(80, baseSpawnDelayMs * 0.6));
  spawnTimer = 0;
}

// ---------------------------------------------------------------------------
// Game loop
// ---------------------------------------------------------------------------
function tick(dt) {
  fallTimer += dt;
  snakeTimer += dt;
  balanceTimer += dt;
  spawnTimer += dt;

  if (sandReflowActive) {
    let movedAny = false;
    for (let i = 0; i < 6; i++) {
      if (settleSandStep()) movedAny = true; else break;
    }
    if (!movedAny) {
      sandStableFrames += 1;
      if (sandStableFrames >= 8) {
        sandReflowActive = false;
        snakeFrozenDuringReflow = false;
        snapSnakeAndAppleToSand();
      }
    } else {
      sandStableFrames = 0;
    }
    return;
  }

  // Falling pieces motion
  if (falling_pieces.length && fallTimer >= pieceGravityMs) {
    const steps = Math.min(4, Math.floor(fallTimer / pieceGravityMs));
    fallTimer = fallTimer % pieceGravityMs;
    for (let s = 0; s < steps; s++) {
      let w = 0;
      for (const fp of falling_pieces) {
        const { sx, sy, shape } = fp;
        if (collides(grid, shape, sx, sy + 1)) {
          for (const [dx, dy] of shape) {
            const x = sx + dx, y = sy + dy;
            if (inBounds(x, y)) { grid[y][x] = 1; pendingBlockCells.push([x, y]); }
          }
          piecesLockedCount++;
        } else {
          fp.sy = sy + 1;
          falling_pieces[w++] = fp;
        }
      }
      falling_pieces.length = w;
    }
  } else if (!falling_pieces.length) {
    fallTimer = 0;
  }

  trySpawnPieces();

  // Snake spawn or step
  const rows = countNonEmptyRows(grid);
  if (!snake.alive && rows >= SNAKE_MIN_BUILD_ROWS) snake.resetOnGrid(grid);

  const t = Math.max(0, Math.min(1, rows / gridH));
  const tEff = Math.max(0, Math.min(1, t * SNAKE_SPEED_RATE));
  snakeStepMsCur = (SNAKE_STEP_MS_SLOW + (SNAKE_STEP_MS_FAST - SNAKE_STEP_MS_SLOW) * tEff) | 0;

  if (!snakeFrozenDuringReflow && snakeTimer >= snakeStepMsCur && snake.alive) {
    snakeTimer = 0;
    const res = snake.step(grid);
    if (res === 'dead') {
      snake.resetOnGrid(grid);
    } else if (res === 'apple') {
      applesEatenCount++;
      for (const fp of falling_pieces) {
        fp.sy = Math.min(gridH - 1, fp.sy + 1);
        if (fp.targetSy != null) fp.targetSy = Math.min(gridH - 1, fp.targetSy + 1);
      }
      spawnAppleParticles(particles, snake.lastAppleEatenPos);
    } else if (res === 'apple_no_shrink') {
      applesEatenCount++;
      spawnAppleParticles(particles, snake.lastAppleEatenPos);
    }
  }

  if (AUTO_BALANCE && balanceTimer >= BALANCE_INTERVAL_MS) {
    balanceTimer = 0;
    if (applesEatenCount > piecesLockedCount && pieceGravityMs > GRAVITY_MIN_MS) {
      pieceGravityMs = Math.max(GRAVITY_MIN_MS, (pieceGravityMs * 0.85) | 0);
    }
    piecesLockedCount = 0;
    applesEatenCount = 0;
  }
}

if (REDUCED_MOTION) {
  // No animation: simulate ~40 s of play instantly and show a single still frame
  for (let i = 0; i < 2500; i++) tick(16);
  falling_pieces = [];
  particles = [];
  blocksDirty = true;
  render(0);
} else {
  let lastTs = performance.now();
  const frame = (now) => {
    const dt = Math.min(100, now - lastTs); // rAF pauses in hidden tabs; cap the catch-up
    lastTs = now;
    tick(dt);
    render(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
