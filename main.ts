// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261206.
// Kociemba's two-phase algorithm, implemented here from the published description of
// the algorithm. The face turns and the facelet format follow the competition kit's
// generator/subject/cube.mjs, which the competition provides for this purpose.
// Plain JavaScript (no TypeScript-only syntax) so Node 22 runs it as-is.
// The search is bounded by a fixed node budget per cube (never by the clock), so two
// runs write the same bytes.
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Rubik's Cube solver — Kociemba's two-phase algorithm, implemented from the published
// algorithm description. Plain JavaScript (no TypeScript-only syntax) so Node 22 runs it
// as-is. The move definitions (BASIC) are the kit's generator/subject/cube.mjs tables,
// which the competition provides for this purpose; everything else is written here.

// ---------- Faces, moves ----------
// Faces: U=0 R=1 F=2 D=3 L=4 B=5. Move m = face*3 + power (0=quarter CW, 1=half, 2=CCW).
// Corners: URF=0 UFL=1 ULB=2 UBR=3 DFR=4 DLF=5 DBL=6 DRB=7
// Edges:   UR=0 UF=1 UL=2 UB=3 DR=4 DF=5 DL=6 DB=7 FR=8 FL=9 BL=10 BR=11
const FACES = 'URFDLB';
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
// Phase-2 moves: U,U2,U',D,D2,D',R2,L2,F2,B2 (as move numbers)
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
// Opposite face pairs (for move-order pruning): U<->D, R<->L, F<->B
const OPP = [3, 4, 5, 0, 1, 2];

// ---------- BASIC face turns (kit's cube.mjs) ----------
// Each entry: how one clockwise quarter turn of that face permutes cubies.
// new cp[to] = cp[cpTab[to]]; new co[to] = (co[cpTab[to]] + coTab[to]) % 3 (same for edges, mod 2).
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// A cubie state as four flat arrays. applyMove mutates them in place.
function applyFace(cp, co, ep, eo, face) {
  const cpt = BASIC_CP[face], cot = BASIC_CO[face], ept = BASIC_EP[face], eot = BASIC_EO[face];
  const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
  for (let i = 0; i < 8; i++) { ncp[i] = cp[cpt[i]]; nco[i] = (co[cpt[i]] + cot[i]) % 3; }
  for (let i = 0; i < 12; i++) { nep[i] = ep[ept[i]]; neo[i] = (eo[ept[i]] + eot[i]) % 2; }
  for (let i = 0; i < 8; i++) { cp[i] = ncp[i]; co[i] = nco[i]; }
  for (let i = 0; i < 12; i++) { ep[i] = nep[i]; eo[i] = neo[i]; }
}
function applyMove(cp, co, ep, eo, m) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyFace(cp, co, ep, eo, face);
}
function solvedState() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
           ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

// ---------- Binomial coefficients (for slice-position combinations) ----------
const C = [];
for (let n = 0; n <= 12; n++) {
  C[n] = [];
  for (let k = 0; k <= 12; k++) {
    if (k === 0 || k === n) C[n][k] = 1;
    else if (k > n) C[n][k] = 0;
    else C[n][k] = C[n - 1][k - 1] + C[n - 1][k];
  }
}
// Factorials
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

// ---------- Coordinate encode / decode ----------
// flip: edge orientation of edges 0..10 as 11 bits (edge 11 fixed by parity). 0..2047.
function encodeFlip(eo) {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = (f << 1) | eo[i];
  return f;
}
function decodeFlip(f, eo) {
  let s = 0;
  for (let i = 0; i < 11; i++) { eo[i] = (f >> i) & 1; s += eo[i]; }
  eo[11] = s & 1;
}
// twist: corner orientation of corners 0..6 base 3 (corner 7 fixed by mod-3 sum). 0..2186.
function encodeTwist(co) {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
function decodeTwist(t, co) {
  let s = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; t = (t / 3) | 0; s += co[i]; }
  co[7] = (3 - (s % 3)) % 3;
}
// slicePos: which 4 of the 12 edge positions hold the slice edges (FR=8,FL=9,BL=10,BR=11).
// Encoded as a combination index 0..494: sum over sorted positions p0<p1<p2<p3 of C(pk, k+1).
function encodeSlicePos(pos) { // pos: sorted array of 4 positions
  return C[pos[0]][1] + C[pos[1]][2] + C[pos[2]][3] + C[pos[3]][4];
}
function decodeSlicePos(idx, pos) {
  // invert: largest c3 with C(c3,4)<=idx, then c2, c1, c0
  let rem = idx;
  for (let k = 4; k >= 1; k--) {
    let c = k - 1;
    while (C[c + 1][k] <= rem) c++;
    pos[k - 1] = c;
    rem -= C[c][k];
  }
}
// slicePerm: order of the 4 slice edges (FR=0,FL=1,BL=2,BR=3) at the 4 slice positions
// (positions 8,9,10,11, in that order). Lehmer code, 0..23.
function encodePermSmall(a) { // a: permutation of 0..n-1, n = a.length
  let p = 0;
  for (let i = 0; i < a.length; i++) {
    let c = 0;
    for (let j = i + 1; j < a.length; j++) if (a[j] < a[i]) c++;
    p += c * FACT[a.length - 1 - i];
  }
  return p;
}
function decodePermSmall(p, n, a) {
  const used = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    let c = (p / f) | 0;
    p -= c * f;
    let v = 0;
    while (true) {
      if (!used[v]) { if (c === 0) break; c--; }
      v++;
    }
    a[i] = v; used[v] = true;
  }
}
// cornerPerm / edgePerm: permutation of 8 pieces, Lehmer code, 0..40319.
function encodePerm8(a) { return encodePermSmall(a); }
function decodePerm8(p, a) { decodePermSmall(p, 8, a); }

// The slice edges (FR,FL,BL,BR) sit at positions 8,9,10,11 when solved; that
// combination encodes to 494, so the phase-1 slice goal is 494, not 0.
const SLICE_HOME = 494;
function coordsOf(cp, co, ep, eo) {
  const flip = encodeFlip(eo);
  const twist = encodeTwist(co);
  const spos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) spos.push(i);
  const slicePos = encodeSlicePos(spos);
  const cornerPerm = encodePerm8(cp);
  // edgePerm: the 8 non-slice edges (0..7) in the order they sit at the 8 non-slice positions
  const eperm = [];
  for (let i = 0; i < 12; i++) if (ep[i] < 8) eperm.push(ep[i]);
  const edgePerm = encodePerm8(eperm);
  // slicePerm: slice edges (8..11 -> 0..3) in the order they sit at positions 8,9,10,11
  const sperm = [ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8];
  const slicePerm = encodePermSmall(sperm);
  return { flip, twist, slicePos, cornerPerm, edgePerm, slicePerm };
}


// ---------- 18-move effect tables (composed from the BASIC face turns) ----------
// MOVE_CP[m][i] = source corner for position i; MOVE_CO[m][i] = orientation added (mod 3).
// Same for edges (mod 2). Built by applying the face turn (power+1) times to identity.
const MOVE_CP = new Uint8Array(18 * 8);
const MOVE_CO = new Uint8Array(18 * 8);
const MOVE_EP = new Uint8Array(18 * 12);
const MOVE_EO = new Uint8Array(18 * 12);
{
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let m = 0; m < 18; m++) {
    for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = 0; }
    for (let i = 0; i < 12; i++) { ep[i] = i; eo[i] = 0; }
    applyMove(cp, co, ep, eo, m);
    for (let i = 0; i < 8; i++) { MOVE_CP[m * 8 + i] = cp[i]; MOVE_CO[m * 8 + i] = co[i]; }
    for (let i = 0; i < 12; i++) { MOVE_EP[m * 12 + i] = ep[i]; MOVE_EO[m * 12 + i] = eo[i]; }
  }
}
// Fast in-place move application using the composed tables (reuses temp arrays).
const _tcp = new Array(8), _tco = new Array(8), _tep = new Array(12), _teo = new Array(12);
function applyMoveFast(cp, co, ep, eo, m) {
  const b8 = m * 8, b12 = m * 12;
  for (let i = 0; i < 8; i++) { _tcp[i] = cp[MOVE_CP[b8 + i]]; _tco[i] = (co[MOVE_CP[b8 + i]] + MOVE_CO[b8 + i]) % 3; }
  for (let i = 0; i < 12; i++) { _tep[i] = ep[MOVE_EP[b12 + i]]; _teo[i] = (eo[MOVE_EP[b12 + i]] + MOVE_EO[b12 + i]) & 1; }
  for (let i = 0; i < 8; i++) { cp[i] = _tcp[i]; co[i] = _tco[i]; }
  for (let i = 0; i < 12; i++) { ep[i] = _tep[i]; eo[i] = _teo[i]; }
}

// ---------- Coordinate move tables ----------
// flipMove[m*2048+f], twistMove[m*2187+t], slicePosMove[m*495+s],
// slicePermMove[p2*24+p], cornerPermMove[p2*40320+c], edgePermMove[p2*40320+e].
// (p2 indexes into P2_MOVES.)
function buildCoordMoveTables() {
  const flipMove = new Uint16Array(18 * 2048);
  const twistMove = new Uint16Array(18 * 2187);
  const slicePosMove = new Uint16Array(18 * 495);
  const slicePermMove = new Uint16Array(10 * 24);
  const cornerPermMove = new Uint16Array(10 * 40320);
  const edgePermMove = new Uint16Array(10 * 40320);
  const eo = new Array(12), co = new Array(8), pos = new Array(4), a = new Array(8), b = new Array(8);
  const a4 = new Array(4), b4 = new Array(4); // slicePerm uses 4-element arrays (encodePermSmall reads .length)
  // flip: only edge orientation matters
  for (let m = 0; m < 18; m++) {
    const b12 = m * 12;
    for (let f = 0; f < 2048; f++) {
      decodeFlip(f, eo);
      let nf = 0;
      for (let i = 10; i >= 0; i--) nf = (nf << 1) | ((eo[MOVE_EP[b12 + i]] + MOVE_EO[b12 + i]) & 1);
      flipMove[m * 2048 + f] = nf;
    }
  }
  // twist: only corner orientation matters
  for (let m = 0; m < 18; m++) {
    const b8 = m * 8;
    for (let t = 0; t < 2187; t++) {
      decodeTwist(t, co);
      let nt = 0;
      for (let i = 6; i >= 0; i--) nt = nt * 3 + ((co[MOVE_CP[b8 + i]] + MOVE_CO[b8 + i]) % 3);
      twistMove[m * 2187 + t] = nt;
    }
  }
  // slicePos: only which positions hold slice edges.
  // Build inverse edge permutation per move (piece at p goes to invEP[p]).
  const invEP = new Uint8Array(18 * 12);
  for (let m = 0; m < 18; m++) for (let i = 0; i < 12; i++) invEP[m * 12 + MOVE_EP[m * 12 + i]] = i;
  for (let m = 0; m < 18; m++) {
    const b12 = m * 12;
    for (let s = 0; s < 495; s++) {
      decodeSlicePos(s, pos);
      const np = [invEP[b12 + pos[0]], invEP[b12 + pos[1]], invEP[b12 + pos[2]], invEP[b12 + pos[3]]];
      np.sort((x, y) => x - y);
      slicePosMove[m * 495 + s] = encodeSlicePos(np);
    }
  }
  // slicePerm / cornerPerm / edgePerm: phase-2 moves only
  for (let p2 = 0; p2 < 10; p2++) {
    const m = P2_MOVES[p2];
    const b12 = m * 12, b8 = m * 8;
    // slicePerm: order of slice edges at positions 8,9,10,11
    for (let p = 0; p < 24; p++) {
      decodePermSmall(p, 4, a4);
      // new order at position 8+j is the old edge at MOVE_EP[b12+8+j] (a slice position)
      for (let j = 0; j < 4; j++) b4[j] = a4[MOVE_EP[b12 + 8 + j] - 8];
      slicePermMove[p2 * 24 + p] = encodePermSmall(b4);
    }
    // cornerPerm
    for (let c = 0; c < 40320; c++) {
      decodePerm8(c, a);
      for (let i = 0; i < 8; i++) b[i] = a[MOVE_CP[b8 + i]];
      cornerPermMove[p2 * 40320 + c] = encodePerm8(b);
    }
    // edgePerm: non-slice edges at positions 0..7 (phase-2 moves keep 0..7 within 0..7)
    for (let e = 0; e < 40320; e++) {
      decodePerm8(e, a);
      for (let i = 0; i < 8; i++) b[i] = a[MOVE_EP[b12 + i]];
      edgePermMove[p2 * 40320 + e] = encodePerm8(b);
    }
  }
  return { flipMove, twistMove, slicePosMove, slicePermMove, cornerPermMove, edgePermMove };
}



// ---------- Pruning tables (BFS from the solved state) ----------
// flipSlice[f*495+s] and twistSlice[t*495+s]: min moves to reach flip=0/twist=0 and
// slicePos=SLICE_HOME (the phase-1 goal). cornerSlice[c*24+p] and edgeSlice[e*24+p]:
// min phase-2 moves to reach cornerPerm/edgePerm=0 and slicePerm=0.
// BFS: depth of a state = its distance to the solved state (moves are reversible).
function buildPrune(moveA, sizeA, moveB, sizeB, moves, startIdx) {
  const N = sizeA * sizeB;
  const depth = new Uint8Array(N).fill(255);
  const queue = new Int32Array(N);
  let head = 0, tail = 0, maxD = 0;
  depth[startIdx] = 0;
  queue[tail++] = startIdx;
  while (head < tail) {
    const idx = queue[head++];
    const d = depth[idx];
    const a = (idx / sizeB) | 0, b = idx - a * sizeB;
    for (let k = 0; k < moves.length; k++) {
      const mk = moves[k];
      const nidx = moveA[mk * sizeA + a] * sizeB + moveB[mk * sizeB + b];
      if (depth[nidx] === 255) {
        depth[nidx] = d + 1;
        if (d + 1 > maxD) maxD = d + 1;
        queue[tail++] = nidx;
      }
    }
  }
  return { depth, maxD, filled: tail };
}
const MOVES18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
// Row indices into the phase-2 move tables (cornerPermMove etc. are indexed by p2, 0..9,
// not by move number).
const P2_ROWS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
function buildPruneTables(T) {
  const flipSlice = buildPrune(T.flipMove, 2048, T.slicePosMove, 495, MOVES18, 0 * 495 + SLICE_HOME);
  const twistSlice = buildPrune(T.twistMove, 2187, T.slicePosMove, 495, MOVES18, 0 * 495 + SLICE_HOME);
  const cornerSlice = buildPrune(T.cornerPermMove, 40320, T.slicePermMove, 24, P2_ROWS, 0);
  const edgeSlice = buildPrune(T.edgePermMove, 40320, T.slicePermMove, 24, P2_ROWS, 0);
  return { flipSlice, twistSlice, cornerSlice, edgeSlice };
}


// ---------- Search (IDA* two-phase) ----------
// Node budget: a plain counter object {n, max, done}. Deterministic: no clock, no randomness.
function makeSearcher(T, P) {
  const flipSlice = P.flipSlice.depth, twistSlice = P.twistSlice.depth;
  const cornerSlice = P.cornerSlice.depth, edgeSlice = P.edgeSlice.depth;
  const h1 = (flip, twist, slicePos) => {
    const a = flipSlice[flip * 495 + slicePos];
    const b = twistSlice[twist * 495 + slicePos];
    return a > b ? a : b;
  };
  const h2 = (cp, ep, sp) => {
    const a = cornerSlice[cp * 24 + sp];
    const b = edgeSlice[ep * 24 + sp];
    return a > b ? a : b;
  };
  // Phase-1 DFS: enumerate first-arrival solutions of exactly `limit` moves.
  // Appends move arrays to `out` (up to maxOut). Stops early when budget.done.
  function dfs1(flip, twist, slicePos, depth, limit, prevFace, path, out, maxOut, budget) {
    if (budget.done) return;
    budget.n++;
    if (budget.n >= budget.max) { budget.done = true; return; }
    if (flip === 0 && twist === 0 && slicePos === SLICE_HOME) {
      if (depth === limit) out.push(path.slice());
      return; // first arrival: do not extend past the subgroup
    }
    if (depth === limit) return;
    if (depth + h1(flip, twist, slicePos) > limit) return;
    for (let m = 0; m < 18; m++) {
      const f = (m / 3) | 0;
      if (f === prevFace) continue;
      if (f === OPP[prevFace] && f > prevFace) continue;
      const nf = T.flipMove[m * 2048 + flip];
      const nt = T.twistMove[m * 2187 + twist];
      const ns = T.slicePosMove[m * 495 + slicePos];
      path.push(m);
      dfs1(nf, nt, ns, depth + 1, limit, f, path, out, maxOut, budget);
      path.pop();
      if (out.length >= maxOut || budget.done) return;
    }
  }
  // Phase-2 DFS: depth-limited search for a solution; returns true and fills `path`.
  function dfs2(cp, ep, sp, depth, limit, prevFace, path, budget) {
    if (budget.done) return false;
    budget.n++;
    if (budget.n >= budget.max) { budget.done = true; return false; }
    if (cp === 0 && ep === 0 && sp === 0) return true;
    if (depth === limit) return false;
    if (depth + h2(cp, ep, sp) > limit) return false;
    for (let p2 = 0; p2 < 10; p2++) {
      const m = P2_MOVES[p2];
      const f = (m / 3) | 0;
      if (f === prevFace) continue;
      if (f === OPP[prevFace] && f > prevFace) continue;
      const ncp = T.cornerPermMove[p2 * 40320 + cp];
      const nep = T.edgePermMove[p2 * 40320 + ep];
      const nsp = T.slicePermMove[p2 * 24 + sp];
      path.push(m);
      if (dfs2(ncp, nep, nsp, depth + 1, limit, f, path, budget)) return true;
      path.pop();
      if (budget.done) return false;
    }
    return false;
  }
  // Phase-2 IDA*: shortest solution up to maxDepth, or null.
  function phase2(cp, ep, sp, maxDepth, prevFace, budget) {
    const h0 = h2(cp, ep, sp);
    for (let limit = h0; limit <= maxDepth; limit++) {
      const path = [];
      if (dfs2(cp, ep, sp, 0, limit, prevFace, path, budget)) return path;
      if (budget.done) return null;
    }
    return null;
  }
  return { h1, h2, dfs1, dfs2, phase2 };
}

// Merge consecutive moves on the same face (e.g. U U -> U2, U U' -> nothing).
function simplify(moves) {
  const out = [];
  let i = 0;
  while (i < moves.length) {
    const f = (moves[i] / 3) | 0;
    let total = 0;
    while (i < moves.length && ((moves[i] / 3) | 0) === f) {
      total += (moves[i] % 3) + 1;
      i++;
    }
    total %= 4;
    if (total === 1) out.push(f * 3);
    else if (total === 2) out.push(f * 3 + 1);
    else if (total === 3) out.push(f * 3 + 2);
  }
  return out;
}

// ---------- Rotations (multi-axis) and inverse (two-sided) ----------
// Facelet 3D coordinates, from the kit's facelet order (Kociemba):
// U: row 0=back, col 0=left; D: row 0=front; R: col 0=front; L: col 0=back;
// F: row 0=top, col 0=left; B: col 0=right (seen from the front).
const FACELET_XYZ = (() => {
  const xyz = new Array(54);
  const put = (face, n, x, y, z) => { xyz[9 * face + n - 1] = [x, y, z]; };
  for (let n = 1; n <= 9; n++) {
    const row = ((n - 1) / 3) | 0, col = (n - 1) % 3;
    put(0, n, col - 1, 1, row - 1);      // U
    put(3, n, col - 1, -1, 1 - row);     // D
    put(1, n, 1, 1 - row, 1 - col);      // R
    put(4, n, -1, 1 - row, col - 1);     // L
    put(2, n, col - 1, 1 - row, 1);      // F
    put(5, n, 1 - col, 1 - row, -1);     // B
  }
  return xyz;
})();
function faceletIndexOnFace(face, x, y, z) {
  for (let k = 0; k < 9; k++) {
    const idx = 9 * face + k;
    const c = FACELET_XYZ[idx];
    if (c[0] === x && c[1] === y && c[2] === z) return idx;
  }
  return -1;
}
// A rotation: R maps (x,y,z); sigma maps old face -> new face.
const ROTATIONS = [
  { name: 'id', R: (x, y, z) => [x, y, z], sigma: [0, 1, 2, 3, 4, 5] },
  { name: 'z', R: (x, y, z) => [y, -x, z], sigma: [1, 3, 2, 4, 0, 5] }, // U->R, R->D, D->L, L->U
  { name: 'x', R: (x, y, z) => [x, -z, y], sigma: [2, 1, 3, 5, 4, 0] }, // U->F, F->D, D->B, B->U
];
// Rotate a 54-letter facelet string by rot (cube rotation + colour rename).
// A facelet is identified by its face and its 3D position: under the rotation a
// facelet on face f at position p moves to face sigma(f) at position R(p).
function rotateFacelets(s, rot) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) {
    const face = (i / 9) | 0;
    const c = FACELET_XYZ[i];
    const nc = rot.R(c[0], c[1], c[2]);
    const j = faceletIndexOnFace(rot.sigma[face], nc[0], nc[1], nc[2]);
    out[j] = FACES[rot.sigma[FACES.indexOf(s[i])]];
  }
  return out.join('');
}
// Map a move of the rotated frame back to the original frame (same power).
function unmapMove(m, rot) {
  const inv = new Array(6);
  for (let f = 0; f < 6; f++) inv[rot.sigma[f]] = f;
  return inv[(m / 3) | 0] * 3 + (m % 3);
}
function unmapMoves(moves, rot) { return moves.map((m) => unmapMove(m, rot)); }
// Inverse cubie state (Kociemba's inverseCubieCube).
function invertState(cp, co, ep, eo) {
  const icp = new Array(8), ico = new Array(8), iep = new Array(12), ieo = new Array(12);
  for (let i = 0; i < 8; i++) { icp[cp[i]] = i; ico[cp[i]] = (3 - co[i]) % 3; }
  for (let i = 0; i < 12; i++) { iep[ep[i]] = i; ieo[ep[i]] = eo[i]; }
  return { cp: icp, co: ico, ep: iep, eo: ieo };
}
// Invert a move sequence: reverse order, invert each move.
function invertMoves(moves) {
  const out = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i], face = (m / 3) | 0, pow = m % 3;
    out.push(face * 3 + (pow === 0 ? 2 : pow === 2 ? 0 : 1));
  }
  return out;
}

// Solve one cube (cubie arrays). budget = {n, max, done} shared across the whole set.
// Strategy: collect a large pool of phase-1 endpoints (across depths), score each by
// len1 + h2 (a lower bound on its total), then run the phase-2 search on the most
// promising endpoints first. This spends the expensive phase-2 work only where it can win.
// Returns the best move array found, or null.
// ---------- Target-driven two-phase search ----------
// searchTwoPhase: find a solution of length <= target for the given cubie state.
// Phase 1 enumerates endpoints per depth (cap per depth), keeps those with
// len1 + h2 <= target, then runs the shortest phase-2 search on the best ones.
// budget is this call's own node counter {n, max, done}; the caller adds its
// .n to the parent budget afterwards. Returns the best move array, or null.
function searchTwoPhase(S, cp, co, ep, eo, target, budget, opts) {
  const p1PerDepth = (opts && opts.p1PerDepth) || 2000;
  const p1MaxDepth = (opts && opts.p1MaxDepth) || 13;
  const c0 = coordsOf(cp, co, ep, eo);
  let best = null;
  let bestLen = target + 1;
  const h0 = S.h1(c0.flip, c0.twist, c0.slicePos);
  const pool = [];
  for (let limit = h0; limit <= p1MaxDepth; limit++) {
    if (budget.done) break;
    const sols = [];
    const eb = { n: 0, max: Math.max(1, budget.max - budget.n), done: false };
    S.dfs1(c0.flip, c0.twist, c0.slicePos, 0, limit, -1, [], sols, p1PerDepth, eb);
    budget.n += eb.n;
    if (budget.n >= budget.max) { budget.done = true; break; }
    for (const p1 of sols) {
      if (p1.length >= bestLen) continue;
      const st = { cp: cp.slice(), co: co.slice(), ep: ep.slice(), eo: eo.slice() };
      for (const m of p1) applyMove(st.cp, st.co, st.ep, st.eo, m);
      const c2 = coordsOf(st.cp, st.co, st.ep, st.eo);
      const h2 = S.h2(c2.cornerPerm, c2.edgePerm, c2.slicePerm);
      if (p1.length + h2 < bestLen && p1.length + h2 <= target) {
        pool.push({ p1, len1: p1.length, h2, cp: c2.cornerPerm, ep: c2.edgePerm, sp: c2.slicePerm });
      }
    }
  }
  pool.sort((a, b) => (a.len1 + a.h2) - (b.len1 + b.h2));
  for (const cand of pool) {
    if (budget.done) break;
    if (cand.len1 + cand.h2 >= bestLen) continue;
    const maxD2 = Math.min(target - cand.len1, bestLen - cand.len1 - 1);
    if (maxD2 < 0) continue;
    const lastFace = cand.p1.length ? (cand.p1[cand.p1.length - 1] / 3) | 0 : -1;
    const pb = { n: 0, max: Math.max(1, budget.max - budget.n), done: false };
    const p2 = S.phase2(cand.cp, cand.ep, cand.sp, maxD2, lastFace, pb);
    budget.n += pb.n;
    if (budget.n >= budget.max) { budget.done = true; break; }
    if (p2 !== null) {
      const total = simplify(cand.p1.concat(p2));
      if (total.length < bestLen) { bestLen = total.length; best = total; }
    }
  }
  return best;
}


// Solve one cube: try 6 views (3 axes x {normal, inverse}) with the plain
// two-phase search, keeping the shortest solution. budget is this cube's own
// node counter. Returns the best move array, or null.
function solveCube(S, T, facelets, parFloor, budget) {
  const cube = parseFacelets(facelets);
  if (cube === null) return null;
  let best = null, bestLen = 99;
  const consider = (moves) => {
    if (moves === null) return;
    const s = simplify(moves);
    if (s.length < bestLen) { bestLen = s.length; best = s; }
  };
  // Six views: the identity and two rotations, each in its normal and inverted
  // form. The inverted views search the cube backwards (phase-2 first), which
  // is where the shortest solutions come from; the rotations catch cubes whose
  // best decomposition sits on another axis. Ordered most valuable first so a
  // tight budget still keeps the best views.
  const views = [];
  const addView = (rot, inv) => {
    const rf = rotateFacelets(facelets, rot);
    const rc = parseFacelets(rf);
    if (rc === null) return;
    if (inv) {
      const st = invertState(rc.cp, rc.co, rc.ep, rc.eo);
      views.push({ state: st, unmap: (sol) => unmapMoves(invertMoves(sol), rot) });
    } else {
      views.push({ state: rc, unmap: (sol) => unmapMoves(sol, rot) });
    }
  };
  addView(ROTATIONS[0], false); // identity, normal
  addView(ROTATIONS[0], true);  // identity, inverted
  addView(ROTATIONS[1], true);  // z rotation, inverted
  addView(ROTATIONS[2], true);  // x rotation, inverted
  addView(ROTATIONS[1], false); // z rotation, normal
  addView(ROTATIONS[2], false); // x rotation, normal
  // One two-phase search per view, each trying to beat the current best.
  // Each view may use the cube's remaining budget; the views are cheap enough
  // (about 5M nodes each at this pool size) that all six complete inside it.
  // A small pool (500 endpoints per depth) finds the same lengths as a 2000
  // pool here at a third of the node cost, keeping the run well inside the wall.
  for (let vi = 0; vi < views.length; vi++) {
    const view = views[vi];
    if (budget.done) break;
    if (bestLen <= parFloor + 1) break;
    const target = best === null ? 21 : bestLen - 1;
    const vb = { n: 0, max: Math.max(1, budget.max - budget.n), done: false };
    const sol = searchTwoPhase(S, view.state.cp, view.state.co, view.state.ep, view.state.eo, target, vb, { p1PerDepth: 500, p1MaxDepth: 13 });
    budget.n += vb.n;
    if (budget.n >= budget.max) { budget.done = true; break; }
    if (sol !== null) {
      const before = bestLen;
      consider(view.unmap(sol));
      if (DEBUG && bestLen < before) console.error(`  view${vi} len=${bestLen} nodes=${budget.n}`);
    }
  }
  return best;
}



// ---------- Facelet parsing (the kit's cube.txt format) ----------
// Corner/edge facelet positions and colour names, as in the kit's cube.mjs.
const _f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [_f('U', 9), _f('R', 1), _f('F', 3)], [_f('U', 7), _f('F', 1), _f('L', 3)],
  [_f('U', 1), _f('L', 1), _f('B', 3)], [_f('U', 3), _f('B', 1), _f('R', 3)],
  [_f('D', 3), _f('F', 9), _f('R', 7)], [_f('D', 1), _f('L', 9), _f('F', 7)],
  [_f('D', 7), _f('B', 9), _f('L', 7)], [_f('D', 9), _f('R', 9), _f('B', 7)],
];
const EDGE_FACELET = [
  [_f('U', 6), _f('R', 2)], [_f('U', 8), _f('F', 2)], [_f('U', 4), _f('L', 2)], [_f('U', 2), _f('B', 2)],
  [_f('D', 6), _f('R', 8)], [_f('D', 2), _f('F', 8)], [_f('D', 4), _f('L', 8)], [_f('D', 8), _f('B', 8)],
  [_f('F', 6), _f('R', 4)], [_f('F', 4), _f('L', 6)], [_f('B', 6), _f('L', 4)], [_f('B', 4), _f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
// The cube a 54-letter facelet string names, or null when it names none.
function parseFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j; co[i] = ori;
  }
  const seenE = new Set();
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
    ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}


// ---------- Entry point ----------
// One run answers the whole set. Tables are built once, then each cube is solved
// with its own fixed node budget (120M nodes), so the run is deterministic and
// comfortably inside the 60-second wall for the set.
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
// One wall for the whole set (60 s). The search is bounded by node counts only,
// never by the clock, so two runs write the same bytes. 300M nodes is sized to
// land inside the wall at the node rate this search sustains.
const TOTAL_NODES = 300_000_000;
// Stop improving a cube once it reaches par+1 (par is 14-16, so 17 at worst);
// shorter is not worth the nodes once every cube is already good.
const PAR_FLOOR = 16;
const DEBUG = process.env.RUBIK_DEBUG === '1';

function main() {
  const T = buildCoordMoveTables();
  const P = buildPruneTables(T);
  const S = makeSearcher(T, P);
  const budget = { n: 0, max: TOTAL_NODES, done: false };
  const ids = readdirSync(INPUT_DIR).sort();
  for (let k = 0; k < ids.length; k++) {
    const id = ids[k];
    const facelets = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
    const remain = budget.max - budget.n;
    const cubesLeft = ids.length - k;
    const cubeBudget = { n: 0, max: Math.max(1, Math.floor(remain / cubesLeft)), done: false };
    const sol = solveCube(S, T, facelets, PAR_FLOOR, cubeBudget);
    budget.n += cubeBudget.n;
    if (budget.n >= budget.max) budget.done = true;
    if (DEBUG) console.error(`${id}: len=${sol ? sol.length : -1} nodes=${cubeBudget.n} total=${budget.n}`);
    mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
    chmodSync(join(OUTPUT_DIR, id), 0o755);
    // An empty answer is still a valid (0-point) answer; the instance is never left missing.
    writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), sol ? sol.map(moveName).join(' ') + '\n' : '\n');
    // Modes are set explicitly, never left to the umask: the grader reads the
    // answers as another user, so every file must be world-readable (0644)
    // and every directory 0755. Only the instance directory and the file
    // inside it are touched; /output itself is never removed or chmodded.
    chmodSync(join(OUTPUT_DIR, id, 'solution.txt'), 0o644);
  }
}
main();
