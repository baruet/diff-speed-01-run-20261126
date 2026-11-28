// Fast exact drop-in for makefun-diff 1.0.0 (own implementation, no public diff code).
// Intern lines to integer ids (two maps: with/without trailing \n), prefix+suffix
// trim, forward Myers with V-arrays (exact reference tie-break: deletion wins
// ties, no edge pruning, validity caps x<=n / y<=m), backtrack to runs, then
// render the patch exactly per the reference rule.
const CONTEXT = 3;

function linesOf(text, mapNL, mapBare, parts, isNL) {
  const sp = text.split('\n');
  const last = sp.length - 1;
  const n = last + (sp[last] !== '' ? 1 : 0);
  const ids = new Int32Array(n);
  let w = 0;
  for (let i = 0; i < last; i++) {
    const p = sp[i];
    let id = mapNL.get(p);
    if (id === undefined) { id = parts.length; mapNL.set(p, id); parts.push(p); isNL.push(1); }
    ids[w++] = id;
  }
  if (sp[last] !== '') {
    const p = sp[last];
    let id = mapBare.get(p);
    if (id === undefined) { id = parts.length; mapBare.set(p, id); parts.push(p); isNL.push(0); }
    ids[w++] = id;
  }
  return ids;
}

// Forward Myers on a[0..n) vs b[0..m) (already sliced). V[d] stores x+1 at
// index k+d (0 = undefined; Int32Array is zero-filled, no fill pass needed).
// Returns {D, Vs}.
function myers(a, b, n, m) {
  const maxD = n + m;
  const Vs = new Array(maxD + 1);
  const v0 = new Int32Array(1);
  let x = 0;
  while (x < n && x < m && a[x] === b[x]) x++;
  v0[0] = x + 1;
  Vs[0] = v0;
  if (x >= n && x >= m) return { D: 0, Vs };
  for (let d = 1; d <= maxD; d++) {
    const V = new Int32Array(2 * d + 1);
    const Vp = Vs[d - 1];
    const vpl = Vp.length;
    // k = -d: insertion only (from k+1 = -d+1, index 0 in Vp)
    {
      const k = -d;
      const pv = Vp[0] - 1;
      if (pv >= 0 && pv - k <= m) {
        x = pv;
        let y = x - k;
        while (x < n && y < m && a[x] === b[y]) { x++; y++; }
        V[0] = x + 1;
        if (x >= n && y >= m) { Vs[d] = V; return { D: d, Vs }; }
      }
    }
    // middle k: both candidates, indices always in range
    for (let k = -d + 2; k <= d - 2; k += 2) {
      const delIdx = k + d - 2;
      const insIdx = k + d;
      const pvDel = Vp[delIdx] - 1;
      const pvIns = Vp[insIdx] - 1;
      let delX = -1, insX = -1;
      if (pvDel >= 0) { const c = pvDel + 1; if (c <= n) delX = c; }
      if (pvIns >= 0 && pvIns - k <= m) insX = pvIns;
      if (delX < 0 && insX < 0) continue;
      x = delX >= insX ? delX : insX;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      V[k + d] = x + 1;
      if (x >= n && y >= m) { Vs[d] = V; return { D: d, Vs }; }
    }
    // k = d: deletion only (from k-1 = d-1, last index in Vp)
    {
      const k = d;
      const pv = Vp[vpl - 1] - 1;
      if (pv >= 0) {
        const c = pv + 1;
        if (c <= n) {
          x = c;
          let y = x - k;
          while (x < n && y < m && a[x] === b[y]) { x++; y++; }
          V[2 * d] = x + 1;
          if (x >= n && y >= m) { Vs[d] = V; return { D: d, Vs }; }
        }
      }
    }
    Vs[d] = V;
  }
  throw new Error('makefun-diff: the search ended without reaching both ends');
}

// Backtrack: per-line ops (0 keep, 1 del, 2 ins) in forward order.
function backtrack(Vs, D, n, m) {
  const ops = [];
  let x = n, y = m;
  for (let d = D; d >= 1; d--) {
    const Vp = Vs[d - 1];
    const vpl = Vp.length;
    const k = x - y;
    const delIdx = k + d - 2, insIdx = k + d;
    let delX = -1, insX = -1, delPrev = -1, insPrev = -1;
    if (delIdx >= 0 && delIdx < vpl) {
      const pv = Vp[delIdx] - 1;
      if (pv >= 0) { const c = pv + 1; if (c <= n) { delX = c; delPrev = pv; } }
    }
    if (insIdx >= 0 && insIdx < vpl) {
      const pv = Vp[insIdx] - 1;
      if (pv >= 0 && pv - k <= m) { insX = pv; insPrev = pv; }
    }
    const isDel = delX >= 0 && (insX < 0 || delX >= insX);
    let px, py;
    if (isDel) { px = delX; py = delX - k; } else { px = insX; py = insX - k; }
    for (let i = x - 1; i >= px; i--) ops.push(0);
    ops.push(isDel ? 1 : 2);
    if (isDel) { x = delPrev; y = x - (k - 1); }
    else { x = insPrev; y = x - (k + 1); }
  }
  for (let i = x - 1; i >= 0; i--) ops.push(0);
  ops.reverse();
  return ops;
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const mapNL = new Map();
  const mapBare = new Map();
  const parts = [];
  const isNL = [];
  const lineStr = [];
  const lineText = (id) => {
    let s = lineStr[id];
    if (s === undefined) { s = isNL[id] ? parts[id] + '\n' : parts[id]; lineStr[id] = s; }
    return s;
  };
  const written = (op, id) => {
    const s = lineText(id);
    return isNL[id] ? op + s : op + s + '\n%\n';
  };

  const aFull = linesOf(input.old, mapNL, mapBare, parts, isNL);
  const bFull = linesOf(input.new, mapNL, mapBare, parts, isNL);
  const n = aFull.length, m = bFull.length;
  let prefix = 0;
  while (prefix < n && prefix < m && aFull[prefix] === bFull[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aFull[n - 1 - suffix] === bFull[m - 1 - suffix]) suffix++;
  const mn = n - prefix - suffix, mm = m - prefix - suffix;
  const a = mn === n ? aFull : aFull.subarray(prefix, n - suffix);
  const b = mm === m ? bFull : bFull.subarray(prefix, m - suffix);
  const { D, Vs } = myers(a, b, mn, mm);
  const ops = backtrack(Vs, D, mn, mm);

  const runs = [];
  const pushRun = (kind, count) => {
    if (count <= 0) return;
    const lastR = runs[runs.length - 1];
    if (lastR && lastR.kind === kind) lastR.count += count;
    else runs.push({ kind, count });
  };
  pushRun(0, prefix);
  {
    let cur = -1, cnt = 0;
    for (let i = 0; i < ops.length; i++) {
      if (ops[i] === cur) cnt++;
      else { pushRun(cur, cnt); cur = ops[i]; cnt = 1; }
    }
    pushRun(cur, cnt);
  }
  pushRun(0, suffix);

  const changes = [];
  let o = 0, p = 0, deleted = 0, inserted = 0;
  for (const r of runs) {
    if (r.kind === 0) { o += r.count; p += r.count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === 1) { c.dels += r.count; o += r.count; deleted += r.count; }
    else { c.ins += r.count; p += r.count; inserted += r.count; }
  }
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h && h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const lastH = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (lastH.o + lastH.dels));
    const oldEnd = lastH.o + lastH.dels + after;
    const newEnd = lastH.p + lastH.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aFull[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aFull[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bFull[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aFull[at]));
  }
  return out.join('');
}
