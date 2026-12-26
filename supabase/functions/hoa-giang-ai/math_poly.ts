// Math Engine – đa thức một biến, phân thức hữu tỉ, nghiệm hữu tỉ, phân tích nhân tử, nghiệm thực gần đúng.
import {
  MathError, R, ZERO, ONE, radd, rsub, rmul, rdiv, rneg, rzero, req, rint, rsign, rnum, rcmp, gcdB, rstr, atomOf, babs,
  type Rat, type Sum, sConst, sAdd, sMul, sPow, sVar, sScale, sZero, printSum, sConstVal, sIsZero,
} from "./math_core.ts";

export type P = Rat[]; // hệ số từ bậc 0 lên cao
export const ptrim = (p: P): P => { const q = p.slice(); while (q.length && rzero(q[q.length - 1])) q.pop(); return q; };
export const pdeg = (p: P) => ptrim(p).length - 1;
export const pconst = (c: Rat): P => (rzero(c) ? [] : [c]);
export const padd = (a: P, b: P): P => { const n = Math.max(a.length, b.length); const r: P = []; for (let i = 0; i < n; i++) r.push(radd(a[i] ?? ZERO, b[i] ?? ZERO)); return ptrim(r); };
export const pneg = (a: P): P => a.map(rneg);
export const psub = (a: P, b: P): P => padd(a, pneg(b));
export function pmul(a: P, b: P): P {
  if (!a.length || !b.length) return [];
  if (a.length * b.length > 250000) throw new MathError("Đa thức quá lớn");
  const r: P = Array.from({ length: a.length + b.length - 1 }, () => ZERO);
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) r[i + j] = radd(r[i + j], rmul(a[i], b[j]));
  return ptrim(r);
}
export const pscale = (a: P, c: Rat): P => ptrim(a.map((x) => rmul(x, c)));
export function pdivmod(a: P, b: P): { q: P; r: P } {
  const B = ptrim(b); if (!B.length) throw new MathError("Chia cho đa thức 0");
  let r = ptrim(a); const q: P = Array.from({ length: Math.max(0, r.length - B.length + 1) }, () => ZERO);
  while (r.length >= B.length && r.length) {
    const k = r.length - B.length; const c = rdiv(r[r.length - 1], B[B.length - 1]); q[k] = c;
    r = psub(r, pscale(Array.from({ length: k }, () => ZERO).concat(B), c));
  }
  return { q: ptrim(q), r: ptrim(r) };
}
export function pmonic(a: P): P { const t = ptrim(a); if (!t.length) return t; const l = t[t.length - 1]; return t.map((x) => rdiv(x, l)); }
export function pgcd(a: P, b: P): P { let x = ptrim(a), y = ptrim(b); while (y.length) { const r = pdivmod(x, y).r; x = y; y = r; } return pmonic(x); }
export const pderiv = (a: P): P => ptrim(a.slice(1).map((c, i) => rmul(c, R(i + 1))));
export function peval(a: P, x: Rat): Rat { let r = ZERO; for (let i = a.length - 1; i >= 0; i--) r = radd(rmul(r, x), a[i]); return r; }
export function pevalNum(a: P, x: number): number { let r = 0; for (let i = a.length - 1; i >= 0; i--) r = r * x + rnum(a[i]); return r; }
export function ppow(a: P, k: number): P { let r: P = [ONE]; for (let i = 0; i < k; i++) r = pmul(r, a); return r; }
// bội của nghiệm a trong p
export function rootMult(p: P, a: Rat): number { let m = 0, cur = ptrim(p); while (cur.length) { const { q, r } = pdivmod(cur, [rneg(a), ONE]); if (r.length) break; cur = q; m++; if (m > 200) break; } return m; }
// làm nguyên: nhân mẫu chung, chia nội dung -> đa thức nguyên bản, dấu hệ số cao > 0
export function primitive(p: P): { cont: Rat; p: P } {
  const t = ptrim(p); if (!t.length) return { cont: ZERO, p: t };
  let l = 1n; for (const c of t) l = (l * c.d) / gcdB(l, c.d);
  const ints = t.map((c) => c.n * (l / c.d)); let g = 0n; for (const i of ints) g = gcdB(g, i);
  let sign = ints[ints.length - 1] < 0n ? -1n : 1n;
  return { cont: R(sign * g, l), p: ints.map((i) => R((sign * i) / g)) };
}
export function pstr(p: P, v = "x"): string { return printSum(pToSum(p, v)); }
export function pToSum(p: P, v = "x"): Sum { let s = sZero(); const X = sVar(v); let pw: Sum = sConst(ONE); for (let i = 0; i < p.length; i++) { s = sAdd(s, sScale(pw, p[i])); pw = sMul(pw, X); } return s; }

// ---- phân thức ----
export type RF = { n: P; d: P };
export function rfReduce(f: RF): RF {
  if (!ptrim(f.d).length) throw new MathError("Mẫu bằng 0");
  if (!ptrim(f.n).length) return { n: [], d: [ONE] };
  const g = pgcd(f.n, f.d); let n = f.n, d = f.d;
  if (g.length > 1) { n = pdivmod(n, g).q; d = pdivmod(d, g).q; }
  const l = d[d.length - 1]; return { n: pscale(n, rdiv(ONE, l)), d: pscale(d, rdiv(ONE, l)) };
}
const rfAdd = (a: RF, b: RF): RF => rfReduce({ n: padd(pmul(a.n, b.d), pmul(b.n, a.d)), d: pmul(a.d, b.d) });
const rfMul = (a: RF, b: RF): RF => rfReduce({ n: pmul(a.n, b.n), d: pmul(a.d, b.d) });
// chuyển dạng chuẩn -> phân thức theo biến v; null nếu không phải phân thức hữu tỉ của v
export function sumToPoly(s: Sum, v: string): P | null {
  const f = sumToRF(s, v); if (!f) return null; const r = rfReduce(f); return r.d.length === 1 ? pscale(r.n, rdiv(ONE, r.d[0])) : null;
}
export function sumToRF(s: Sum, v: string): RF | null {
  let acc: RF = { n: [], d: [ONE] };
  for (const t of s.values()) {
    let f: RF = { n: [t.c], d: [ONE] };
    for (const [k, e] of Object.entries(t.m)) {
      if (!rint(e)) return null;
      const a = atomOf(k); const ex = Number(e.n); if (Math.abs(ex) > 60) return null;
      let base: RF;
      if (a.k === "var") { if (a.n !== v) return null; base = { n: [ZERO, ONE], d: [ONE] }; }
      else if (a.k === "sp") { const bp = sumToRF(a.x, v); if (!bp) return null; base = bp; }
      else return null;
      const pos = Math.abs(ex); let pn: P = [ONE], pd: P = [ONE];
      for (let i = 0; i < pos; i++) { pn = pmul(pn, base.n); pd = pmul(pd, base.d); }
      f = rfMul(f, ex >= 0 ? { n: pn, d: pd } : { n: pd, d: pn });
    }
    acc = rfAdd(acc, f);
  }
  return acc;
}

// ---- nghiệm hữu tỉ & phân tích nhân tử ----
function divisors(n: bigint): bigint[] {
  n = babs(n); if (n === 0n) return []; if (n > 10n ** 12n) throw new MathError("Hệ số quá lớn để tìm nghiệm hữu tỉ");
  const ds: bigint[] = [];
  for (let i = 1n; i * i <= n; i++) if (n % i === 0n) { ds.push(i); if (i * i !== n) ds.push(n / i); }
  return ds;
}
export function rationalRoots(p: P): { roots: { r: Rat; m: number }[]; rest: P } {
  let { p: q } = primitive(p); const roots: { r: Rat; m: number }[] = [];
  // nghiệm 0
  let z = 0; while (q.length > 1 && rzero(q[0])) { q = q.slice(1); z++; }
  if (z) roots.push({ r: ZERO, m: z });
  if (q.length > 1) {
    const a0 = q[0].n, an = q[q.length - 1].n;
    const nums = divisors(a0), dens = divisors(an); const seen = new Set<string>();
    for (const pn of nums) for (const qd of dens) for (const sg of [1n, -1n]) {
      const cand = R(sg * pn, qd); const key = rstr(cand); if (seen.has(key)) continue; seen.add(key);
      if (q.length > 1 && rzero(peval(q, cand))) { const m = rootMult(q, cand); roots.push({ r: cand, m }); for (let i = 0; i < m; i++) q = pdivmod(q, [rneg(cand), ONE]).q; }
    }
  }
  roots.sort((x, y) => rcmp(x.r, y.r));
  return { roots, rest: ptrim(q) };
}
export type Factored = { cont: Rat; factors: { p: P; m: number }[] };
export function factorPoly(p: P): Factored {
  const t = ptrim(p); if (!t.length) return { cont: ZERO, factors: [] };
  const { cont, p: prim } = primitive(t); const { roots, rest } = rationalRoots(prim);
  const factors: { p: P; m: number }[] = roots.map(({ r, m }) => ({ p: primitive([rneg(r), ONE]).p, m }));
  let c = cont;
  for (const { r, m } of roots) { const lin = primitive([rneg(r), ONE]); for (let i = 0; i < m; i++) c = rmul(c, lin.cont); }
  // rest có thể mang hằng số (phần dư sau chia)
  const pr = primitive(rest); c = rmul(c, pr.cont);
  if (pr.p.length > 1) factors.push({ p: pr.p, m: 1 });
  return { cont: c, factors };
}
export function factoredStr(f: Factored, v = "x"): string {
  const parts = f.factors.map(({ p, m }) => { const s = pstr(p, v); const base = /[+\-]| /.test(s.replace(/^-/, "")) ? `(${s})` : s; return m === 1 ? base : `${base}^${m}`; });
  const c = f.cont; const cs = req(c, ONE) ? "" : req(c, R(-1)) ? "-" : rint(c) ? c.n.toString() : `(${rstr(c)})`;
  if (!parts.length) return rstr(c);
  return cs + parts.join("");
}

// ---- nghiệm thực gần đúng (cô lập bằng đạo hàm + chia đôi) ----
function cauchyBound(p: P): number { const t = ptrim(p); const l = rnum(t[t.length - 1]); let m = 0; for (let i = 0; i < t.length - 1; i++) m = Math.max(m, Math.abs(rnum(t[i]) / l)); return 1 + m; }
export function realRootsApprox(p: P): number[] {
  const t = ptrim(p); if (t.length <= 1) return [];
  if (t.length === 2) return [-rnum(t[0]) / rnum(t[1])];
  const B = cauchyBound(t); const crit = realRootsApprox(pderiv(t)).filter((x) => Math.abs(x) <= B).sort((a, b) => a - b);
  const pts = [-B, ...crit, B]; const out: number[] = [];
  const f = (x: number) => pevalNum(t, x);
  for (let i = 0; i < pts.length - 1; i++) {
    let lo = pts[i], hi = pts[i + 1]; let fl = f(lo), fh = f(hi);
    if (Math.abs(fl) < 1e-12) { out.push(lo); continue; }
    if (fl * fh > 0) continue;
    for (let it = 0; it < 200; it++) { const mid = (lo + hi) / 2; const fm = f(mid); if (fl * fm <= 0) { hi = mid; fh = fm; } else { lo = mid; fl = fm; } }
    out.push((lo + hi) / 2);
  }
  if (crit.length) for (const c of crit) if (Math.abs(f(c)) < 1e-9 * (1 + Math.abs(c))) out.push(c); // nghiệm kép
  out.sort((a, b) => a - b);
  return out.filter((x, i) => i === 0 || Math.abs(x - out[i - 1]) > 1e-7);
}
export { sConstVal, sIsZero, sPow, rsub, rsign };
