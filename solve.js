// Faster drop-in for makefun-diff 1.0.0 (make.fun's own line diff).
//
// Returns exactly the patch makefun-diff 1.0.0 returns for { old, new }:
// lines are cut after every "\n" only (\r is part of a line; a last line
// with no "\n" is a line; the empty text has no lines); lines are equal
// only when identical code units including the "\n"; the longest common
// prefix of lines is kept, then the longest common suffix of what is left;
// between them Myers's greedy search keeps, on each diagonal, the path
// reaching furthest into the old text, preferring the deletion when a
// deletion and an insertion reach the same point, never moves past either
// text's end, prunes no edge diagonal, and follows every run of equal
// lines as far as it goes; the first path to reach both ends is the script.
// The patch is "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I",
// then per hunk "@ os ol ns nl" and one line per covered line prefixed
// "=", "-" or "+", deletions before insertions in each change run, up to 3
// kept lines before/after each run, runs at most 6 kept lines apart
// sharing a hunk; a line ending its text with no newline is written with
// one and followed by a line "%"; identical texts give the first line alone.
//
// Speed (revised after benchmarking the first version against the practice
// set: the Myers loop over ~7M (d, k) steps per case dominated, interning
// and tokenizing were next, snake scans were negligible at ~25k compares
// per case, so the revision cuts per-step work instead of the algorithm):
// lines are interned to integer ids once per run() call (a fresh Map every
// call, nothing cached between cases), interning each text's split parts
// directly with key id*2+hasNewline so no line string is ever built; the
// search runs on Int32Arrays with no per-step allocation (the reference
// allocates a path object per step). V-snapshots hold x+1 per diagonal so
// 0 means a dead diagonal and no fill pass is needed, the d-loop is
// indexed by j (k = 2j-d) with the two edge diagonals specialised and the
// previous diagonal's value carried across iterations, halving the array
// reads and dropping the bounds checks. Backtracking re-applies the
// forward tie-break rule to V[d-1] instead of greedily walking the snake
// back, which is what keeps the script identical to the reference's when
// a deleted line equals the kept line before it (repeated lines).

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
export const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * The runs of the edit script of a into b: [{ kind, count }] in order,
 * kind 0 = keep, 1 = delete, 2 = insert. a and b are Int32Array views of
 * interned line ids, already trimmed of their common prefix and suffix.
 *
 * Vs[d] is the furthest x reached on each diagonal k of d edits, as an
 * Int32Array of length 2*d+1 indexed by k+d, holding x+1 (0 where the
 * diagonal is dead: no path of d edits reaches it without passing a
 * text's end). The search below is the reference's rule step for step:
 * for d = 1, 2, ... and each diagonal k, the deletion from diagonal k-1
 * reaches pvDel (its stored x+1) and the insertion from diagonal k+1
 * reaches pvIns-1; the deletion wins when it reaches at least as far,
 * and a move past either text's end is no candidate.
 */
function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  const Vs = [];
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) { x++; y++; }
  const v0 = new Int32Array(1);
  v0[0] = x + 1;
  Vs.push(v0);
  let D = -1;
  if (x < n || y < m) {
    outer: for (let d = 1; d <= n + m; d++) {
      const prev = Vs[d - 1];
      const cur = new Int32Array(2 * d + 1);
      // j = 0: k = -d, insertion only, from diagonal -d+1 (prev[0]).
      let k = -d;
      let pv = prev[0];
      if (pv !== 0 && pv + d - 2 < m) {
        let xx = pv - 1;
        let yy = xx + d;
        while (xx < n && yy < m && a[xx] === b[yy]) { xx++; yy++; }
        cur[0] = xx + 1;
        if (xx === n && yy === m) { Vs.push(cur); D = d; break outer; }
      }
      // Middle diagonals j = 1..d-1: k = 2j-d. pvDel is prev[2j-2],
      // carried over from the previous iteration's insertion read; pv is
      // prev[2j], this diagonal's insertion source.
      for (let j = 1, ci = 2; j < d; j++, ci += 2) {
        k += 2;
        const pvDel = pv;
        pv = prev[ci];
        const delValid = pvDel !== 0 && pvDel <= n;
        const insValid = pv !== 0 && pv - k - 2 < m;
        if (!delValid && !insValid) continue;
        // The deletion reaches pvDel, the insertion pv-1; the deletion
        // wins when it reaches at least as far (the reference's tie-break).
        const xx0 = delValid && (!insValid || pvDel >= pv - 1) ? pvDel : pv - 1;
        let xx = xx0;
        let yy = xx - k;
        while (xx < n && yy < m && a[xx] === b[yy]) { xx++; yy++; }
        cur[ci] = xx + 1;
        if (xx === n && yy === m) { Vs.push(cur); D = d; break outer; }
      }
      // j = d: k = d, deletion only, from diagonal d-1 (prev[2d-2],
      // carried in pv).
      k += 2;
      if (pv !== 0 && pv <= n) {
        let xx = pv;
        let yy = xx - k;
        while (xx < n && yy < m && a[xx] === b[yy]) { xx++; yy++; }
        cur[2 * d] = xx + 1;
        if (xx === n && yy === m) { Vs.push(cur); D = d; break outer; }
      }
      Vs.push(cur);
    }
    if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');
  } else {
    D = 0;
  }

  // Backtrack from (n, m): at each d the edit is decided by the same
  // rule the forward pass used on Vs[d-1], so the script is the
  // reference's own, including its tie-break; the snake between the edit
  // point and (x, y) is kept lines.
  const rev = [];
  x = n;
  y = m;
  for (let d = D; d >= 1; d--) {
    const k = x - y;
    const prev = Vs[d - 1];
    const delIdx = k + d - 2;
    const insIdx = k + d;
    const pvDel = delIdx >= 0 ? prev[delIdx] : 0;
    const pvIns = insIdx < prev.length ? prev[insIdx] : 0;
    const delValid = pvDel !== 0 && pvDel <= n;
    const insValid = pvIns !== 0 && pvIns - k - 2 < m;
    const isDel = delValid && (!insValid || pvDel >= pvIns - 1);
    if (!isDel && !insValid) throw new Error('makefun-diff: the backtrack found no predecessor');
    const xe = isDel ? pvDel : pvIns - 1;
    const ye = xe - k;
    const keep = x - xe;
    if (keep > 0) rev.push({ kind: KEEP, count: keep });
    if (isDel) { rev.push({ kind: DELETE, count: 1 }); x = xe - 1; y = ye; }
    else { rev.push({ kind: INSERT, count: 1 }); x = xe; y = ye - 1; }
  }
  if (x > 0) rev.push({ kind: KEEP, count: x });
  // Reverse and merge consecutive runs of one kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs.length > 0 ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/**
 * A line as the patch writes it: its op, the line's text, a newline, and
 * "%" on a line of its own when the line ends its text with no newline.
 * parts is the text split on "\n", idx the line's index, lastIdx the
 * split's last index (a line has a newline exactly when idx < lastIdx).
 */
function written(op, parts, idx, lastIdx) {
  return idx < lastIdx ? op + parts[idx] + '\n' : op + parts[idx] + '\n%\n';
}

/** make.fun's own patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldParts = input.old.split('\n');
  const newParts = input.new.split('\n');
  const oldLast = oldParts.length - 1;
  const newLast = newParts.length - 1;
  // A text's lines: every split part but the last, plus the last part
  // when it is not empty (a text ending in "\n" has no line after it).
  const n = oldLast + (oldParts[oldLast] !== '' ? 1 : 0);
  const m = newLast + (newParts[newLast] !== '' ? 1 : 0);
  // Intern lines to integer ids, fresh for this call alone: each split
  // part gets one content id, and a line's key is id*2+hasNewline, so two
  // lines share a key exactly when they are the same code units, their
  // "\n" (or its absence) included. No line string is ever built.
  const ids = new Map();
  const A = new Int32Array(n);
  const B = new Int32Array(m);
  let nextId = 0;
  for (let i = 0; i < n; i++) {
    const part = oldParts[i];
    let id = ids.get(part);
    if (id === undefined) { id = nextId++; ids.set(part, id); }
    A[i] = id * 2 + (i < oldLast ? 1 : 0);
  }
  for (let i = 0; i < m; i++) {
    const part = newParts[i];
    let id = ids.get(part);
    if (id === undefined) { id = nextId++; ids.set(part, id); }
    B[i] = id * 2 + (i < newLast ? 1 : 0);
  }
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(A.subarray(prefix, n - suffix), B.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', oldParts, at, oldLast));
      for (let i = 0; i < c.dels; i++) out.push(written('-', oldParts, c.o + i, oldLast));
      for (let i = 0; i < c.ins; i++) out.push(written('+', newParts, c.p + i, newLast));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', oldParts, at, oldLast));
  }
  return out.join('');
}
