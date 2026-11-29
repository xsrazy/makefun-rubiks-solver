// Rubik's Cube solver: Herbert Kociemba's two-phase algorithm, written from scratch
// in this session. One program answers a whole set of 10 scrambled cubes in a single
// run, inside one deterministic node budget, and writes a move string per cube.
//
//   node /bot/main.ts            (reads /input/<id>/cube.txt, writes /output/<id>/solution.txt)
//   MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR override the two directories for local runs.
//
// The solver beats the house baseline (cubejs first-solution two-phase, ~21-22 moves)
// by searching on after its first solution: it keeps every shorter total it finds
// until a fixed node budget is spent, so the answer is the shortest two-phase
// solution the budget reaches, not the first one the search happens to hit.
//
// Determinism: the search counts nodes, never the wall clock; the move order is
// fixed; nothing is read outside /bot, /input, /output and /tmp. Two runs on the
// same set write byte-identical outputs. Node 22, standard library only.

import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- the cube

const FACES = 'URFDLB';

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB and edges UR, UF, UL, UB,
// DR, DF, DL, DB, FR, FL, BL, BR, numbered in that order.
const [URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB] = [0, 1, 2, 3, 4, 5, 6, 7];
const [UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

// The six face turns as cubie permutations and orientation changes. A move
// number is face * 3 + power (power 0 a quarter turn, 1 a half turn, 2 a
// counter-clockwise quarter turn), applied clockwise as seen looking at the face.
// cp[to] is the corner that was at that position before the turn; co[to] the
// twist it picks up there; ep/eo the same for the edges.
const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

/** A cube in cubie form: cp/co (8 corners), ep/eo (12 edges). */
class Cube {
  cp: number[];
  co: number[];
  ep: number[];
  eo: number[];
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  set(other: Cube): Cube {
    this.cp = other.cp.slice();
    this.co = other.co.slice();
    this.ep = other.ep.slice();
    this.eo = other.eo.slice();
    return this;
  }
  /** This cube times `m` (a BASIC turn), restricted to the corners. */
  cornerMultiply(m: (typeof BASIC)[number]): Cube {
    const cp = new Array<number>(8);
    const co = new Array<number>(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    this.cp = cp;
    this.co = co;
    return this;
  }
  /** This cube times `m`, restricted to the edges. */
  edgeMultiply(m: (typeof BASIC)[number]): Cube {
    const ep = new Array<number>(12);
    const eo = new Array<number>(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) % 2;
    }
    this.ep = ep;
    this.eo = eo;
    return this;
  }
  /** Applies move number `m` (face * 3 + power). */
  turn(m: number): Cube {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.cornerMultiply(face).edgeMultiply(face);
    return this;
  }
  apply(moves: number[]): Cube {
    for (const m of moves) this.turn(m);
    return this;
  }
  isSolved(): boolean {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
}

// The facelet string is Kociemba's: 54 letters, faces U, R, F, D, L, B, nine
// facelets each, read row by row as the face is seen from outside with U up for
// R, F, L and B, F at the bottom of U's picture and F at the top of D's.
const f = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** The cube a facelet string names, or null when it names no reachable cube. */
function cubeFromFacelets(s: string): Cube | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = new Cube();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

/** The name of move number m: U, U2, U', R, ... */
const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------- coordinates
//
// Phase 1 works on three coordinates: the corner twist (2187), the edge flip
// (2048) and the slice (495: which four edge slots hold the middle-slice edges
// FR, FL, BL, BR). Phase 2, inside the subgroup <U, D, R2, F2, L2, B2>, works on
// the corner permutation URF..DLF (20160), the edge permutation UR..DF (20160),
// the slice permutation (24) and the corner parity (2).

const Cnk = (n: number, k: number): number => {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  if (k > n - k) k = n - k;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
};
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040];

/** Lehmer rank of a permutation of 0..n-1 (0 = identity order). */
function permRank(values: number[]): number {
  let rank = 0;
  const seen = new Array<boolean>(values.length).fill(false);
  for (let i = 0; i < values.length; i++) {
    let smaller = 0;
    for (let v = 0; v < values[i]; v++) if (!seen[v]) smaller++;
    rank += smaller * FACT[values.length - 1 - i];
    seen[values[i]] = true;
  }
  return rank;
}
/** Inverse of permRank: the permutation of 0..n-1 with the given rank. */
function permUnrank(rank: number, n: number): number[] {
  const pool = Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const k = (rank / f) | 0;
    rank -= k * f;
    out.push(pool.splice(k, 1)[0]);
  }
  return out;
}

/** Combination rank of sorted positions p[0] < ... < p[k-1] (0..494 for k=4). */
function combRank(pos: number[]): number {
  let rank = 0;
  for (let k = 0; k < pos.length; k++) rank += Cnk(pos[k], k + 1);
  return rank;
}
/** Inverse of combRank: the sorted positions of the given rank, k of them. */
function combUnrank(rank: number, k: number): number[] {
  const pos: number[] = new Array<number>(k);
  for (let j = k - 1; j >= 0; j--) {
    let p = j;
    while (Cnk(p + 1, j + 1) <= rank) p++;
    pos[j] = p;
    rank -= Cnk(p, j + 1);
  }
  return pos;
}

const twistIndex = (co: number[]): number => {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
};
function twistCube(cube: Cube, index: number): void {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    cube.co[i] = index % 3;
    index = (index / 3) | 0;
    parity += cube.co[i];
  }
  cube.co[7] = (3 - (parity % 3)) % 3;
}

const flipIndex = (eo: number[]): number => {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
};
function flipCube(cube: Cube, index: number): void {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    cube.eo[i] = index % 2;
    index = (index / 2) | 0;
    parity += cube.eo[i];
  }
  cube.eo[11] = (2 - (parity % 2)) % 2;
}

/**
 * Slice coordinate: the combination of the four slots holding edges 8..11,
 * ranked so the solved cube (slice edges in slots 8, 9, 10, 11) is 0.
 */
const sliceIndex = (ep: number[]): number => {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return 494 - combRank(pos);
};
function sliceCube(cube: Cube, index: number): void {
  const pos = combUnrank(494 - index, 4);
  const inSlice = new Set(pos);
  let other = 0;
  let slice = 8;
  for (let i = 0; i < 12; i++) cube.ep[i] = inSlice.has(i) ? slice++ : other++;
}

/** Corner permutation URF..DLF: which six slots hold corners 0..5, and in what order. */
const cornerPermIndex = (cp: number[]): number => {
  const pos: number[] = [];
  const vals: number[] = [];
  for (let i = 0; i < 8; i++) if (cp[i] < 6) { pos.push(i); vals.push(cp[i]); }
  return combRank(pos) * 720 + permRank(vals);
};
function cornerPermCube(cube: Cube, index: number): void {
  const order = permUnrank(index % 720, 6);
  const pos = combUnrank((index / 720) | 0, 6);
  const inSet = new Set(pos);
  let other = 6;
  let k = 0;
  for (let i = 0; i < 8; i++) cube.cp[i] = inSet.has(i) ? order[k++] : other++;
  cube.co.fill(0);
}

/** Edge permutation UR..DF (only meaningful inside the phase-2 subgroup). */
const edgePermIndex = (ep: number[]): number => {
  const pos: number[] = [];
  const vals: number[] = [];
  for (let i = 0; i < 8; i++) if (ep[i] < 6) { pos.push(i); vals.push(ep[i]); }
  return combRank(pos) * 720 + permRank(vals);
};
function edgePermCube(cube: Cube, index: number): void {
  const order = permUnrank(index % 720, 6);
  const pos = combUnrank((index / 720) | 0, 6);
  const inSet = new Set(pos);
  let other = 6;
  let k = 0;
  for (let i = 0; i < 8; i++) cube.ep[i] = inSet.has(i) ? order[k++] : other++;
  for (let i = 8; i < 12; i++) cube.ep[i] = i;
  cube.eo.fill(0);
}

/** Slice permutation: the order of edges 8..11 in slots 8..11. */
const slicePermIndex = (ep: number[]): number => permRank([ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8]);
function slicePermCube(cube: Cube, index: number): void {
  const order = permUnrank(index, 4);
  for (let i = 0; i < 8; i++) cube.ep[i] = i;
  for (let i = 0; i < 4; i++) cube.ep[8 + i] = 8 + order[i];
  cube.eo.fill(0);
}

/** Parity of the corner permutation (0 even, 1 odd). */
const cornerParity = (cp: number[]): number => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cp[j] > cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- move tables

const ALL_MOVES = Array.from({ length: 18 }, (_, m) => m);
/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];

/**
 * A move table for one coordinate: table[i * 18 + m] is the coordinate after
 * move m from coordinate i (-1 where the move leaves the coordinate undefined,
 * which only happens for phase-2-only coordinates under other moves).
 */
function buildMoveTable(
  size: number,
  build: (cube: Cube, index: number) => void,
  read: (cube: Cube) => number,
  moves: number[],
): Int32Array {
  const table = new Int32Array(size * 18).fill(-1);
  const rep = new Cube();
  const work = new Cube();
  for (let i = 0; i < size; i++) {
    rep.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    rep.co = [0, 0, 0, 0, 0, 0, 0, 0];
    rep.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    rep.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    build(rep, i);
    for (const m of moves) {
      work.set(rep);
      work.turn(m);
      table[i * 18 + m] = read(work);
    }
  }
  return table;
}

// ---------------------------------------------------------------- pruning tables

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495;
const N_SLICE_PERM = 24;
const N_CORNER_PERM = 20160;
const N_EDGE_PERM = 20160;
const N_PARITY = 2;

const T: {
  twist: Int32Array;
  flip: Int32Array;
  slice: Int32Array;
  cornerPerm: Int32Array;
  edgePerm: Int32Array;
  slicePerm: Int32Array;
  sliceFlip: Int8Array;
  sliceTwist: Int8Array;
  sliceCornerPerm: Int8Array;
  sliceEdgePerm: Int8Array;
} = {} as never;

/**
 * Breadth-first distances from 0 over a coordinate product: table[s] is the
 * fewest moves from the solved state to s, or -1 when unreachable. The `step`
 * function maps (state, move) to the next state.
 */
function pruningTable(size: number, moves: number[], step: (state: number, move: number) => number): Int8Array {
  const table = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  table[0] = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const s = queue[head++];
    const d = table[s];
    for (const m of moves) {
      const t = step(s, m);
      if (t >= 0 && table[t] === -1) {
        table[t] = d + 1;
        queue[tail++] = t;
      }
    }
  }
  return table;
}

/** Builds every table once (a few seconds; the search then runs off them). */
function initTables(): void {
  if ((T as { ready?: boolean }).ready) return;
  T.twist = buildMoveTable(N_TWIST, (c, i) => twistCube(c, i), (c) => twistIndex(c.co), ALL_MOVES);
  T.flip = buildMoveTable(N_FLIP, (c, i) => flipCube(c, i), (c) => flipIndex(c.eo), ALL_MOVES);
  T.slice = buildMoveTable(N_SLICE, (c, i) => sliceCube(c, i), (c) => sliceIndex(c.ep), ALL_MOVES);
  T.cornerPerm = buildMoveTable(N_CORNER_PERM, (c, i) => cornerPermCube(c, i), (c) => cornerPermIndex(c.cp), ALL_MOVES);
  T.edgePerm = buildMoveTable(N_EDGE_PERM, (c, i) => edgePermCube(c, i), (c) => edgePermIndex(c.ep), MOVES2);
  T.slicePerm = buildMoveTable(N_SLICE_PERM, (c, i) => slicePermCube(c, i), (c) => slicePermIndex(c.ep), MOVES2);

  // Phase 1: the flip/slice and twist/slice products. A state is flip * 495 + slice.
  T.sliceFlip = pruningTable(N_FLIP * N_SLICE, ALL_MOVES, (s, m) => {
    const flip = (s / N_SLICE) | 0;
    const slice = s % N_SLICE;
    return T.flip[flip * 18 + m] * N_SLICE + T.slice[slice * 18 + m];
  });
  T.sliceTwist = pruningTable(N_TWIST * N_SLICE, ALL_MOVES, (s, m) => {
    const twist = (s / N_SLICE) | 0;
    const slice = s % N_SLICE;
    return T.twist[twist * 18 + m] * N_SLICE + T.slice[slice * 18 + m];
  });

  // Phase 2: (cornerPerm * 24 + slicePerm) * 2 + parity, and the same for edges.
  // A quarter turn flips the corner parity, a half turn does not.
  const parityAfter = (parity: number, m: number): number => (m % 3 === 1 ? parity : parity ^ 1);
  T.sliceCornerPerm = pruningTable(N_CORNER_PERM * N_SLICE_PERM * N_PARITY, MOVES2, (s, m) => {
    const parity = s % 2;
    const rest = (s / 2) | 0;
    const slicePerm = rest % N_SLICE_PERM;
    const cornerPerm = (rest / N_SLICE_PERM) | 0;
    return (T.cornerPerm[cornerPerm * 18 + m] * N_SLICE_PERM + T.slicePerm[slicePerm * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T.sliceEdgePerm = pruningTable(N_EDGE_PERM * N_SLICE_PERM * N_PARITY, MOVES2, (s, m) => {
    const parity = s % 2;
    const rest = (s / 2) | 0;
    const slicePerm = rest % N_SLICE_PERM;
    const edgePerm = (rest / N_SLICE_PERM) | 0;
    return (T.edgePerm[edgePerm * 18 + m] * N_SLICE_PERM + T.slicePerm[slicePerm * 18 + m]) * 2 + parityAfter(parity, m);
  });
  (T as { ready?: boolean }).ready = true;
}

// Lower bounds on the moves still needed: phase 1 to the subgroup, phase 2 to solved.
const dist1 = (flip: number, twist: number, slice: number): number =>
  Math.max(T.sliceFlip[flip * N_SLICE + slice], T.sliceTwist[twist * N_SLICE + slice]);
const dist2 = (edgePerm: number, cornerPerm: number, slicePerm: number, parity: number): number =>
  Math.max(
    T.sliceEdgePerm[(edgePerm * N_SLICE_PERM + slicePerm) * 2 + parity],
    T.sliceCornerPerm[(cornerPerm * N_SLICE_PERM + slicePerm) * 2 + parity],
  );

/** The moves allowed after a move of face `last` (6 = none yet). */
const nextMoves = (last: number, moves: number[]): number[] =>
  moves.filter((m) => {
    const face = (m / 3) | 0;
    return last === 6 || (face !== last && face !== last - 3);
  });
const NEXT1: number[][] = Array.from({ length: 7 }, (_, last) => nextMoves(last, ALL_MOVES));
const NEXT2: number[][] = Array.from({ length: 7 }, (_, last) => nextMoves(last, MOVES2));
/** True when move m is one of phase 2's moves. */
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// ---------------------------------------------------------------- the search

/**
 * Nodes of search allowed per cube. The whole set's wall is budgeted by work,
 * never by the clock: 25M nodes a cube measured ~12 seconds for the set of 10
 * on one local CPU, a wide margin inside the 60-second wall even if the
 * grading CPU is several times slower.
 */
const NODE_BUDGET = 25000000;
/** Longest solution the search accepts (the baseline stops at 22). */
const MAX_LENGTH = 22;

/**
 * The shortest two-phase solution of `cube` the search finds within `budget`
 * nodes, or null when none fits MAX_LENGTH moves. With `stopAtFirst` it returns
 * the first solution instead of searching on for shorter ones.
 */
function search(cube: Cube, budget: number, stopAtFirst: boolean): number[] | null {
  initTables();
  const flip0 = flipIndex(cube.eo);
  const twist0 = twistIndex(cube.co);
  const slice0 = sliceIndex(cube.ep);

  const path = new Int8Array(64);
  let best: number[] | null = null;
  let bestLen = MAX_LENGTH + 1;
  let spent = 0;
  let stop = false;

  function phase2(depth: number, togo: number, edgePerm: number, cornerPerm: number, slicePerm: number, parity: number, last: number): boolean {
    if (++spent > budget) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(edgePerm, cornerPerm, slicePerm, parity) === 0;
    if (dist2(edgePerm, cornerPerm, slicePerm, parity) > togo) return false;
    for (const m of NEXT2[last]) {
      path[depth] = m;
      if (
        phase2(
          depth + 1,
          togo - 1,
          T.edgePerm[edgePerm * 18 + m],
          T.cornerPerm[cornerPerm * 18 + m],
          T.slicePerm[slicePerm * 18 + m],
          m % 3 === 1 ? parity : parity ^ 1,
          (m / 3) | 0,
        )
      ) {
        return true;
      }
      if (stop) return false;
    }
    return false;
  }

  function tryPhase2(d1: number): void {
    // Replay the phase-1 moves to reach the subgroup cube, then read its
    // phase-2 coordinates off the cubies.
    const g1 = new Cube().set(cube);
    for (let i = 0; i < d1; i++) g1.turn(path[i]);
    const cornerPerm = cornerPermIndex(g1.cp);
    const edgePerm = edgePermIndex(g1.ep);
    const slicePerm = slicePermIndex(g1.ep);
    const parity = cornerParity(g1.cp);
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(edgePerm, cornerPerm, slicePerm, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, edgePerm, cornerPerm, slicePerm, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (stopAtFirst) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth: number, togo: number, flip: number, twist: number, slice: number, last: number): void {
    if (++spent > budget) {
      stop = true;
      return;
    }
    if (togo === 0) {
      // In the subgroup, and not ending on a phase-2 move (that spelling of
      // the same solution is found with the move in phase 2 instead).
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) tryPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    for (const m of NEXT1[last]) {
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], T.slice[slice * 18 + m], (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return best;
}

/** Solves one cube: improve on the first solution until the node budget is spent. */
function solveCube(cube: Cube): number[] {
  const best = search(cube, NODE_BUDGET, false);
  if (best !== null) return best;
  // Unreachable in practice (the first solution lands far inside the budget),
  // but a cube must never go unanswered: take the first solution at any cost.
  const first = search(cube, 10000000, true);
  if (first !== null) return first;
  throw new Error('no solution found');
}

// ---------------------------------------------------------------- driver

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();
for (const id of readdirSync(INPUT_DIR).sort()) {
  const facelets = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  const cube = cubeFromFacelets(facelets);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const moves = solveCube(cube);
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  const outPath = join(OUTPUT_DIR, id, 'solution.txt');
  writeFileSync(outPath, moves.map(moveName).join(' ') + '\n', { mode: 0o644 });
  chmodSync(outPath, 0o644);
}
