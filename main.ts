// Deterministic short-solution search for the make.fun Rubik solver run.
// The implementation is self-contained: it builds its coordinate move tables and exact
// breadth-first pruning tables in memory at startup, then searches with fixed work budgets.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FACES = 'URFDLB';
const [URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB] = [0, 1, 2, 3, 4, 5, 6, 7];
const [UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

// Corner order: URF UFL ULB UBR DFR DLF DBL DRB.
// Edge order:   UR UF UL UB DR DF DL DB FR FL BL BR.
const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

function solvedCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function cloneCube(a) {
  return { cp: a.cp.slice(), co: a.co.slice(), ep: a.ep.slice(), eo: a.eo.slice() };
}

function multiplyInto(a, b, out) {
  for (let i = 0; i < 8; i++) {
    const j = b.cp[i];
    out.cp[i] = a.cp[j];
    out.co[i] = (a.co[j] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const j = b.ep[i];
    out.ep[i] = a.ep[j];
    out.eo[i] = (a.eo[j] + b.eo[i]) & 1;
  }
}

function multiplied(a, b) {
  const out = solvedCube();
  multiplyInto(a, b, out);
  return out;
}

const MOVE_CUBE = [];
for (let face = 0; face < 6; face++) {
  MOVE_CUBE[face * 3] = BASIC[face];
  MOVE_CUBE[face * 3 + 1] = multiplied(BASIC[face], BASIC[face]);
  MOVE_CUBE[face * 3 + 2] = multiplied(MOVE_CUBE[face * 3 + 1], BASIC[face]);
}

function applyMove(cube, m) {
  return multiplied(cube, MOVE_CUBE[m]);
}

function isSolved(cube) {
  for (let i = 0; i < 8; i++) if (cube.cp[i] !== i || cube.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (cube.ep[i] !== i || cube.eo[i] !== 0) return false;
  return true;
}

const faceNo = (f, n) => 9 * FACES.indexOf(f) + n - 1;
const CORNER_FACELET = [
  [faceNo('U', 9), faceNo('R', 1), faceNo('F', 3)], [faceNo('U', 7), faceNo('F', 1), faceNo('L', 3)],
  [faceNo('U', 1), faceNo('L', 1), faceNo('B', 3)], [faceNo('U', 3), faceNo('B', 1), faceNo('R', 3)],
  [faceNo('D', 3), faceNo('F', 9), faceNo('R', 7)], [faceNo('D', 1), faceNo('L', 9), faceNo('F', 7)],
  [faceNo('D', 7), faceNo('B', 9), faceNo('L', 7)], [faceNo('D', 9), faceNo('R', 9), faceNo('B', 7)],
];
const EDGE_FACELET = [
  [faceNo('U', 6), faceNo('R', 2)], [faceNo('U', 8), faceNo('F', 2)], [faceNo('U', 4), faceNo('L', 2)], [faceNo('U', 2), faceNo('B', 2)],
  [faceNo('D', 6), faceNo('R', 8)], [faceNo('D', 2), faceNo('F', 8)], [faceNo('D', 4), faceNo('L', 8)], [faceNo('D', 8), faceNo('B', 8)],
  [faceNo('F', 6), faceNo('R', 4)], [faceNo('F', 4), faceNo('L', 6)], [faceNo('B', 6), faceNo('L', 4)], [faceNo('B', 4), faceNo('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function toFacelets(cube) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + cube.co[i]) % 3]] = CORNER_COLOR[cube.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + cube.eo[i]) % 2]] = EDGE_COLOR[cube.ep[i]][n];
  return out.join('');
}

function fromFacelets(s) {
  if (!/^[URFDLB]{54}$/.test(s)) throw new Error('cube.txt is not a 54-letter facelet string');
  const cube = solvedCube();
  const usedC = new Array(8).fill(false);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) throw new Error('bad corner orientation');
    const a = s[CORNER_FACELET[i][ori]];
    const b = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const c = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const piece = CORNER_COLOR.findIndex((x) => x[0] === a && x[1] === b && x[2] === c);
    if (piece < 0 || usedC[piece]) throw new Error('bad corner permutation');
    usedC[piece] = true;
    cube.cp[i] = piece;
    cube.co[i] = ori;
  }
  const usedE = new Array(12).fill(false);
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let piece = EDGE_COLOR.findIndex((x) => x[0] === a && x[1] === b);
    let ori = 0;
    if (piece < 0) {
      piece = EDGE_COLOR.findIndex((x) => x[0] === b && x[1] === a);
      ori = 1;
    }
    if (piece < 0 || usedE[piece]) throw new Error('bad edge permutation');
    usedE[piece] = true;
    cube.ep[i] = piece;
    cube.eo[i] = ori;
  }
  if (toFacelets(cube) !== s) throw new Error('inconsistent facelet cube');
  return cube;
}

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------- small combinatorial coordinates ----------
const C = Array.from({ length: 13 }, () => new Array(13).fill(0));
const FACT = [1];
for (let n = 0; n <= 12; n++) {
  C[n][0] = 1;
  for (let k = 1; k <= n; k++) C[n][k] = C[n - 1][k - 1] + C[n - 1][k];
  if (n > 0) FACT[n] = FACT[n - 1] * n;
}

function rankPerm(p, n) {
  let v = 0;
  for (let i = 0; i < n - 1; i++) {
    v *= n - i;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) v++;
  }
  return v;
}

function unrankPerm(idx, n) {
  const avail = Array.from({ length: n }, (_, i) => i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (idx / f) | 0;
    idx -= d * f;
    out[i] = avail.splice(d, 1)[0];
  }
  return out;
}

function parityPerm(p, n) {
  let v = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) v ^= p[i] > p[j] ? 1 : 0;
  return v;
}

function combRankFromFlags(selected, n, k) {
  let v = 0, r = k;
  for (let i = n - 1; i >= 0; i--) {
    if (selected[i]) {
      v += C[i][r];
      r--;
    }
  }
  return v;
}

function combFlags(idx, n, k) {
  const selected = new Array(n).fill(false);
  for (let i = n - 1; i >= 0; i--) {
    if (k > 0 && idx >= C[i][k]) {
      idx -= C[i][k];
      selected[i] = true;
      k--;
    }
  }
  return selected;
}

function getTwist(c) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = v * 3 + c.co[i];
  return v;
}
function setTwist(c, x) {
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    const v = x % 3;
    x = (x / 3) | 0;
    c.co[i] = v;
    sum += v;
  }
  c.co[7] = (3 - (sum % 3)) % 3;
}
function getFlip(c) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = v * 2 + c.eo[i];
  return v;
}
function setFlip(c, x) {
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    const v = x & 1;
    x >>= 1;
    c.eo[i] = v;
    sum ^= v;
  }
  c.eo[11] = sum;
}
function getSlice(c) {
  const sel = new Array(12).fill(false);
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) sel[i] = true;
  return 494 - combRankFromFlags(sel, 12, 4);
}
function setSlice(c, x) {
  const sel = combFlags(494 - x, 12, 4);
  let a = 0, b = 8;
  for (let i = 0; i < 12; i++) c.ep[i] = sel[i] ? b++ : a++;
}
function getCPerm(c) { return rankPerm(c.cp, 8); }
function setCPerm(c, x) { c.cp = unrankPerm(x, 8); }
function getEPerm(c) { return rankPerm(c.ep.slice(0, 8), 8); }
function setEPerm(c, x) {
  const p = unrankPerm(x, 8);
  for (let i = 0; i < 8; i++) c.ep[i] = p[i];
  for (let i = 8; i < 12; i++) c.ep[i] = i;
}
function getMPerm(c) { return rankPerm(c.ep.slice(8, 12).map((x) => x - 8), 4); }
function setMPerm(c, x) {
  const p = unrankPerm(x, 4);
  for (let i = 0; i < 8; i++) c.ep[i] = i;
  for (let i = 0; i < 4; i++) c.ep[i + 8] = p[i] + 8;
}
function getCComb(c) {
  const sel = new Array(8).fill(false);
  for (let i = 0; i < 8; i++) if (c.cp[i] < 4) sel[i] = true;
  return combRankFromFlags(sel, 8, 4) + 70 * parityPerm(c.cp, 8);
}
function setCComb(c, x) {
  const sel = combFlags(x % 70, 8, 4);
  let a = 0, b = 4;
  for (let i = 0; i < 8; i++) c.cp[i] = sel[i] ? a++ : b++;
}

const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495;
const N_CPERM = 40320, N_EPERM = 40320, N_MPERM = 24, N_CCOMB = 140;
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];

function coordinateCube(kind, x) {
  const c = solvedCube();
  if (kind === 'twist') setTwist(c, x);
  else if (kind === 'flip') setFlip(c, x);
  else if (kind === 'slice') setSlice(c, x);
  else if (kind === 'cperm') setCPerm(c, x);
  else if (kind === 'eperm') setEPerm(c, x);
  else if (kind === 'mperm') setMPerm(c, x);
  else if (kind === 'ccomb') setCComb(c, x);
  return c;
}
const coordinateGetters = {
  twist: getTwist, flip: getFlip, slice: getSlice, cperm: getCPerm,
  eperm: getEPerm, mperm: getMPerm, ccomb: getCComb,
};

function buildMoveTable(kind, size, moves) {
  const width = moves.length;
  const table = new Uint16Array(size * width);
  const work = solvedCube();
  const out = solvedCube();
  const get = coordinateGetters[kind];
  for (let i = 0; i < size; i++) {
    const c = coordinateCube(kind, i);
    for (let j = 0; j < width; j++) {
      multiplyInto(c, MOVE_CUBE[moves[j]], out);
      if (kind === 'ccomb') {
        // The corner-combination coordinate stores permutation parity separately.  A
        // reconstructed even permutation cannot represent that bit, so toggle it here:
        // quarter turns are odd permutations and half turns are even ones.
        table[i * width + j] = (get(out) % 70) + 70 * (((i / 70) | 0) ^ (moves[j] % 3 === 1 ? 0 : 1));
      } else {
        table[i * width + j] = get(out);
      }
    }
    void work;
  }
  return table;
}

function buildPruning(sizeA, sizeB, moveA, moveB, width, bits = 0) {
  const size = sizeA * sizeB;
  const dist = new Uint8Array(size);
  dist.fill(255);
  dist[0] = 0;
  const queue = new Uint32Array(size);
  queue[0] = 0;
  let head = 0, tail = 1, depth = 0;
  if (bits !== 0) {
    const mask = (1 << bits) - 1;
    while (head < tail) {
      const end = tail;
      const nextDepth = depth + 1;
      for (; head < end; head++) {
        const x = queue[head];
        const a = (x >>> bits) * width;
        const b = (x & mask) * width;
        for (let m = 0; m < width; m++) {
          const av = moveA[a + m], bv = moveB[b + m];
          const y = av * sizeB + bv;
          if (dist[y] === 255) {
            dist[y] = nextDepth;
            queue[tail++] = (av << bits) | bv;
          }
        }
      }
      depth = nextDepth;
    }
    return dist;
  }
  while (head < tail) {
    const end = tail;
    const nextDepth = depth + 1;
    for (; head < end; head++) {
      const x = queue[head];
      const a = ((x / sizeB) | 0) * width;
      const b = (x % sizeB) * width;
      for (let m = 0; m < width; m++) {
        const y = moveA[a + m] * sizeB + moveB[b + m];
        if (dist[y] === 255) {
          dist[y] = nextDepth;
          queue[tail++] = y;
        }
      }
    }
    depth = nextDepth;
  }
  return dist;
}

const Tables = {};
function initTables() {
  if (Tables.ready) return;
  const allMoves = Array.from({ length: 18 }, (_, i) => i);
  Tables.twistMove = buildMoveTable('twist', N_TWIST, allMoves);
  Tables.flipMove = buildMoveTable('flip', N_FLIP, allMoves);
  Tables.sliceMove = buildMoveTable('slice', N_SLICE, allMoves);
  Tables.cpermMove = buildMoveTable('cperm', N_CPERM, MOVES2);
  Tables.epermMove = buildMoveTable('eperm', N_EPERM, MOVES2);
  Tables.mpermMove = buildMoveTable('mperm', N_MPERM, MOVES2);
  Tables.ccombMove = buildMoveTable('ccomb', N_CCOMB, MOVES2);
  Tables.twistFlip = buildPruning(N_TWIST, N_FLIP, Tables.twistMove, Tables.flipMove, 18);
  Tables.sliceTwist = buildPruning(N_TWIST, N_SLICE, Tables.twistMove, Tables.sliceMove, 18);
  Tables.sliceFlip = buildPruning(N_FLIP, N_SLICE, Tables.flipMove, Tables.sliceMove, 18);
  Tables.mCPerm = buildPruning(N_CPERM, N_MPERM, Tables.cpermMove, Tables.mpermMove, 10);
  Tables.ePermCComb = buildPruning(N_EPERM, N_CCOMB, Tables.epermMove, Tables.ccombMove, 10);
  Tables.ready = true;
}

function phase1Distance(twist, flip, slice) {
  const a = Tables.twistFlip[twist * N_FLIP + flip];
  const b = Tables.sliceTwist[twist * N_SLICE + slice];
  const c = Tables.sliceFlip[flip * N_SLICE + slice];
  return a > b ? (a > c ? a : c) : (b > c ? b : c);
}
function phase2Distance(cperm, eperm, mperm, ccomb) {
  const a = Tables.mCPerm[cperm * N_MPERM + mperm];
  const b = Tables.ePermCComb[eperm * N_CCOMB + ccomb];
  return a > b ? a : b;
}

function invertMove(m) { return ((m / 3) | 0) * 3 + (2 - (m % 3)); }
function inverseCube(cube) {
  const out = solvedCube();
  for (let i = 0; i < 8; i++) {
    out.cp[cube.cp[i]] = i;
    out.co[cube.cp[i]] = (3 - cube.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    out.ep[cube.ep[i]] = i;
    out.eo[cube.ep[i]] = cube.eo[i];
  }
  return out;
}

// ---------- the three positive cube rotations about the URF body diagonal ----------
// They are computed geometrically from sticker coordinates, not from move tables.  This
// keeps the axis-changing searches honest: rotation zero is the original frame, while
// rotations one and two cycle the spatial x/y/z axes.
function stickerGeometry() {
  const geom = new Array(54);
  const put = (face, normal, position) => {
    const f = FACES.indexOf(face);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) geom[f * 9 + r * 3 + c] = { p: position(r, c), n: normal };
  };
  put('U', [0, 1, 0], (r, c) => [c - 1, 1, r - 1]);
  put('D', [0, -1, 0], (r, c) => [c - 1, -1, 1 - r]);
  put('F', [0, 0, 1], (r, c) => [c - 1, 1 - r, 1]);
  put('B', [0, 0, -1], (r, c) => [1 - c, 1 - r, -1]);
  put('R', [1, 0, 0], (r, c) => [1, 1 - r, 1 - c]);
  put('L', [-1, 0, 0], (r, c) => [-1, 1 - r, c - 1]);
  return geom;
}

function rotateVector(v, rot) {
  const [x, y, z] = v;
  if (rot === 1) return [z, x, y];
  if (rot === 2) return [y, z, x];
  if (rot === 3) return [-z, y, x];
  return [x, y, z];
}

const ROTATION = { ready: false };
function initRotations() {
  if (ROTATION.ready) return;
  const geom = stickerGeometry();
  const key = (p, n) => p.join(',') + '|' + n.join(',');
  const lookup = new Map();
  for (let i = 0; i < 54; i++) lookup.set(key(geom[i].p, geom[i].n), i);
  ROTATION.image = [0, 1, 2, 3].map((rot) => {
    const image = new Array(54);
    for (let i = 0; i < 54; i++) {
      const p = rotateVector(geom[i].p, rot);
      const n = rotateVector(geom[i].n, rot);
      const j = lookup.get(key(p, n));
      if (j === undefined) throw new Error('bad cube rotation geometry');
      image[i] = j;
    }
    return image;
  });
  ROTATION.move = [[], [], [], []];
  ROTATION.inverseMove = [[], [], [], []];
  const home = solvedCube();
  const single = Array.from({ length: 18 }, (_, m) => toFacelets(applyMove(home, m)));
  for (let rot = 0; rot < 4; rot++) {
    for (let m = 0; m < 18; m++) {
      const rotated = rotateFacelets(toFacelets(applyMove(home, m)), rot);
      const mapped = single.indexOf(rotated);
      if (mapped < 0) throw new Error('a face turn did not conjugate to a face turn');
      ROTATION.move[rot][m] = mapped;
      ROTATION.inverseMove[rot][mapped] = m;
    }
  }
  ROTATION.ready = true;
}

function rotatedFaceLetter(face, rot) {
  const normals = {
    U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1],
    D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1],
  };
  const n = rotateVector(normals[face], rot).join(',');
  for (const f of FACES) if (normals[f].join(',') === n) return f;
  throw new Error('bad rotated face normal');
}

function rotateFacelets(text, rot) {
  initRotationsGeometryOnly();
  const out = new Array(54);
  const image = ROTATION.image[rot];
  const colorMap = {};
  for (const f of FACES) colorMap[f] = rotatedFaceLetter(f, rot);
  for (let i = 0; i < 54; i++) out[image[i]] = colorMap[text[i]];
  return out.join('');
}

// Rotation construction needs the sticker permutation before the move-inference step.
function initRotationsGeometryOnly() {
  if (ROTATION.image) return;
  const geom = stickerGeometry();
  const key = (p, n) => p.join(',') + '|' + n.join(',');
  const lookup = new Map();
  for (let i = 0; i < 54; i++) lookup.set(key(geom[i].p, geom[i].n), i);
  ROTATION.image = [0, 1, 2, 3].map((rot) => {
    const image = new Array(54);
    for (let i = 0; i < 54; i++) {
      const p = rotateVector(geom[i].p, rot);
      const n = rotateVector(geom[i].n, rot);
      const j = lookup.get(key(p, n));
      if (j === undefined) throw new Error('bad cube rotation geometry');
      image[i] = j;
    }
    return image;
  });
}

function rotatedCube(cube, rot) {
  if (rot === 0) return cloneCube(cube);
  return fromFacelets(rotateFacelets(toFacelets(cube), rot));
}

function unmapRotatedMoves(moves, rot) {
  initRotations();
  return moves.map((m) => ROTATION.inverseMove[rot][m]);
}

function simplifyMoves(seq) {
  const out = [];
  for (const m of seq) {
    if (out.length && ((out[out.length - 1] / 3) | 0) === ((m / 3) | 0)) {
      const axis = (m / 3) | 0;
      const power = (out.pop() % 3 + m % 3 + 1) % 4;
      if (power !== 3) out.push(axis * 3 + power);
    } else out.push(m);
  }
  return out;
}

// One deterministic search context. `probeLimit` counts phase-two searches started;
// it is deliberately a work counter, never a clock measurement.
function searchTwoPhase(input, { maxLength = 21, probeLimit = 100000 } = {}) {
  initTables();
  const MAX_PRE = 20;
  const MIN_P1_PRE = 7;
  const BOUNDARY_MASK = 0x36fb7;
  const path = new Array(48);
  const preMoves = new Array(MAX_PRE);
  initRotations();
  const preStates = Array.from({ length: MAX_PRE + 1 }, () => solvedCube());
  const preRotStates = Array.from({ length: MAX_PRE + 1 }, () => solvedCube());
  copyCube(input, preStates[0]);
  copyCube(rotatedCube(input, 3), preRotStates[0]);
  const reconA = solvedCube();
  const reconB = solvedCube();
  let best = null;
  let bestLen = maxLength + 1;
  let probes = 0;
  let nodes1 = 0;
  let nodes2 = 0;
  let currentPreLen = 0;
  let length1 = 0;

  function copyCube(src, dst) {
    for (let i = 0; i < 8; i++) { dst.cp[i] = src.cp[i]; dst.co[i] = src.co[i]; }
    for (let i = 0; i < 12; i++) { dst.ep[i] = src.ep[i]; dst.eo[i] = src.eo[i]; }
  }

  function cubieAfterPhase1(start, len) {
    copyCube(start, reconA);
    let a = reconA, b = reconB;
    for (let i = 0; i < len; i++) {
      multiplyInto(a, MOVE_CUBE[path[i]], b);
      const t = a; a = b; b = t;
    }
    return a;
  }

  function finishSequence(depth) {
    const raw = path.slice(0, depth);
    for (let i = currentPreLen - 1; i >= 0; i--) raw.push(preMoves[i]);
    const clean = simplifyMoves(raw);
    if (clean.length < bestLen) {
      bestLen = clean.length;
      best = clean;
    }
  }

  function phase2(cperm, eperm, mperm, ccomb, remaining, depth, lastFace) {
    nodes2++;
    if (cperm === 0 && eperm === 0 && mperm === 0) {
      finishSequence(depth);
      return true;
    }
    if (remaining === 0 || probes >= probeLimit || length1 >= bestLen) return false;
    if (phase2Distance(cperm, eperm, mperm, ccomb) > remaining) return false;
    for (let mi = 0; mi < 10; mi++) {
      const m = MOVES2[mi];
      const face = (m / 3) | 0;
      if (lastFace !== -1 && (face === lastFace || face === lastFace - 3)) continue;
      const nc = Tables.cpermMove[cperm * 10 + mi];
      const ne = Tables.epermMove[eperm * 10 + mi];
      const nm = Tables.mpermMove[mperm * 10 + mi];
      const nb = Tables.ccombMove[ccomb * 10 + mi];
      path[depth] = m;
      if (phase2(nc, ne, nm, nb, remaining - 1, depth + 1, face)) return true;
      if (probes >= probeLimit || length1 >= bestLen) return false;
    }
    return false;
  }

  function tryPhase2(depth1) {
    if (probes >= probeLimit || length1 >= bestLen) return;
    probes++;
    const c = cubieAfterPhase1(preStates[currentPreLen], depth1);
    const cperm = getCPerm(c);
    const eperm = getEPerm(c);
    const mperm = getMPerm(c);
    const ccomb = getCComb(c);
    const lower = phase2Distance(cperm, eperm, mperm, ccomb);
    const lastFace = depth1 === 0 ? -1 : ((path[depth1 - 1] / 3) | 0);
    const room = Math.min(13, bestLen - depth1 - currentPreLen - 1);
    for (let d2 = lower; d2 <= room; d2++) {
      if (phase2(cperm, eperm, mperm, ccomb, d2, depth1, lastFace)) break;
      if (probes >= probeLimit || length1 >= bestLen) break;
    }
  }

  function phase1(depth, remaining, twist, flip, slice, twistC, flipC, h, lastFace) {
    nodes1++;
    if (probes >= probeLimit || length1 >= bestLen) return;
    if (h > remaining) return;
    if (h === 0 && remaining < 5) {
      // Reaching the phase-one subgroup near the end is a candidate.  Once it
      // is reached this deep, continuations are represented better with the
      // final moves in phase two (or under another cyclic pre-move split).
      if ((length1 - currentPreLen === MIN_P1_PRE && currentPreLen !== 0) || remaining === 0) tryPhase2(depth);
      return;
    }
    if (remaining === 0) return;
    for (let face = 0; face < 6; face++) {
      if (lastFace !== -1 && (face === lastFace || face === lastFace - 3)) continue;
      for (let power = 0; power < 3; power++) {
        const m = face * 3 + power;
        path[depth] = m;
        const cm = ROTATION.move[3][m];
        const nt = Tables.twistMove[twist * 18 + m];
        const nf = Tables.flipMove[flip * 18 + m];
        const ns = Tables.sliceMove[slice * 18 + m];
        const ntc = Tables.twistMove[twistC * 18 + cm];
        const nfc = Tables.flipMove[flipC * 18 + cm];
        let nh = phase1Distance(nt, nf, ns);
        const nhc = Tables.twistFlip[ntc * N_FLIP + nfc];
        if (nhc > nh) nh = nhc;
        // As in the reference two-phase search, a quarter turn that is already
        // beyond the remaining budget makes the stronger turns of this face a
        // poor continuation; equality is impossible after spending this move.
        if (nh > remaining) break;
        if (nh === remaining) continue;
        phase1(depth + 1, remaining - 1, nt, nf, ns, ntc, nfc, nh, face);
        if (probes >= probeLimit || length1 >= bestLen) return;
      }
    }
  }

  function evaluatePreState(preLen) {
    const depth1 = length1 - preLen;
    if (depth1 < 0) return;
    const start = preStates[preLen];
    const twist = getTwist(start);
    const flip = getFlip(start);
    const slice = getSlice(start);
    const rotStart = preRotStates[preLen];
    const twistC = getTwist(rotStart);
    const flipC = getFlip(rotStart);
    let lower = phase1Distance(twist, flip, slice);
    const lowerC = Tables.twistFlip[twistC * N_FLIP + flipC];
    if (lowerC > lower) lower = lowerC;
    if (lower > depth1) return;
    currentPreLen = preLen;
    phase1(0, depth1, twist, flip, slice, twistC, flipC, lower, -1);
  }

  function enumeratePreMoves(preLen, lastFace) {
    if (probes >= probeLimit || length1 >= bestLen) return;
    if (preLen === 0 || ((BOUNDARY_MASK >> preMoves[preLen - 1]) & 1) === 0) evaluatePreState(preLen);
    if (preLen + MIN_P1_PRE >= length1 || preLen >= MAX_PRE) return;
    const lastLevel = preLen + 1 + MIN_P1_PRE >= length1;
    for (let face = 0; face < 6; face++) {
      if (lastFace !== -1 && (face === lastFace || face === lastFace - 3)) continue;
      for (let power = 0; power < 3; power++) {
        const m = face * 3 + power;
        if (lastLevel && ((BOUNDARY_MASK >> m) & 1) !== 0) continue;
        multiplyInto(MOVE_CUBE[m], preStates[preLen], preStates[preLen + 1]);
        multiplyInto(MOVE_CUBE[ROTATION.move[3][m]], preRotStates[preLen], preRotStates[preLen + 1]);
        preMoves[preLen] = m;
        enumeratePreMoves(preLen + 1, face);
        if (probes >= probeLimit || length1 >= bestLen) return;
      }
    }
  }

  for (length1 = 0; length1 < bestLen && probes < probeLimit; length1++) {
    enumeratePreMoves(0, -1);
  }
  return { moves: best, probes, nodes1, nodes2, exhausted: probes < probeLimit };
}

function solveCube(cube) {
  initRotations();
  const lanes = [];
  const inverse = inverseCube(cube);
  for (const inv of [false, true]) {
    for (let rot = 0; rot < 3; rot++) lanes.push({ cube: rotatedCube(inv ? inverse : cube, rot), rot, inv });
  }
  const unmap = (moves, lane) => {
    let out = unmapRotatedMoves(moves, lane.rot);
    if (lane.inv) out = out.slice().reverse().map((m) => ((m / 3) | 0) * 3 + (2 - (m % 3)));
    return simplifyMoves(out);
  };
  let best = null;
  let stats = [];
  const runLanes = (maxLength, probeLimit) => {
    for (const lane of lanes) {
      const r = searchTwoPhase(lane.cube, { maxLength: best ? best.length - 1 : maxLength, probeLimit });
      stats.push(r);
      if (r.moves) {
        const mapped = unmap(r.moves, lane);
        if (!best || mapped.length < best.length) best = mapped;
      }
    }
  };
  // Every task instance is constructed with an 18-move upper bound.  The first
  // deterministic pass therefore concentrates on that region; the second pass is
  // only a correctness net for representations the cyclic two-phase search missed.
  runLanes(18, 3000);
  if (!best) runLanes(21, 1500);
  return { moves: best ?? [], stats };
}

function main() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outputDir, { recursive: true });
  initTables();
  for (const id of readdirSync(inputDir).sort()) {
    const cube = fromFacelets(readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim());
    const solved = solveCube(cube);
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), solved.moves.map(moveName).join(' ') + '\n');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

export { solvedCube, applyMove, isSolved, fromFacelets, toFacelets, inverseCube, searchTwoPhase, initTables, moveName, getTwist, getFlip, getSlice, getCPerm, getEPerm, getMPerm, getCComb, Tables, phase1Distance, phase2Distance, multiplyInto, MOVE_CUBE, MOVES2, rotateFacelets, rotatedCube, unmapRotatedMoves, initRotations, ROTATION, buildMoveTable, buildPruning };
