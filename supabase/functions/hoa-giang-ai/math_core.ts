// Math Engine – LÕI: số hữu tỉ chính xác (BigInt), phân tích biểu thức, dạng chuẩn (tổng các đơn thức), in ra, tính số.
// Không dùng eval, không thư viện ngoài. Chạy được trên Deno (Edge Function) và Node.
export class MathError extends Error {
  constructor(m: string) { super(m); this.name = "MathError"; }
}

// ---------- Số hữu tỉ ----------
export type Rat = { n: bigint; d: bigint };
const LIM = 10n ** 60n;
const babs = (a: bigint) => (a < 0n ? -a : a);
export function gcdB(a: bigint, b: bigint): bigint { a = babs(a); b = babs(b); while (b) { const t = a % b; a = b; b = t; } return a; }
export function R(n: bigint | number, d: bigint | number = 1n): Rat {
  let N = BigInt(n), D = BigInt(d);
  if (D === 0n) throw new MathError("Chia cho 0");
  if (D < 0n) { N = -N; D = -D; }
  const g = gcdB(N, D) || 1n; N /= g; D /= g;
  if (babs(N) > LIM || D > LIM) throw new MathError("Số quá lớn");
  return { n: N, d: D };
}
export const ZERO = R(0), ONE = R(1);
export const radd = (a: Rat, b: Rat) => R(a.n * b.d + b.n * a.d, a.d * b.d);
export const rsub = (a: Rat, b: Rat) => R(a.n * b.d - b.n * a.d, a.d * b.d);
export const rmul = (a: Rat, b: Rat) => R(a.n * b.n, a.d * b.d);
export const rdiv = (a: Rat, b: Rat) => { if (b.n === 0n) throw new MathError("Chia cho 0"); return R(a.n * b.d, a.d * b.n); };
export const rneg = (a: Rat) => R(-a.n, a.d);
export const rinv = (a: Rat) => rdiv(ONE, a);
export const rcmp = (a: Rat, b: Rat) => { const x = a.n * b.d, y = b.n * a.d; return x < y ? -1 : x > y ? 1 : 0; };
export const req = (a: Rat, b: Rat) => a.n === b.n && a.d === b.d;
export const rzero = (a: Rat) => a.n === 0n;
export const rint = (a: Rat) => a.d === 1n;
export const rsign = (a: Rat) => (a.n < 0n ? -1 : a.n > 0n ? 1 : 0);
export function rnum(a: Rat): number {
  const s = babs(a.n).toString().length, t = a.d.toString().length;
  if (s < 300 && t < 300) return Number(a.n) / Number(a.d);
  return Number(a.n * 10n ** 20n / a.d) / 1e20;
}
export function rpowi(a: Rat, k: bigint): Rat {
  if (k === 0n) return ONE;
  if (k < 0n) return rpowi(rinv(a), -k);
  if (k > 400n) throw new MathError("Số mũ quá lớn");
  let r = ONE; for (let i = 0n; i < k; i++) r = rmul(r, a);
  return r;
}
export function rfloor(a: Rat): bigint { let q = a.n / a.d; if (a.n < 0n && a.n % a.d !== 0n) q -= 1n; return q; }
export const rstr = (a: Rat) => (a.d === 1n ? a.n.toString() : `${a.n}/${a.d}`);
function isqrtB(n: bigint): bigint { if (n < 2n) return n; let x = BigInt(Math.floor(Math.sqrt(Number(n)))); while (x * x > n) x--; while ((x + 1n) * (x + 1n) <= n) x++; return x; }
// căn bậc q nguyên (nếu chính phương q-lũy thừa) – null nếu không
function irootExact(n: bigint, q: number): bigint | null {
  if (n < 0n) return null; if (n < 2n) return n;
  let lo = 1n, hi = 1n; while (hi ** BigInt(q) <= n) hi *= 2n;
  while (lo < hi) { const mid = (lo + hi + 1n) / 2n; if (mid ** BigInt(q) <= n) lo = mid; else hi = mid - 1n; }
  return lo ** BigInt(q) === n ? lo : null;
}
export function factorInt(n: bigint): Map<bigint, number> {
  const out = new Map<bigint, number>(); n = babs(n);
  if (n > 10n ** 14n) throw new MathError("Số quá lớn để phân tích ra thừa số nguyên tố");
  for (let p = 2n; p * p <= n; p += p === 2n ? 1n : 2n) { while (n % p === 0n) { out.set(p, (out.get(p) ?? 0) + 1); n /= p; } }
  if (n > 1n) out.set(n, (out.get(n) ?? 0) + 1);
  return out;
}

// ---------- Cây biểu thức ----------
export type Node =
  | { t: "num"; v: Rat }
  | { t: "sym"; n: string }
  | { t: "add"; a: Node[] }
  | { t: "mul"; a: Node[] }
  | { t: "pow"; b: Node; e: Node }
  | { t: "fn"; f: string; x: Node };
export const num = (v: Rat | number): Node => ({ t: "num", v: typeof v === "number" ? R(v) : v });
export const sym = (n: string): Node => ({ t: "sym", n });
export const add = (...a: Node[]): Node => ({ t: "add", a });
export const mul = (...a: Node[]): Node => ({ t: "mul", a });
export const pw = (b: Node, e: Node): Node => ({ t: "pow", b, e });
export const fn = (f: string, x: Node): Node => ({ t: "fn", f, x });
export const neg = (x: Node): Node => mul(num(-1), x);
export const sub = (a: Node, b: Node): Node => add(a, neg(b));
export const div = (a: Node, b: Node): Node => mul(a, pw(b, num(-1)));

const FUNCS = ["arcsin", "arccos", "arctan", "asin", "acos", "atan", "sqrt", "cbrt", "sin", "cos", "tan", "cot", "ln", "log", "exp", "abs"];
const FN_NORM: Record<string, string> = { arcsin: "asin", arccos: "acos", arctan: "atan" };
const FN_OK = new Set(["sin", "cos", "tan", "cot", "ln", "exp", "abs", "asin", "acos", "atan", "sqrt", "cbrt", "log"]);

type Tok = { k: "num" | "id" | "fn" | "op"; s: string };
export function normalizeInput(s: string): string {
  return s.replace(/[−–—]/g, "-").replace(/[×·⋅]/g, "*").replace(/÷/g, "/").replace(/π/g, "pi").replace(/√/g, "sqrt")
    .replace(/²/g, "^2").replace(/³/g, "^3").replace(/\*\*/g, "^").replace(/(\d),(\d)/g, "$1.$2").replace(/\s+/g, " ").trim();
}
function tokenize(src: string): Tok[] {
  const s = normalizeInput(src);
  if (!s) throw new MathError("Biểu thức trống");
  if (s.length > 300) throw new MathError("Biểu thức quá dài (tối đa 300 ký tự)");
  const out: Tok[] = []; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === " ") { i++; continue; }
    if (/[0-9.]/.test(c)) { let j = i; while (j < s.length && /[0-9.]/.test(s[j])) j++; const t = s.slice(i, j); if (!/^\d+(\.\d+)?$|^\.\d+$/.test(t)) throw new MathError(`Số không hợp lệ: ${t}`); out.push({ k: "num", s: t }); i = j; continue; }
    if (/[a-zA-Z]/.test(c)) {
      const rest = s.slice(i).toLowerCase();
      const f = FUNCS.find((x) => rest.startsWith(x));
      if (f) { out.push({ k: "fn", s: FN_NORM[f] ?? f }); i += f.length; continue; }
      if (rest.startsWith("pi")) { out.push({ k: "id", s: "pi" }); i += 2; continue; }
      out.push({ k: "id", s: c === "E" ? "e" : c.toLowerCase() === c ? c : c.toLowerCase() }); i++; continue;
    }
    if ("+-*/^(),".includes(c)) { out.push({ k: "op", s: c }); i++; continue; }
    throw new MathError(`Ký tự không hợp lệ: "${c}"`);
  }
  return out;
}
export function parse(src: string): Node {
  const T = tokenize(src); let p = 0; let depth = 0;
  const peek = () => T[p];
  const isOp = (s: string) => T[p]?.k === "op" && T[p].s === s;
  const eat = (s: string) => { if (!isOp(s)) throw new MathError(`Thiếu "${s}" trong biểu thức`); p++; };
  function expr(): Node {
    if (++depth > 40) throw new MathError("Biểu thức lồng quá sâu");
    const terms: Node[] = [term()];
    while (isOp("+") || isOp("-")) { const o = T[p++].s; const t = term(); terms.push(o === "-" ? neg(t) : t); }
    depth--; return terms.length === 1 ? terms[0] : add(...terms);
  }
  function startsPrimary(): boolean { const t = peek(); return !!t && (t.k === "id" || t.k === "fn" || (t.k === "op" && t.s === "(")); }
  function term(): Node {
    let left = unary();
    for (;;) {
      if (isOp("*")) { p++; left = mul(left, unary()); }
      else if (isOp("/")) { p++; left = div(left, unary()); }
      else if (startsPrimary()) { left = mul(left, unary()); }
      else break;
    }
    return left;
  }
  function unary(): Node {
    if (isOp("-")) { p++; return neg(unary()); }
    if (isOp("+")) { p++; return unary(); }
    return power();
  }
  function power(): Node {
    const b = primary();
    if (isOp("^")) { p++; const e = isOp("-") ? (p++, neg(powerOperand())) : powerOperand(); return pw(b, e); }
    return b;
  }
  function powerOperand(): Node { // số mũ kết hợp phải
    if (isOp("-")) { p++; return neg(powerOperand()); }
    return power();
  }
  function primary(): Node {
    const t = T[p];
    if (!t) throw new MathError("Biểu thức chưa đầy đủ");
    if (t.k === "num") { p++; return num(decToRat(t.s)); }
    if (t.k === "id") { p++; return sym(t.s); }
    if (t.k === "fn") {
      p++; let pre: Node | null = null;
      if (isOp("^")) { p++; pre = powerOperand(); } // sin^2(x)
      let arg: Node;
      if (isOp("(")) { p++; arg = expr(); eat(")"); }
      else { const q = T[p]; if (q && (q.k === "id" || q.k === "num")) { arg = primary(); } else throw new MathError(`Hàm ${t.s} cần có dấu ngoặc: ${t.s}(...)`); }
      const f = mkFn(t.s, arg);
      return pre ? pw(f, pre) : f;
    }
    if (isOp("(")) { p++; const e = expr(); eat(")"); return e; }
    throw new MathError(`Không hiểu "${t.s}"`);
  }
  const r = expr();
  if (p < T.length) throw new MathError(`Thừa ký hiệu "${T[p].s}"`);
  return r;
}
function mkFn(name: string, arg: Node): Node {
  if (!FN_OK.has(name)) throw new MathError(`Hàm không hỗ trợ: ${name}`);
  if (name === "sqrt") return pw(arg, num(R(1, 2)));
  if (name === "cbrt") return pw(arg, num(R(1, 3)));
  if (name === "log") return div(fn("ln", arg), fn("ln", num(10)));
  return fn(name, arg);
}
export function decToRat(s: string): Rat {
  const [a, b = ""] = s.split(".");
  return R(BigInt((a || "0") + b), 10n ** BigInt(b.length));
}

// ---------- Dạng chuẩn: tổng các đơn thức ----------
export type Mono = Record<string, Rat>;
export type Term = { c: Rat; m: Mono };
export type Sum = Map<string, Term>;
export type Atom =
  | { k: "var"; n: string }
  | { k: "const"; n: string }
  | { k: "prime"; p: bigint }
  | { k: "fn"; f: string; x: Sum }
  | { k: "sp"; x: Sum };
const ATOMS = new Map<string, Atom>();
export function resetAtoms() { if (ATOMS.size > 5000) ATOMS.clear(); }
const monoKey = (m: Mono) => Object.keys(m).sort().map((k) => `${k}^${rstr(m[k])}`).join("*");
export function sumKey(s: Sum): string {
  return [...s.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, t]) => `${rstr(t.c)}*${k}`).join("+") || "0";
}
function atomKey(a: Atom): string {
  switch (a.k) {
    case "var": return a.n;
    case "const": return a.n;
    case "prime": return `#${a.p}`;
    case "fn": return `${a.f}(${sumKey(a.x)})`;
    case "sp": return `[${sumKey(a.x)}]`;
  }
}
function reg(a: Atom): string { const k = atomKey(a); if (!ATOMS.has(k)) ATOMS.set(k, a); return k; }
export const atomOf = (k: string): Atom => { const a = ATOMS.get(k); if (!a) throw new MathError("Nội bộ: atom lạ " + k); return a; };

export const sZero = (): Sum => new Map();
export const sConst = (c: Rat): Sum => { const s = sZero(); if (!rzero(c)) s.set("", { c, m: {} }); return s; };
export const sVar = (n: string): Sum => { const s = sZero(); const k = reg({ k: "var", n }); s.set(monoKey({ [k]: ONE }), { c: ONE, m: { [k]: ONE } }); return s; };
function sAtom(a: Atom, e: Rat = ONE): Sum { const k = reg(a); const s = sZero(); s.set(monoKey({ [k]: e }), { c: ONE, m: { [k]: e } }); return s; }
export const sIsZero = (s: Sum) => s.size === 0;
export function sConstVal(s: Sum): Rat | null { if (s.size === 0) return ZERO; if (s.size === 1 && s.has("")) return s.get("")!.c; return null; }
function putTerm(s: Sum, c: Rat, m: Mono) {
  if (rzero(c)) return;
  const k = monoKey(m); const ex = s.get(k);
  if (ex) { const nc = radd(ex.c, c); if (rzero(nc)) s.delete(k); else s.set(k, { c: nc, m: ex.m }); } else s.set(k, { c, m });
}
// chuẩn hóa số mũ của các số nguyên tố: phần nguyên đưa vào hệ số
function normMono(c: Rat, m: Mono): { c: Rat; m: Mono } {
  const out: Mono = {};
  for (const [k, e] of Object.entries(m)) {
    if (rzero(e)) continue;
    const a = atomOf(k);
    if (a.k === "prime") {
      const fl = rfloor(e); const fr = rsub(e, R(fl));
      if (fl !== 0n) c = rmul(c, rpowi(R(a.p), fl));
      if (!rzero(fr)) out[k] = fr;
    } else out[k] = e;
  }
  // gộp exp(a)·exp(b) = exp(a+b), exp(a)^k = exp(k·a)
  const expKeys = Object.keys(out).filter((k) => { const a = atomOf(k); return a.k === "fn" && a.f === "exp"; });
  if (expKeys.length > 1 || (expKeys.length === 1 && !req(out[expKeys[0]], ONE))) {
    let arg = sZero();
    for (const k of expKeys) { const a = atomOf(k); if (a.k === "fn") arg = sAdd(arg, sScale(a.x, out[k])); delete out[k]; }
    if (!sIsZero(arg)) { const nk = reg({ k: "fn", f: "exp", x: arg }); out[nk] = ONE; }
  }
  return { c, m: out };
}
export function sAdd(a: Sum, b: Sum): Sum { const r = sZero(); for (const t of a.values()) putTerm(r, t.c, t.m); for (const t of b.values()) putTerm(r, t.c, t.m); return r; }
export const sNeg = (a: Sum): Sum => { const r = sZero(); for (const t of a.values()) putTerm(r, rneg(t.c), t.m); return r; };
export const sScale = (a: Sum, c: Rat): Sum => { const r = sZero(); for (const t of a.values()) putTerm(r, rmul(t.c, c), t.m); return r; };
const MAXT = 3000;
export function sMul(a: Sum, b: Sum): Sum {
  const r = sZero();
  if (a.size * b.size > 400000) throw new MathError("Biểu thức quá lớn để khai triển");
  for (const x of a.values()) for (const y of b.values()) {
    const m: Mono = { ...x.m };
    for (const [k, e] of Object.entries(y.m)) { const ne = m[k] ? radd(m[k], e) : e; if (rzero(ne)) delete m[k]; else m[k] = ne; }
    const n = normMono(rmul(x.c, y.c), m);
    // atom [S] có số mũ nguyên dương >= 1: khai triển lại
    let expanded: Sum | null = null;
    for (const [k, e] of Object.entries(n.m)) {
      const at = atomOf(k);
      if (at.k === "sp" && rcmp(e, ONE) >= 0) {
        const fl = rfloor(e); const rest: Mono = { ...n.m }; const fr = rsub(e, R(fl));
        if (rzero(fr)) delete rest[k]; else rest[k] = fr;
        const base: Sum = sZero(); putTerm(base, n.c, rest);
        expanded = sMul(base, sPow(at.x, R(fl))); break;
      }
    }
    if (expanded) { for (const t of expanded.values()) putTerm(r, t.c, t.m); } else putTerm(r, n.c, n.m);
    if (r.size > MAXT) throw new MathError("Biểu thức quá lớn để khai triển");
  }
  return r;
}
function ratPow(c: Rat, p: Rat): { c: Rat; m: Mono } {
  // c^p với c hữu tỉ khác 0, p hữu tỉ
  if (rint(p)) return { c: rpowi(c, p.n), m: {} };
  const q = Number(p.d);
  if (c.n < 0n && q % 2 === 0) throw new MathError("Căn bậc chẵn của số âm: không xác định trong số thực");
  const sg = c.n < 0n ? -1n : 1n;
  const m: Mono = {}; let coef = R(1);
  const addPrimes = (x: bigint, sign: bigint) => {
    for (const [pr, ex] of factorInt(x)) {
      const k = reg({ k: "prime", p: pr });
      const e = rmul(R(sign * BigInt(ex)), p);
      m[k] = m[k] ? radd(m[k], e) : e;
    }
  };
  addPrimes(babs(c.n), 1n); addPrimes(c.d, -1n);
  if (sg < 0n) coef = rmul(coef, rpowi(R(-1), p.n)); // q lẻ: (-1)^p.n
  const n = normMono(coef, m);
  return n;
}
export function sPow(s: Sum, p: Rat): Sum {
  if (rzero(p)) return sConst(ONE);
  if (s.size === 0) { if (rsign(p) > 0) return sZero(); throw new MathError("Chia cho 0"); }
  if (s.size === 1) {
    const t = [...s.values()][0]; const rp = ratPow(t.c, p);
    const m: Mono = { ...rp.m };
    for (const [k, e] of Object.entries(t.m)) { const ne = rmul(e, p); m[k] = m[k] ? radd(m[k], ne) : ne; }
    const n = normMono(rp.c, m); const r = sZero();
    // nếu có atom [S] với số mũ ≥ 1 sau khi nhân, sMul sẽ lo khi cần; ở đây dựng qua sMul để chuẩn hóa
    putTerm(r, n.c, n.m);
    const [only] = [...r.values()];
    if (only) { let needs = false; for (const [k, e] of Object.entries(only.m)) { const at = atomOf(k); if (at.k === "sp" && rcmp(e, ONE) >= 0) needs = true; } if (needs) return sMul(sConst(ONE), r); }
    return r;
  }
  if (rint(p)) {
    if (p.n > 0n) {
      if (p.n > 60n) throw new MathError("Số mũ quá lớn để khai triển");
      let r = sConst(ONE); for (let i = 0n; i < p.n; i++) r = sMul(r, s); return r;
    }
    return sAtom({ k: "sp", x: s }, p);
  }
  return sAtom({ k: "sp", x: s }, p);
}

// --- hàm số trên dạng chuẩn ---
const sqrtS = (n: number): Sum => sPow(sConst(R(n)), R(1, 2));
function trigTable(f: string, degrees: number): Sum | null {
  const d = ((degrees % 360) + 360) % 360;
  const sinOf = (deg: number): Sum | null => {
    const q = ((deg % 360) + 360) % 360; const sg = q >= 180 ? -1 : 1; const a = q % 180; const b = a > 90 ? 180 - a : a;
    let v: Sum | null;
    switch (b) { case 0: v = sZero(); break; case 30: v = sConst(R(1, 2)); break; case 45: v = sScale(sqrtS(2), R(1, 2)); break; case 60: v = sScale(sqrtS(3), R(1, 2)); break; case 90: v = sConst(ONE); break; default: return null; }
    return sg < 0 ? sNeg(v) : v;
  };
  if (f === "sin") return sinOf(d);
  if (f === "cos") return sinOf(d + 90);
  const sn = sinOf(d), cs = sinOf(d + 90);
  if (!sn || !cs) return null;
  if (f === "tan") { if (sIsZero(cs)) throw new MathError("tan không xác định tại góc này"); return sMul(sn, sPow(cs, R(-1))); }
  if (f === "cot") { if (sIsZero(sn)) throw new MathError("cot không xác định tại góc này"); return sMul(cs, sPow(sn, R(-1))); }
  return null;
}
const PI_K = (): string => reg({ k: "const", n: "pi" });
export const sPi = (): Sum => sAtom({ k: "const", n: "pi" });
function asPiMultiple(s: Sum): Rat | null { // s = r*pi ?
  if (s.size === 0) return ZERO; if (s.size !== 1) return null;
  const t = [...s.values()][0]; const ks = Object.keys(t.m);
  if (ks.length === 1 && ks[0] === PI_K() && req(t.m[ks[0]], ONE)) return t.c; return null;
}
function leadNeg(s: Sum): boolean { const keys = [...s.keys()].sort(); return s.get(keys[0])!.c.n < 0n; }
export function fnSum(f: string, x: Sum): Sum {
  const cv = sConstVal(x);
  switch (f) {
    case "exp": {
      if (cv && rzero(cv)) return sConst(ONE);
      if (x.size === 1) { const t = [...x.values()][0]; const ks = Object.keys(t.m); if (ks.length === 1 && req(t.c, ONE) && req(t.m[ks[0]], ONE)) { const a = atomOf(ks[0]); if (a.k === "fn" && a.f === "ln") return a.x; } }
      return sAtom({ k: "fn", f, x });
    }
    case "ln": {
      if (cv) { if (rsign(cv) <= 0) throw new MathError("ln của số không dương: không xác định"); if (req(cv, ONE)) return sZero(); }
      if (x.size === 1) { const t = [...x.values()][0]; const ks = Object.keys(t.m); if (ks.length === 1 && req(t.c, ONE) && req(t.m[ks[0]], ONE)) { const a = atomOf(ks[0]); if (a.k === "fn" && a.f === "exp") return a.x; } }
      return sAtom({ k: "fn", f, x });
    }
    case "abs": {
      if (cv) return sConst(R(babs(cv.n), cv.d));
      return sAtom({ k: "fn", f, x });
    }
    case "sin": case "cos": case "tan": case "cot": {
      const pm = asPiMultiple(x);
      if (pm) { const deg = rmul(pm, R(180)); if (rint(deg) && deg.n < 100000n && deg.n > -100000n) { const v = trigTable(f, Number(deg.n)); if (v) return v; } }
      if (cv && !rzero(cv)) return sAtom({ k: "fn", f, x });
      if (x.size > 0 && leadNeg(x) && f !== "cos") return sNeg(fnSum(f, sNeg(x)));
      if (x.size > 0 && leadNeg(x) && f === "cos") return fnSum(f, sNeg(x));
      return sAtom({ k: "fn", f, x });
    }
    case "asin": case "atan": case "acos": {
      if (cv) {
        if (rzero(cv)) return f === "acos" ? sScale(sPi(), R(1, 2)) : sZero();
        if (req(cv, ONE)) return f === "asin" ? sScale(sPi(), R(1, 2)) : f === "atan" ? sScale(sPi(), R(1, 4)) : sZero();
      }
      if (x.size > 0 && leadNeg(x) && f !== "acos") return sNeg(fnSum(f, sNeg(x)));
      return sAtom({ k: "fn", f, x });
    }
  }
  throw new MathError(`Hàm không hỗ trợ: ${f}`);
}
export function toSum(n: Node): Sum {
  switch (n.t) {
    case "num": return sConst(n.v);
    case "sym": return n.n === "e" ? fnSum("exp", sConst(ONE)) : n.n === "pi" ? sPi() : sVar(n.n);
    case "add": { let r = sZero(); for (const x of n.a) r = sAdd(r, toSum(x)); return r; }
    case "mul": { let r = sConst(ONE); for (const x of n.a) r = sMul(r, toSum(x)); return r; }
    case "pow": {
      const e = toSum(n.e); const ev = sConstVal(e);
      if (ev) return sPow(toSum(n.b), ev);
      if (n.b.t === "sym" && n.b.n === "e") return fnSum("exp", e);
      const b = toSum(n.b);
      const cb = sConstVal(b);
      if (cb && rsign(cb) <= 0) throw new MathError("Cơ số không dương với số mũ biến thiên: không hỗ trợ");
      return fnSum("exp", sMul(e, fnSum("ln", b)));
    }
    case "fn": return fnSum(n.f, toSum(n.x));
  }
}
export function sSubst(s: Sum, v: string, val: Sum): Sum {
  let r = sZero();
  for (const t of s.values()) {
    let acc = sConst(t.c);
    for (const [k, e] of Object.entries(t.m)) {
      const a = atomOf(k); let base: Sum;
      switch (a.k) {
        case "var": base = a.n === v ? val : sAtom(a); break;
        case "const": case "prime": base = sAtom(a); break;
        case "fn": base = fnSum(a.f, sSubst(a.x, v, val)); break;
        case "sp": base = sSubst(a.x, v, val); break;
      }
      acc = sMul(acc, sPow(base, e));
    }
    r = sAdd(r, acc);
  }
  return r;
}
export function sVars(s: Sum, out = new Set<string>()): Set<string> {
  for (const t of s.values()) for (const k of Object.keys(t.m)) { const a = atomOf(k); if (a.k === "var") out.add(a.n); else if (a.k === "fn" || a.k === "sp") sVars(a.x, out); }
  return out;
}
export function astVars(n: Node, out = new Set<string>()): Set<string> {
  if (n.t === "sym") { if (n.n !== "e" && n.n !== "pi") out.add(n.n); }
  else if (n.t === "add" || n.t === "mul") n.a.forEach((x) => astVars(x, out));
  else if (n.t === "pow") { astVars(n.b, out); astVars(n.e, out); }
  else if (n.t === "fn") astVars(n.x, out);
  return out;
}

// ---------- Tính số ----------
export function evalSum(s: Sum, env: Record<string, number>): number {
  let tot = 0;
  for (const t of s.values()) {
    let v = rnum(t.c);
    for (const [k, e] of Object.entries(t.m)) {
      const a = atomOf(k); let b: number;
      switch (a.k) {
        case "var": if (!(a.n in env)) throw new MathError(`Thiếu giá trị của biến ${a.n}`); b = env[a.n]; break;
        case "const": b = Math.PI; break;
        case "prime": b = Number(a.p); break;
        case "sp": b = evalSum(a.x, env); break;
        case "fn": b = applyFn(a.f, evalSum(a.x, env)); break;
      }
      v *= Math.pow(b, rnum(e));
    }
    tot += v;
  }
  return tot;
}
export function applyFn(f: string, x: number): number {
  switch (f) {
    case "sin": return Math.sin(x); case "cos": return Math.cos(x); case "tan": return Math.tan(x);
    case "cot": return 1 / Math.tan(x); case "ln": return Math.log(x); case "exp": return Math.exp(x); case "abs": return Math.abs(x);
    case "asin": return Math.asin(x); case "acos": return Math.acos(x); case "atan": return Math.atan(x);
  }
  return NaN;
}

// ---------- In ra ----------
const isUnitAtom = (a: Atom) => a.k === "var" || a.k === "const";
function expStr(e: Rat): string { return rint(e) ? e.n.toString() : `(${e.n}/${e.d})`; }
function atomStr(k: string, e: Rat): string {
  const a = atomOf(k); // e > 0 (đã tách mẫu)
  let base: string;
  if (a.k === "var" || a.k === "const") base = a.n;
  else if (a.k === "prime") base = a.p.toString();
  else if (a.k === "fn") base = `${a.f}(${printSum(a.x)})`;
  else base = `(${printSum(a.x)})`;
  if (req(e, ONE)) return base;
  if (req(e, R(1, 2))) return `sqrt(${a.k === "sp" ? printSum(a.x) : base})`;
  return `${a.k === "prime" ? base : base}^${expStr(e)}`;
}
function mainVar(s: Sum): string {
  const vs = [...sVars(s)].sort(); return vs.includes("x") ? "x" : vs[0] ?? "";
}
function degOf(t: Term, v: string): number {
  for (const [k, e] of Object.entries(t.m)) { const a = atomOf(k); if (a.k === "var" && a.n === v) return rnum(e); }
  return 0;
}
export function printSum(s: Sum): string {
  if (s.size === 0) return "0";
  const v = mainVar(s);
  const terms = [...s.entries()].map(([k, t]) => ({ k, t }));
  terms.sort((p, q) => { const dp = degOf(p.t, v), dq = degOf(q.t, v); if (dp !== dq) return dq - dp; const ap = Object.keys(p.t.m).length, aq = Object.keys(q.t.m).length; if (ap !== aq) return ap - aq; return p.k < q.k ? -1 : 1; });
  let out = "";
  terms.forEach(({ t }, i) => {
    const s1 = termStr(t); const negative = t.c.n < 0n;
    if (i === 0) out += (negative ? "-" : "") + s1; else out += (negative ? " - " : " + ") + s1;
  });
  return out;
}
function termStr(t: Term): string {
  const n = babs(t.c.n), d = t.c.d;
  const numF: string[] = [], denF: string[] = [];
  const keys = Object.keys(t.m).sort((a, b) => { const A = atomOf(a), B = atomOf(b); const ra = A.k === "var" ? 0 : A.k === "const" ? 1 : A.k === "prime" ? 3 : 2, rb = B.k === "var" ? 0 : B.k === "const" ? 1 : B.k === "prime" ? 3 : 2; return ra - rb || (a < b ? -1 : 1); });
  for (const k of keys) { const e = t.m[k]; if (e.n > 0n) numF.push(atomStr(k, e)); else denF.push(atomStr(k, rneg(e))); }
  let top = "";
  if (numF.length === 0) top = n.toString();
  else { top = (n === 1n ? "" : n.toString()) + numF.join("·"); if (n !== 1n && numF[0] && /^[0-9]/.test(numF[0])) top = n + "·" + numF.join("·"); }
  const bottomParts = [...(d === 1n ? [] : [d.toString()]), ...denF];
  if (bottomParts.length === 0) return top;
  const bot = bottomParts.length === 1 ? (topLevelOp(bottomParts[0]) ? `(${bottomParts[0]})` : bottomParts[0]) : `(${bottomParts.join("·")})`;
  return `${top}/${bot}`;
}
function topLevelOp(s: string): boolean { let d = 0; for (let i = 0; i < s.length; i++) { const ch = s[i]; if (ch === "(") d++; else if (ch === ")") d--; else if (d === 0 && (ch === " " || ch === "+" || (ch === "-" && i > 0) || ch === "·" || ch === "/")) return true; } return false; }
export function showExpr(n: Node): string { return printSum(toSum(n)); }
export { isUnitAtom, babs };
