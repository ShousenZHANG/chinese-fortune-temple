// Walking in the courtyard: figures are circles on the ground plane, pushed out of walls, plinths, posts and trunks.
// A plaque sends the pilgrim along a path found on a half-metre grid (A*, eight neighbours, no corner cutting) and then
// straightened wherever the line between two points is clear.
import { INNER, OBSTACLES, WALK_RADIUS, type Spot } from './layout.ts';

const CELL = 0.5;
const MARGIN = 0.15; // the grid keeps a little further off than the push-out, so paths never graze a corner
const COLS = Math.ceil((INNER.x1 - INNER.x0) / CELL);
const ROWS = Math.ceil((INNER.z1 - INNER.z0) / CELL);

/** Moves a circle of radius r out of every obstacle it overlaps; twice, since leaving one can enter another. */
export function pushOut(p: Spot, r = WALK_RADIUS): Spot {
  let { x, z } = p;
  for (let pass = 0; pass < 2; pass++) {
    for (const b of OBSTACLES.rects) {
      const cx = Math.min(Math.max(x, b.x0), b.x1);
      const cz = Math.min(Math.max(z, b.z0), b.z1);
      const dx = x - cx;
      const dz = z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        x = cx + (dx / d) * r;
        z = cz + (dz / d) * r;
      } else {
        // the centre is inside the rectangle: leave by the nearest side
        const exits = [x - b.x0, b.x1 - x, z - b.z0, b.z1 - z];
        const side = exits.indexOf(Math.min(...exits));
        if (side === 0) x = b.x0 - r;
        else if (side === 1) x = b.x1 + r;
        else if (side === 2) z = b.z0 - r;
        else z = b.z1 + r;
      }
    }
    for (const c of OBSTACLES.circles) {
      const dx = x - c.x;
      const dz = z - c.z;
      const d = Math.hypot(dx, dz);
      const min = c.r + r;
      if (d >= min) continue;
      const k = d > 1e-6 ? min / d : 0;
      x = d > 1e-6 ? c.x + dx * k : c.x + min;
      z = d > 1e-6 ? c.z + dz * k : c.z;
    }
  }
  return { x, z };
}

const blocked: Uint8Array = (() => {
  const grid = new Uint8Array(COLS * ROWS);
  const r = WALK_RADIUS + MARGIN;
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const x = INNER.x0 + (col + 0.5) * CELL;
      const z = INNER.z0 + (row + 0.5) * CELL;
      const hit = OBSTACLES.rects.some((b) => Math.hypot(x - Math.min(Math.max(x, b.x0), b.x1), z - Math.min(Math.max(z, b.z0), b.z1)) < r)
        || OBSTACLES.circles.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + r);
      grid[row * COLS + col] = hit ? 1 : 0;
    }
  }
  return grid;
})();

const cellOf = (p: Spot): [number, number] => [
  Math.min(COLS - 1, Math.max(0, Math.floor((p.x - INNER.x0) / CELL))),
  Math.min(ROWS - 1, Math.max(0, Math.floor((p.z - INNER.z0) / CELL))),
];
const centreOf = (col: number, row: number): Spot => ({ x: INNER.x0 + (col + 0.5) * CELL, z: INNER.z0 + (row + 0.5) * CELL });
const free = (col: number, row: number): boolean => col >= 0 && row >= 0 && col < COLS && row < ROWS && !blocked[row * COLS + col];

/** Whether a figure can walk straight from a to b. */
export function clearLine(a: Spot, b: Spot): boolean {
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (CELL / 2));
  for (let i = 0; i <= steps; i++) {
    const t = steps ? i / steps : 0;
    if (!free(...cellOf({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }))) return false;
  }
  return true;
}

/** The nearest free cell, searched outward in rings. */
function nearestFree(col: number, row: number): [number, number] {
  for (let ring = 0; ring < Math.max(COLS, ROWS); ring++) {
    for (let dr = -ring; dr <= ring; dr++) {
      for (let dc = -ring; dc <= ring; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) === ring && free(col + dc, row + dr)) return [col + dc, row + dr];
      }
    }
  }
  return [col, row];
}

/** A binary heap of cells, each with the f-score it had when pushed (a cell improved later is pushed again, and the
 *  stale entry is skipped when it comes off). */
class Heap {
  private readonly keys: number[] = [];
  private readonly cells: number[] = [];
  get size(): number {
    return this.cells.length;
  }
  private swap(i: number, j: number): void {
    [this.keys[i], this.keys[j]] = [this.keys[j], this.keys[i]];
    [this.cells[i], this.cells[j]] = [this.cells[j], this.cells[i]];
  }
  push(cell: number, key: number): void {
    this.keys.push(key);
    this.cells.push(cell);
    for (let i = this.cells.length - 1; i > 0;) {
      const parent = (i - 1) >> 1;
      if (this.keys[parent] <= this.keys[i]) break;
      this.swap(parent, i);
      i = parent;
    }
  }
  pop(): number {
    const top = this.cells[0];
    const lastKey = this.keys.pop() as number;
    const lastCell = this.cells.pop() as number;
    if (this.cells.length) {
      this.keys[0] = lastKey;
      this.cells[0] = lastCell;
      for (let i = 0; ;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.cells.length && this.keys[l] < this.keys[m]) m = l;
        if (r < this.cells.length && this.keys[r] < this.keys[m]) m = r;
        if (m === i) break;
        this.swap(m, i);
        i = m;
      }
    }
    return top;
  }
}

/** Waypoints from `from` to `to`, ending exactly at `to`; empty when `to` cannot be reached. */
export function findPath(from: Spot, to: Spot): Spot[] {
  if (clearLine(from, to)) return [to];
  const [sc, sr] = nearestFree(...cellOf(from));
  const [gc, gr] = nearestFree(...cellOf(to));
  const start = sr * COLS + sc;
  const goal = gr * COLS + gc;
  const g = new Float32Array(COLS * ROWS).fill(Infinity);
  const came = new Int32Array(COLS * ROWS).fill(-1);
  const closed = new Uint8Array(COLS * ROWS);
  const h = (i: number) => {
    const dx = Math.abs((i % COLS) - gc);
    const dz = Math.abs(Math.floor(i / COLS) - gr);
    return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
  };
  g[start] = 0;
  const open = new Heap();
  open.push(start, h(start));
  while (open.size) {
    const current = open.pop();
    if (current === goal) break;
    if (closed[current]) continue;
    closed[current] = 1;
    const col = current % COLS;
    const row = Math.floor(current / COLS);
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        if (!free(col + dc, row + dr)) continue;
        if (dr && dc && (!free(col + dc, row) || !free(col, row + dr))) continue; // no cutting corners
        const next = (row + dr) * COLS + col + dc;
        const cost = g[current] + (dr && dc ? Math.SQRT2 : 1);
        if (cost >= g[next]) continue;
        g[next] = cost;
        came[next] = current;
        open.push(next, cost + h(next));
      }
    }
  }
  if (came[goal] < 0 && goal !== start) return [];
  const cells: Spot[] = [];
  for (let i = goal; i !== start && i >= 0; i = came[i]) cells.push(centreOf(i % COLS, Math.floor(i / COLS)));
  cells.reverse();
  if (!cells.length) return [to];
  // End exactly on the spot asked for, unless it lies in an obstacle: then on the nearest free cell's centre.
  if (free(...cellOf(to))) cells[cells.length - 1] = to;
  // Straighten: from each point, go to the farthest later point in a clear line.
  const out: Spot[] = [];
  let at = from;
  for (let i = 0; i < cells.length;) {
    let j = cells.length - 1;
    while (j > i && !clearLine(at, cells[j])) j--;
    out.push(cells[j]);
    at = cells[j];
    i = j + 1;
  }
  return out;
}
