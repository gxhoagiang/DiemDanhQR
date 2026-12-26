// Math Engine – CÁC PHÉP TOÁN: đạo hàm, tích phân, giới hạn, giải phương trình/bất phương trình/hệ, rút gọn, tính giá trị.
// Mỗi phép toán trả MathResult có: lời giải từng bước (steps), đáp án, và kiểm chứng ĐỘC LẬP (tính số) – không nhờ AI.
import {
  MathError, R, ZERO, ONE, radd, rsub, rmul, rdiv, rneg, rzero, req, rint, rsign, rnum, rcmp, rstr, rfloor, atomOf, babs,
  parse, add, mul, pw, fn, num, sym, neg, div, sub, type Node, type Rat, type Sum, type Term,
  toSum, sSubst, sVars, astVars, evalSum, applyFn, printSum, sConst, sAdd, sMul, sNeg, sScale, sPow, sVar, sZero, sIsZero, sConstVal, fnSum, sPi, sumKey, resetAtoms,
} from "./math_core.ts";
import {
  sumToRF, sumToPoly, rfReduce, primitive, factorPoly, factoredStr, rationalRoots, realRootsApprox, pstr, pToSum, pdivmod, pmul, padd, pscale, peval, pevalNum, pdeg, rootMult, ptrim, pderiv, type P, type RF,
} from "./math_poly.ts";

export type MathResult = {
  op: string; ok: boolean; input: string; answer: string; exact: boolean; steps: string[];
  verification: { method: string; passed: boolean | null; detail: string }; notes: string[]; error?: string;
  data?: Record<string, unknown>; // dữ liệu có cấu trúc cho máy đọc (nghiệm số, giá trị giới hạn...)
};
const fmt = (x: number): string => (Number.isInteger(x) ? String(x) : Number(x.toPrecision(7)).toString());
const SAMPLES = [-3.7, -2.3, -1.3, -0.62, -0.37, 0.23, 0.41, 0.93, 1.7, 2.6, 3.9, 5.3];
const isFin = (x: number) => Number.isFinite(x);
const close = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol * (1 + Math.max(Math.abs(a), Math.abs(b)));

// ---------- hiển thị ----------
export function showFinal(s: Sum, v: string): string {
  const rf = sumToRF(s, v);
  if (rf) {
    const r = rfReduce(rf);
    if (r.d.length === 1) return printSum(pToSum(pscale(r.n, rdiv(ONE, r.d[0])), v)).replace(/ln\(abs\(([^()]*(?:\([^()]*\)[^()]*)*)\)\)/g, "ln|$1|");
    if (r.d.length > 1) {
      const n = primitive(r.n), d = primitive(r.d); const k = rdiv(n.cont, d.cont);
      const N = pscale(n.p, R(k.n)), D = pscale(d.p, R(k.d));
      const ns = pstr(N, v); const ds = factoredStr(factorPoly(D), v);
      const multi = /[+\-]| /.test(ns.replace(/^-/, ""));
      const wrapD = !/^(\([^()]*\)|[a-z])(\^\d+)?$/.test(ds);
      return `${multi ? `(${ns})` : ns}/${wrapD ? `(${ds})` : ds}`;
    }
  }
  return printSum(s).replace(/ln\(abs\(([^()]*(?:\([^()]*\)[^()]*)*)\)\)/g, "ln|$1|");
}
const show = (n: Node, v = "x") => showFinal(toSum(n), v);

// ---------- tính số trên cây ----------
export function evalNode(n: Node, env: Record<string, number>): number {
  switch (n.t) {
    case "num": return rnum(n.v);
    case "sym": return n.n === "e" ? Math.E : n.n === "pi" ? Math.PI : (n.n in env ? env[n.n] : NaN);
    case "add": return n.a.reduce((s, x) => s + evalNode(x, env), 0);
    case "mul": return n.a.reduce((s, x) => s * evalNode(x, env), 1);
    case "pow": return Math.pow(evalNode(n.b, env), evalNode(n.e, env));
    case "fn": return applyFn(n.f, evalNode(n.x, env));
  }
}
function hasVar(n: Node, v: string): boolean { return astVars(n).has(v); }

// ---------- ĐẠO HÀM ----------
export function deriv(n: Node, v: string): Node {
  switch (n.t) {
    case "num": return num(0);
    case "sym": return num(n.n === v ? 1 : 0);
    case "add": return add(...n.a.map((x) => deriv(x, v)));
    case "mul": return add(...n.a.map((_, i) => mul(...n.a.map((x, j) => (i === j ? deriv(x, v) : x)))));
    case "pow": {
      const hb = hasVar(n.b, v), he = hasVar(n.e, v);
      if (!he) return mul(n.e, pw(n.b, add(n.e, num(-1))), deriv(n.b, v));
      if (!hb) return n.b.t === "sym" && n.b.n === "e" ? mul(n, deriv(n.e, v)) : mul(n, fn("ln", n.b), deriv(n.e, v));
      return mul(n, add(mul(deriv(n.e, v), fn("ln", n.b)), mul(n.e, deriv(n.b, v), pw(n.b, num(-1)))));
    }
    case "fn": {
      const u = n.x, du = deriv(u, v);
      const outer: Record<string, Node> = {
        sin: fn("cos", u), cos: neg(fn("sin", u)), tan: pw(fn("cos", u), num(-2)), cot: neg(pw(fn("sin", u), num(-2))),
        ln: pw(u, num(-1)), exp: fn("exp", u), abs: mul(u, pw(fn("abs", u), num(-1))),
        asin: pw(add(num(1), neg(pw(u, num(2)))), num(R(-1, 2))), acos: neg(pw(add(num(1), neg(pw(u, num(2)))), num(R(-1, 2)))),
        atan: pw(add(num(1), pw(u, num(2))), num(-1)),
      };
      const o = outer[n.f]; if (!o) throw new MathError(`Chưa hỗ trợ đạo hàm của ${n.f}`);
      return mul(o, du);
    }
  }
}
function pickVar(n: Node, given?: string): string { if (given) return given; const vs = [...astVars(n)]; if (vs.includes("x")) return "x"; return vs[0] ?? "x"; }
function topTerms(n: Node): Node[] { return n.t === "add" ? n.a : [n]; }
function ruleName(t: Node, v: string): string {
  if (!hasVar(t, v)) return "hằng số → đạo hàm bằng 0";
  if (t.t === "sym") return "(x)' = 1";
  if (t.t === "pow") return hasVar(t.e, v) ? "hàm số mũ/lũy thừa tổng quát" : hasVar(t.b, v) && !(t.b.t === "sym") ? "quy tắc lũy thừa + đạo hàm hàm hợp: (uⁿ)' = n·uⁿ⁻¹·u'" : "quy tắc lũy thừa: (xⁿ)' = n·xⁿ⁻¹";
  if (t.t === "fn") return `đạo hàm hàm hợp: (${t.f} u)' = (${t.f})'(u)·u'`;
  if (t.t === "mul") { const dep = t.a.filter((x) => hasVar(x, v)); return dep.length >= 2 ? "quy tắc nhân: (uv)' = u'v + uv' (hoặc thương nếu có mẫu)" : "hằng số nhân: (c·f)' = c·f'"; }
  return "quy tắc cộng";
}
export function opDerivative(expr: string, vIn?: string, order = 1, at?: string): MathResult {
  const f = parse(expr); const v = pickVar(f, vIn);
  if (order < 1 || order > 4) throw new MathError("Chỉ hỗ trợ đạo hàm cấp 1 đến 4");
  const steps: string[] = [`Hàm số: f(${v}) = ${show(f, v)}`];
  const tops = topTerms(f);
  if (tops.length > 1) { steps.push("Đạo hàm của tổng bằng tổng các đạo hàm. Từng số hạng:"); for (const t of tops) steps.push(`  (${show(t, v)})' = ${show(deriv(t, v), v)}   [${ruleName(t, v)}]`); }
  else steps.push(`Quy tắc áp dụng: ${ruleName(f, v)}`);
  let cur = f; let ans = "";
  for (let i = 0; i < order; i++) { cur = deriv(cur, v); ans = show(cur, v); if (order > 1) steps.push(`Đạo hàm cấp ${i + 1}: ${ans}`); }
  const prime = order === 1 ? "f'" : `f${"'".repeat(order)}`;
  steps.push(`Kết quả (rút gọn): ${prime}(${v}) = ${ans}`);
  // kiểm chứng: sai phân trung tâm của hàm gốc (bậc 1) hoặc lặp lại
  let base = f; for (let i = 0; i < order - 1; i++) base = deriv(base, v);
  const ver = verifyDerivative(base, cur, v);
  let finalAns = `${prime}(${v}) = ${ans}`; const notes: string[] = [];
  if (at !== undefined && at !== "") {
    const pt = toSum(parse(at)); const val = sSubst(toSum(cur), v, pt);
    steps.push(`Tại ${v} = ${at}: ${prime}(${at}) = ${printSum(val)}`); finalAns += `; ${prime}(${at}) = ${printSum(val)}`;
  }
  return { op: "derivative", ok: true, input: expr, answer: finalAns, exact: true, steps, verification: ver, notes };
}
function verifyDerivative(base: Node, d: Node, v: string): MathResult["verification"] {
  let n = 0, bad = 0; const h = 1e-5;
  for (const x of SAMPLES) {
    const a = evalNode(base, { [v]: x + h }), b = evalNode(base, { [v]: x - h }), dv = evalNode(d, { [v]: x });
    if (![a, b, dv].every(isFin)) continue; n++;
    if (!close((a - b) / (2 * h), dv, 1e-4)) bad++;
  }
  if (n < 3) return { method: "sai phân trung tâm", passed: null, detail: "Không đủ điểm hợp lệ để kiểm tra bằng số" };
  return { method: "so với sai phân trung tâm của hàm gốc tại " + n + " điểm", passed: bad === 0, detail: bad === 0 ? "khớp" : `${bad}/${n} điểm lệch` };
}

// ---------- RÚT GỌN / TÍNH GIÁ TRỊ ----------
function pythag(S: Sum): Sum { // c·M·sin²(u) + c·M·cos²(u) = c·M
  let cur = S; let changed = true;
  while (changed) {
    changed = false;
    for (const [k1, t1] of cur.entries()) {
      for (const key of Object.keys(t1.m)) {
        const a = atomOf(key); if (a.k !== "fn" || a.f !== "sin" || !req(t1.m[key], R(2))) continue;
        const ck = Object.keys(atomKeyMap(a.x, "cos")); void ck;
        const cosKey = findAtomKey("cos", a.x); if (!cosKey) continue;
        const m2 = { ...t1.m }; delete m2[key]; m2[cosKey] = R(2);
        const k2 = [...cur.entries()].find(([, t2]) => rcmp(t2.c, t1.c) === 0 && Object.keys(t2.m).length === Object.keys(m2).length && Object.entries(m2).every(([kk, ee]) => t2.m[kk] && req(t2.m[kk], ee)));
        if (k2 && k2[0] !== k1) {
          const rest = { ...t1.m }; delete rest[key]; const base = sZero(); base.set(k1 + "#", { c: t1.c, m: rest });
          let nxt = sZero(); for (const [kk, tt] of cur.entries()) if (kk !== k1 && kk !== k2[0]) nxt = sAdd(nxt, termToSum(tt));
          cur = sAdd(nxt, sMul(sConst(t1.c), (() => { let acc = sConst(ONE); for (const [kk, ee] of Object.entries(rest)) acc = sMul(acc, sPow(atomValue(atomOf(kk)), ee)); return acc; })()));
          changed = true; break;
        }
      }
      if (changed) break;
    }
  }
  return cur;
}
function atomKeyMap(_x: Sum, _f: string): Record<string, never> { return {}; }
function findAtomKey(f: string, x: Sum): string | null { const probe = fnSum(f, x); const ks = [...probe.values()]; if (ks.length !== 1) return null; const ak = Object.keys(ks[0].m); return ak.length === 1 && req(ks[0].c, ONE) && req(ks[0].m[ak[0]], ONE) ? ak[0] : null; }
export function opSimplify(expr: string): MathResult {
  const f = parse(expr); const v = pickVar(f); const S = pythag(toSum(f));
  const ans = showFinal(S, v);
  const steps = [`Biểu thức: ${expr}`, "Khai triển, quy đồng, rút gọn các số hạng đồng dạng và các căn/lũy thừa.", `Kết quả: ${ans}`];
  let n = 0, bad = 0;
  for (const x of SAMPLES) { const a = evalNode(f, { [v]: x }), b = evalSum(S, { [v]: x }); if (!isFin(a) || !isFin(b)) continue; n++; if (!close(a, b, 1e-7)) bad++; }
  const ver = n < 3 && astVars(f).size > 0 ? { method: "so sánh số", passed: null as boolean | null, detail: "Không đủ điểm hợp lệ" } : { method: `so sánh biểu thức gốc và kết quả tại ${Math.max(n, 1)} điểm`, passed: bad === 0, detail: bad === 0 ? "khớp" : `${bad} điểm lệch` };
  const notes = rationalNote(f, v);
  return { op: "simplify", ok: true, input: expr, answer: ans, exact: true, steps, verification: ver, notes };
}
function rationalNote(f: Node, v: string): string[] {
  const dens: Node[] = []; collectDen(f, dens);
  if (!dens.length) return [];
  const bad: string[] = [];
  for (const d of dens) { try { const p = sumToPoly(toSum(d), v); if (p) { for (const r of rationalRoots(p).roots) bad.push(`${v} ≠ ${rstr(r.r)}`); } } catch { /* bỏ qua */ } }
  return bad.length ? [`Điều kiện xác định (biểu thức gốc): ${[...new Set(bad)].join(", ")}`] : [];
}
function collectDen(n: Node, out: Node[]) {
  if (n.t === "pow") { if (n.e.t === "num" && rsign(n.e.v) < 0) out.push(n.b); collectDen(n.b, out); collectDen(n.e, out); }
  else if (n.t === "add" || n.t === "mul") n.a.forEach((x) => collectDen(x, out));
  else if (n.t === "fn") collectDen(n.x, out);
}
export function opEvaluate(expr: string, vars: Record<string, string> = {}): MathResult {
  let f = parse(expr);
  const free = [...astVars(f)];
  let S = toSum(f);
  for (const k of free) { if (vars[k] === undefined) throw new MathError(`Biểu thức còn biến ${k}; hãy cho giá trị của ${k}`); S = sSubst(S, k, toSum(parse(vars[k]))); }
  const exact = printSum(S); const cv = sConstVal(S);
  const approx = (() => { try { return evalSum(S, {}); } catch { return NaN; } })();
  const env: Record<string, number> = {}; for (const k of free) env[k] = evalNode(parse(vars[k]), {});
  const direct = evalNode(f, env);
  const steps = [`Tính: ${expr}${free.length ? " với " + free.map((k) => `${k} = ${vars[k]}`).join(", ") : ""}`, `Giá trị chính xác: ${exact}`];
  if (isFin(approx) && !(cv && rint(cv))) steps.push(`Giá trị gần đúng: ${fmt(approx)}`);
  return { op: "evaluate", ok: true, input: expr, answer: isFin(approx) && !(cv && rint(cv)) ? `${exact} ≈ ${fmt(approx)}` : exact, exact: true, steps, verification: { method: "tính số trực tiếp trên biểu thức gốc", passed: isFin(direct) ? close(direct, approx, 1e-9) : null, detail: isFin(direct) ? `${fmt(direct)}` : "không xác định" }, notes: [], data: { value: approx } };
}

// ---------- TÍCH PHÂN ----------
const dependsOn = (k: string, v: string): boolean => { const a = atomOf(k); return a.k === "var" ? a.n === v : a.k === "fn" || a.k === "sp" ? sVars(a.x).has(v) : false; };
function linearOf(arg: Sum, v: string): { a: Rat; b: Sum } | null { // arg = a·v + b (b không chứa v)
  let a = ZERO; let b = sZero();
  for (const t of arg.values()) {
    const ks = Object.keys(t.m); const dv = ks.filter((k) => dependsOn(k, v));
    if (dv.length === 0) b = sAdd(b, sScale(sMul(sConst(ONE), termToSum(t)), ONE));
    else if (dv.length === 1 && ks.length === 1 && atomOf(dv[0]).k === "var" && req(t.m[dv[0]], ONE)) a = radd(a, t.c);
    else return null;
  }
  return rzero(a) ? null : { a, b };
}
function termToSum(t: Term): Sum { const s = sZero(); s.set(Object.keys(t.m).sort().map((k) => `${k}^${rstr(t.m[k])}`).join("*"), t); return s; }
const lnAbs = (u: Sum): Sum => fnSum("ln", fnSum("abs", u));
function polyPow(a: Rat, bS: Sum, v: string, k: number): Sum { // ((u - b)/a)^k  theo u = a v + b, trả theo biến v: v^k
  return sPow(sVar(v), R(k));
}

// ---------- đạo hàm trực tiếp trên dạng chuẩn (dùng cho đổi biến) ----------
function atomValue(a: ReturnType<typeof atomOf>): Sum {
  switch (a.k) { case "var": return sVar(a.n); case "const": return sPi(); case "prime": return sConst(R(a.p)); case "fn": return fnSum(a.f, a.x); case "sp": return a.x; }
}
function atomDeriv(a: ReturnType<typeof atomOf>, v: string): Sum {
  switch (a.k) {
    case "var": return a.n === v ? sConst(ONE) : sZero();
    case "const": case "prime": return sZero();
    case "sp": return sDeriv(a.x, v);
    case "fn": {
      const u = a.x, du = sDeriv(u, v); let o: Sum;
      switch (a.f) {
        case "sin": o = fnSum("cos", u); break; case "cos": o = sNeg(fnSum("sin", u)); break;
        case "tan": o = sPow(fnSum("cos", u), R(-2)); break; case "cot": o = sNeg(sPow(fnSum("sin", u), R(-2))); break;
        case "exp": o = fnSum("exp", u); break; case "ln": o = sPow(u, R(-1)); break;
        case "abs": o = sMul(u, sPow(fnSum("abs", u), R(-1))); break;
        case "asin": o = sPow(sAdd(sConst(ONE), sNeg(sPow(u, R(2)))), R(-1, 2)); break;
        case "acos": o = sNeg(sPow(sAdd(sConst(ONE), sNeg(sPow(u, R(2)))), R(-1, 2))); break;
        case "atan": o = sPow(sAdd(sConst(ONE), sPow(u, R(2))), R(-1)); break;
        default: throw new MathError("Chưa hỗ trợ đạo hàm của " + a.f);
      }
      return sMul(o, du);
    }
  }
}
export function sDeriv(S: Sum, v: string): Sum {
  let res = sZero();
  for (const t of S.values()) {
    const keys = Object.keys(t.m);
    for (const k of keys) {
      const a = atomOf(k); const da = atomDeriv(a, v); if (sIsZero(da)) continue;
      let acc = sMul(sConst(rmul(t.c, t.m[k])), sMul(da, sPow(atomValue(a), rsub(t.m[k], ONE))));
      for (const k2 of keys) if (k2 !== k) acc = sMul(acc, sPow(atomValue(atomOf(k2)), t.m[k2]));
      res = sAdd(res, acc);
    }
  }
  return res;
}
const sEq = (a: Sum, b: Sum) => sumKey(a) === sumKey(b);
function ratioConst(num: Sum, den: Sum): Rat | null { // num = k·den ?
  if (sIsZero(den) || sIsZero(num)) return null;
  const [k0, t0] = [...den.entries()][0]; const m = num.get(k0); if (!m) return null;
  const k = rdiv(m.c, t0.c); return sEq(num, sScale(den, k)) ? k : null;
}
function termWithout(t: Term, k: string, e?: Rat): Sum { // t / atom_k^e (e mặc định: toàn bộ số mũ)
  const m = { ...t.m }; const ex = e ?? t.m[k]; const left = rsub(t.m[k], ex);
  if (rzero(left)) delete m[k]; else m[k] = left;
  let acc = sConst(t.c); for (const [kk, ee] of Object.entries(m)) acc = sMul(acc, sPow(atomValue(atomOf(kk)), ee));
  return acc;
}
function G(F: "pow" | "exp" | "sin" | "cos" | "tan" | "cot", u: Sum, q?: Rat): Sum | null {
  switch (F) {
    case "exp": return fnSum("exp", u); case "sin": return sNeg(fnSum("cos", u)); case "cos": return fnSum("sin", u);
    case "tan": return sNeg(lnAbs(fnSum("cos", u))); case "cot": return lnAbs(fnSum("sin", u));
    case "pow": return req(q!, R(-1)) ? lnAbs(u) : sScale(sPow(u, radd(q!, ONE)), rdiv(ONE, radd(q!, ONE)));
  }
}
function usub(t: Term, v: string): Sum | null {
  const keys = Object.keys(t.m).filter((k) => dependsOn(k, v));
  for (const k of keys) {
    const a = atomOf(k); const e = t.m[k];
    // Mẫu 1: A = F(u(x)); phần còn lại = k·u'
    let inner: Sum | null = null; let H: Sum | null = null;
    if (a.k === "sp") { inner = a.x; H = null; }
    else if (a.k === "fn" && req(e, ONE) && ["exp", "sin", "cos"].includes(a.f)) inner = a.x;
    if (inner && !(a.k === "fn" && linearOf(inner, v) && Object.keys(t.m).length === 1)) {
      const rest = termWithout(t, k); const du = sDeriv(inner, v); const kk = ratioConst(rest, du);
      if (kk) { const g = a.k === "sp" ? G("pow", inner, e) : a.k === "fn" ? G(a.f as "exp" | "sin" | "cos", inner) : null; if (g) return sScale(g, kk); }
    }
    void H;
    // Mẫu 2: u = chính atom A; phần còn lại = k·A'
    if (!(a.k === "var")) {
      const dA = atomDeriv(a, v); const rest = termWithout(t, k); const kk = ratioConst(rest, dA);
      if (kk) { const Aval = atomValue(a); return sScale(req(e, R(-1)) ? lnAbs(Aval) : sScale(sPow(Aval, radd(e, ONE)), rdiv(ONE, radd(e, ONE))), kk); }
    }
  }
  // e^{u1}·sin/cos(u2) (tuần hoàn)
  if (keys.length === 2) {
    const A = atomOf(keys[0]), B = atomOf(keys[1]);
    const ex = A.k === "fn" && A.f === "exp" ? [A, keys[0]] : B.k === "fn" && B.f === "exp" ? [B, keys[1]] : null;
    const tr = A.k === "fn" && (A.f === "sin" || A.f === "cos") ? [A, keys[0]] : B.k === "fn" && (B.f === "sin" || B.f === "cos") ? [B, keys[1]] : null;
    if (ex && tr && req(t.m[ex[1] as string], ONE) && req(t.m[tr[1] as string], ONE) && Object.keys(t.m).length === 2) {
      const e1 = ex[0] as { k: "fn"; f: string; x: Sum }, t2 = tr[0] as { k: "fn"; f: string; x: Sum };
      const l1 = linearOf(e1.x, v), l2 = linearOf(t2.x, v);
      if (l1 && l2) {
        const aa = l1.a, cc = l2.a, den = radd(rmul(aa, aa), rmul(cc, cc)); const E1 = fnSum("exp", e1.x);
        const body = t2.f === "sin" ? sAdd(sScale(fnSum("sin", t2.x), aa), sScale(fnSum("cos", t2.x), rneg(cc))) : sAdd(sScale(fnSum("cos", t2.x), aa), sScale(fnSum("sin", t2.x), cc));
        return sScale(sMul(E1, body), rmul(t.c, rdiv(ONE, den)));
      }
    }
  }
  return null;
}

// ∫ c·x^k·F dx cho một số hạng. Trả về null nếu chưa hỗ trợ.
function integrateTerm0(t: Term, v: string): Sum | null {
  const keys = Object.keys(t.m); const dep = keys.filter((k) => dependsOn(k, v));
  let constPart = sConst(t.c); for (const k of keys) if (!dep.includes(k)) constPart = sMul(constPart, sPow(sAtomOf(k), t.m[k]));
  const mul = (s: Sum | null): Sum | null => (s ? sMul(constPart, s) : null);
  const X = sVar(v);
  let k = ZERO; const others: string[] = [];
  for (const d of dep) { const a = atomOf(d); if (a.k === "var") k = radd(k, t.m[d]); else others.push(d); }
  if (others.length === 0) {
    if (req(k, R(-1))) return mul(lnAbs(X));
    const k1 = radd(k, ONE); return mul(sScale(sPow(X, k1), rdiv(ONE, k1)));
  }
  if (others.length > 1) return null;
  const ok = others[0]; const a = atomOf(ok); const e = t.m[ok];
  if (a.k === "sp") { // (ax+b)^q · x^j
    const lin = linearOf(a.x, v); if (!lin) return quadSp(a.x, e, k, v, mul);
    if (!rint(k) || rsign(k) < 0 || k.n > 30n) return null;
    const U = a.x; const j = Number(k.n);
    // x = (u - b)/a, nên x^j = Σ C(j,i) u^i (-b)^(j-i) / a^j
    let total = sZero(); const bneg = sNeg(lin.b);
    for (let i = 0; i <= j; i++) {
      const coef = sScale(sMul(sPow(bneg, R(j - i)), sConst(R(binom(j, i)))), rdiv(ONE, rpowR(lin.a, j)));
      const pe = radd(e, R(i));
      const piece = req(pe, R(-1)) ? lnAbs(U) : sScale(sPow(U, radd(pe, ONE)), rdiv(ONE, radd(pe, ONE)));
      total = sAdd(total, sMul(coef, piece));
    }
    return mul(sScale(total, rdiv(ONE, lin.a)));
  }
  if (a.k !== "fn") return null;
  const lin = linearOf(a.x, v);
  const isX = a.f === "ln" && a.x.size === 1 && (() => { const tt = [...a.x.values()][0]; const ks = Object.keys(tt.m); return ks.length === 1 && atomOf(ks[0]).k === "var" && req(tt.c, ONE) && req(tt.m[ks[0]], ONE); })();
  if (a.f === "ln" && req(e, ONE)) {
    if (isX && !req(k, R(-1))) { const k1 = radd(k, ONE); const pwr = sPow(X, k1); return mul(sAdd(sScale(sMul(pwr, fnSum("ln", X)), rdiv(ONE, k1)), sScale(pwr, rneg(rdiv(ONE, rmul(k1, k1)))))); }
    if (isX && req(k, R(-1))) return mul(sScale(sPow(fnSum("ln", X), R(2)), R(1, 2)));
    if (lin && rzero(k)) { const U = a.x; return mul(sScale(sAdd(sMul(U, fnSum("ln", U)), sNeg(U)), rdiv(ONE, lin.a))); }
    return null;
  }
  if (!lin) return null;
  const A = lin.a; const U = a.x;
  if (a.f === "exp" && req(e, ONE)) {
    if (!rint(k) || rsign(k) < 0 || k.n > 20n) return null;
    // ∫ x^n e^{u} = e^u Σ_{j=0}^n (-1)^j n!/(n-j)! x^{n-j} / A^{j+1}
    const n = Number(k.n); let total = sZero();
    for (let j = 0; j <= n; j++) total = sAdd(total, sScale(sPow(X, R(n - j)), rmul(R(j % 2 ? -1 : 1), rdiv(R(fact(n) / fact(n - j)), rpowR(A, j + 1)))));
    return mul(sMul(fnSum("exp", U), total));
  }
  if ((a.f === "sin" || a.f === "cos") && req(e, ONE)) {
    if (!rint(k) || rsign(k) < 0 || k.n > 12n) return null;
    return mul(trigByParts(Number(k.n), a.f, A, U, v));
  }
  if ((a.f === "sin" || a.f === "cos") && req(e, R(2)) && rzero(k)) {
    const dbl = sScale(U, R(2)); const sgn = a.f === "sin" ? R(-1) : ONE;
    return mul(sAdd(sScale(X, R(1, 2)), sScale(fnSum("sin", dbl), rmul(sgn, rdiv(ONE, rmul(R(4), A))))));
  }
  if ((a.f === "cos" || a.f === "sin") && req(e, R(-2)) && rzero(k)) {
    return mul(sScale(a.f === "cos" ? fnSum("tan", U) : sNeg(fnSum("cot", U)), rdiv(ONE, A)));
  }
  if (a.f === "tan" && req(e, ONE) && rzero(k)) return mul(sScale(sNeg(lnAbs(fnSum("cos", U))), rdiv(ONE, A)));
  if (a.f === "cot" && req(e, ONE) && rzero(k)) return mul(sScale(lnAbs(fnSum("sin", U)), rdiv(ONE, A)));
  return null;
}
function sAtomOf(k: string): Sum { // atom hằng -> Sum
  const a = atomOf(k); const s = sZero();
  s.set(`${k}^1`, { c: ONE, m: { [k]: ONE } }); void a; return s;
}
// ∫ x^k sin/cos(ax+b) dx bằng tích phân từng phần lặp
function trigByParts(k: number, f: string, A: Rat, U: Sum, v: string): Sum {
  const X = sVar(v);
  if (k === 0) return f === "sin" ? sScale(fnSum("cos", U), rdiv(R(-1), A)) : sScale(fnSum("sin", U), rdiv(ONE, A));
  // ∫x^k sin u = -x^k cos u / A + (k/A)∫ x^(k-1) cos u ;  ∫x^k cos u = x^k sin u / A - (k/A)∫x^(k-1) sin u
  const xk = sPow(X, R(k));
  if (f === "sin") return sAdd(sScale(sMul(xk, fnSum("cos", U)), rdiv(R(-1), A)), sScale(trigByParts(k - 1, "cos", A, U, v), rdiv(R(k), A)));
  return sAdd(sScale(sMul(xk, fnSum("sin", U)), rdiv(ONE, A)), sScale(trigByParts(k - 1, "sin", A, U, v), rdiv(R(-k), A)));
}
function quadSp(base: Sum, e: Rat, k: Rat, v: string, mul: (s: Sum | null) => Sum | null): Sum | null {
  const p = sumToPoly(base, v); if (!p || pdeg(p) !== 2) return null;
  const al = p[2], be = p[1], ga = p[0]; const X = sVar(v);
  const disc = rsub(rmul(be, be), rmul(R(4), rmul(al, ga)));
  if (req(e, R(-1))) {
    // ∫ (m x + n)/(αx²+βx+γ), Δ<0 : tách phần đạo hàm mẫu và phần atan
    if (rsign(disc) >= 0 || !(rzero(k) || req(k, ONE))) return rsign(disc) >= 0 && req(k, ONE) && rzero(be) ? mul(sScale(fnSum("ln", base), rdiv(ONE, rmul(R(2), al)))) : null;
    const delta = rdiv(rneg(disc), rmul(R(4), rmul(al, al))); // (x+β/2α)² + δ
    const shift = sAdd(X, sConst(rdiv(be, rmul(R(2), al))));
    const sd = sPow(sConst(delta), R(1, 2));
    const atanPart = sMul(sScale(sPow(sd, R(-1)), rdiv(ONE, al)), fnSum("atan", sMul(shift, sPow(sd, R(-1)))));
    if (rzero(k)) return mul(atanPart);
    const lnPart = sScale(fnSum("ln", base), rdiv(ONE, rmul(R(2), al)));
    return mul(sAdd(lnPart, sScale(atanPart, rneg(rdiv(be, rmul(R(2), al))))));
  }
  if (req(e, R(1, 2)) && rzero(k) && rzero(be) && req(al, R(-1)) && rsign(ga) > 0) { // √(a²−x²)
    const a = sPow(sConst(ga), R(1, 2));
    return mul(sAdd(sScale(sMul(X, sPow(base, R(1, 2))), R(1, 2)), sScale(sMul(sConst(ga), fnSum("asin", sMul(X, sPow(a, R(-1))))), R(1, 2))));
  }
  return null;
}
const binom = (n: number, k: number): bigint => { let r = 1n; for (let i = 1; i <= k; i++) r = (r * BigInt(n - k + i)) / BigInt(i); return r; };
const fact = (n: number): bigint => { let r = 1n; for (let i = 2; i <= n; i++) r *= BigInt(i); return r; };
const rpowR = (a: Rat, k: number): Rat => { let r = ONE; for (let i = 0; i < k; i++) r = rmul(r, a); return r; };

function integrateTerm(t: Term, v: string): Sum | null {
  let r: Sum | null = null;
  try { r = integrateTerm0(t, v); } catch (e) { if (!(e instanceof MathError)) throw e; r = null; }
  if (r) return r;
  // phần hằng số (không chứa v) được tách ra bởi usub qua termWithout (đã giữ trong hệ số)
  return usub(t, v);
}
// phân thức: phần nguyên + phân thức riêng (mẫu có nghiệm hữu tỉ)
function integrateRational(rf: RF, v: string, steps: string[]): Sum | null {
  const { q, r } = pdivmod(rf.n, rf.d); const fd = factorPoly(rf.d);
  const roots = rationalRoots(primitive(rf.d).p);
  if (pdeg(roots.rest) > 0 && ptrim(roots.rest).length > 1) return null; // còn thừa số bậc ≥2 chưa tách được
  let res = sZero(); const X = sVar(v);
  const polyS = pToSum(q, v); // ∫ phần nguyên
  for (const t of polyS.values()) { const it = integrateTerm(t, v); if (!it) return null; res = sAdd(res, it); }
  if (!r.length) return res;
  // r/d = Σ A_{i,j}/(x - r_i)^j * (1/lead)  — giải hệ tuyến tính
  const lead = rf.d[rf.d.length - 1]; const unknowns: { r: Rat; j: number }[] = [];
  for (const { r: rt, m } of roots.roots) for (let j = 1; j <= m; j++) unknowns.push({ r: rt, j });
  const n = unknowns.length; if (n !== pdeg(rf.d)) return null;
  const D = rf.d; const mat: Rat[][] = Array.from({ length: n }, () => Array.from({ length: n + 1 }, () => ZERO));
  unknowns.forEach((u, col) => {
    let other: P = [ONE]; // D / (x - r)^j
    for (const { r: rt, m } of roots.roots) { const mm = req(rt, u.r) ? m - u.j : m; for (let i = 0; i < mm; i++) other = pmul(other, [rneg(rt), ONE]); }
    other = pscale(other, lead);
    for (let row = 0; row < n; row++) mat[row][col] = other[row] ?? ZERO;
  });
  for (let row = 0; row < n; row++) mat[row][n] = r[row] ?? ZERO;
  const sol = gauss(mat, n); if (!sol) return null;
  steps.push("Phân tích mẫu thành nhân tử và tách thành các phân thức đơn giản: " + unknowns.map((u, i) => `${rstr(sol[i])}/(x${rsign(u.r) >= 0 ? " - " + rstr(u.r) : " + " + rstr(rneg(u.r))})${u.j > 1 ? "^" + u.j : ""}`).join(" + "));
  unknowns.forEach((u, i) => {
    const A = sol[i]; if (rzero(A)) return; const base = sAdd(X, sConst(rneg(u.r)));
    res = sAdd(res, u.j === 1 ? sScale(lnAbs(base), A) : sScale(sPow(base, R(1 - u.j)), rdiv(A, R(1 - u.j))));
  });
  void fd; return res;
}
function gauss(m: Rat[][], n: number): Rat[] | null {
  for (let c = 0; c < n; c++) {
    let p = c; while (p < n && rzero(m[p][c])) p++; if (p === n) return null; [m[c], m[p]] = [m[p], m[c]];
    const pv = m[c][c]; for (let j = c; j <= n; j++) m[c][j] = rdiv(m[c][j], pv);
    for (let i = 0; i < n; i++) if (i !== c && !rzero(m[i][c])) { const f = m[i][c]; for (let j = c; j <= n; j++) m[i][j] = rsub(m[i][j], rmul(f, m[c][j])); }
  }
  return m.map((r) => r[n]);
}
export function antiderivative(f: Node, v: string, steps: string[]): Sum | null {
  const S = toSum(f);
  const rf = sumToRF(S, v);
  if (rf && rf.d.length > 1) { const r = integrateRational(rf, v, steps); if (r) return r; }
  let res = sZero();
  for (const t of S.values()) { const it = integrateTerm(t, v); if (!it) return null; res = sAdd(res, it); }
  return res;
}
function sampleIntegralCheck(fNode: Node, F: Sum, v: string, lo: number, hi: number): MathResult["verification"] {
  // kiểm tra độc lập 1: đạo hàm kết quả = hàm dưới dấu tích phân (tính số); 2: Simpson
  let n = 0, bad = 0; const h = 1e-5;
  for (const x of SAMPLES) { const a = evalSum(F, { [v]: x + h }), b = evalSum(F, { [v]: x - h }), fx = evalNode(fNode, { [v]: x }); if (![a, b, fx].every(isFin)) continue; n++; if (!close((a - b) / (2 * h), fx, 1e-4)) bad++; }
  if (n < 3) return { method: "đạo hàm của kết quả", passed: null, detail: "Không đủ điểm hợp lệ" };
  return { method: `lấy đạo hàm kết quả (sai phân) so với hàm gốc tại ${n} điểm`, passed: bad === 0, detail: bad === 0 ? "khớp" : `${bad}/${n} điểm lệch` };
}
export function opIntegral(expr: string, vIn?: string, from?: string, to?: string): MathResult {
  const f = parse(expr); const v = pickVar(f, vIn); const steps: string[] = [`Hàm dưới dấu tích phân: f(${v}) = ${show(f, v)}`];
  const F = antiderivative(f, v, steps);
  if (!F) throw new MathError("Chưa hỗ trợ dạng tích phân này (cần đổi biến phức tạp hơn hoặc dạng chưa có trong thuật toán). Chưa thể kết luận.");
  const Fs = showFinal(F, v);
  steps.push("Tính nguyên hàm từng số hạng theo bảng nguyên hàm cơ bản (lũy thừa, mũ, lượng giác, 1/(ax+b), từng phần...).");
  steps.push(`Một nguyên hàm: F(${v}) = ${Fs}`);
  if (from === undefined || to === undefined || from === "" || to === "") {
    const ver = sampleIntegralCheck(f, F, v, -1, 1);
    return { op: "integral", ok: true, input: expr, answer: `∫ ${show(f, v)} d${v} = ${Fs} + C`, exact: true, steps, verification: ver, notes: ["Với hàm có ln|·| hoặc mẫu, nguyên hàm xác định trên từng khoảng liên tục."] };
  }
  const A = toSum(parse(from)), B = toSum(parse(to));
  const a = evalSum(A, {}), b = evalSum(B, {});
  // kiểm tra gián đoạn trong [a,b]
  const lo = Math.min(a, b), hi = Math.max(a, b);
  for (let i = 0; i <= 400; i++) { const x = lo + (hi - lo) * i / 400; const fx = evalNode(f, { [v]: x }); if (!isFin(fx) || Math.abs(fx) > 1e9) throw new MathError(`Hàm không xác định hoặc không bị chặn trong [${from}; ${to}] (tích phân suy rộng): chưa hỗ trợ`); }
  const Fb = sSubst(F, v, B), Fa = sSubst(F, v, A); const val = sAdd(Fb, sNeg(Fa));
  const vs = printSum(val); const approx = evalSum(val, {});
  steps.push(`Công thức Newton–Leibniz: ∫ từ ${from} đến ${to} = F(${to}) − F(${from})`);
  steps.push(`F(${to}) = ${printSum(Fb)}`, `F(${from}) = ${printSum(Fa)}`, `Kết quả = ${vs}`);
  // Simpson độc lập
  const N = 2000; let sS = evalNode(f, { [v]: a }) + evalNode(f, { [v]: b }); const hh = (b - a) / N;
  for (let i = 1; i < N; i++) sS += evalNode(f, { [v]: a + i * hh }) * (i % 2 ? 4 : 2); sS *= hh / 3;
  const pass = close(sS, approx, 1e-6);
  const cv = sConstVal(val);
  return { op: "integral", ok: true, input: expr, answer: `∫[${from}; ${to}] ${show(f, v)} d${v} = ${vs}${cv && rint(cv) ? "" : ` ≈ ${fmt(approx)}`}`, exact: true, steps, verification: { method: "tích phân số (Simpson, 2000 đoạn)", passed: pass, detail: `Simpson ≈ ${fmt(sS)}, công thức ≈ ${fmt(approx)}` }, notes: [] };
}

// ---------- GIỚI HẠN ----------
type Lim = { k: "val"; v: Sum } | { k: "inf"; s: 1 | -1 } | { k: "dne"; why: string } | { k: "unk"; why: string } | { k: "approx"; v: number; rat?: string };
type Pt = { k: "fin"; a: Sum; an: number } | { k: "inf"; s: 1 | -1 };
function limStr(l: Lim): string { return l.k === "val" ? printSum(l.v) : l.k === "inf" ? (l.s > 0 ? "+∞" : "-∞") : l.k === "unk" ? `chưa xác định được (${l.why})` : l.k === "approx" ? `≈ ${fmt(l.v)}${l.rat ? ` (có vẻ bằng ${l.rat}; đây là nhận dạng từ số, chưa chứng minh)` : ""}` : `không tồn tại (${l.why})`; }
function recognize(x: number): string | undefined {
  for (let d = 1; d <= 200; d++) { const n = Math.round(x * d); if (Math.abs(x - n / d) < 2e-6) { return d === 1 ? String(n) : `${n}/${d}`; } }
  return undefined;
}
function numFinite(l: Lim): number { return l.k === "val" ? evalSum(l.v, {}) : l.k === "approx" ? l.v : l.k === "inf" ? l.s * Infinity : NaN; }
function limNode(f: Node, v: string, pt: Pt, dir: number, steps: string[], depth: number): Lim {
  const S = toSum(f);
  const rf = sumToRF(S, v);
  if (rf) return rfLimit(rf, pt, dir, steps, f, v);
  if (pt.k === "fin") {
    try {
      const val = sSubst(S, v, pt.a); const nv = evalSum(val, {});
      if (isFin(nv) && !(f.t === "mul" && hasDivZero(f, v, pt))) { steps.push(`Hàm liên tục tại ${v} = ${printSum(pt.a)} nên thay trực tiếp: ${printSum(val)}`); return { k: "val", v: val }; }
    } catch { /* đi tiếp: có thể là dạng vô định */ }
  }
  // thương N/D
  const q = splitQuotient(f);
  if (q && depth < 7) {
    const ln = limNode(q.n, v, pt, dir, [], depth + 1), ld = limNode(q.d, v, pt, dir, [], depth + 1);
    const zero = (l: Lim) => (l.k === "val" && sIsZero(l.v));
    const isInf = (l: Lim) => l.k === "inf";
    if ((zero(ln) && zero(ld)) || (isInf(ln) && isInf(ld))) {
      steps.push(`Dạng vô định ${zero(ln) ? "0/0" : "∞/∞"}: áp dụng quy tắc L'Hôpital (đạo hàm tử và mẫu).`);
      const dn = deriv(q.n, v), dd = deriv(q.d, v);
      steps.push(`  (${show(q.n, v)})' = ${show(dn, v)};  (${show(q.d, v)})' = ${show(dd, v)}`);
      return limNode(div(dn, dd), v, pt, dir, steps, depth + 1);
    }
    if (ln.k === "val" && ld.k === "val" && !sIsZero(ld.v)) { const val = sMul(ln.v, sPow(ld.v, R(-1))); steps.push("Giới hạn tử và mẫu đều hữu hạn, mẫu ≠ 0: lấy thương."); return { k: "val", v: val }; }
    if (ln.k === "inf" && ld.k === "val" && !sIsZero(ld.v)) { const sg = ln.s * Math.sign(numFinite(ld)); steps.push("Tử → ∞, mẫu có giới hạn hữu hạn khác 0 nên giới hạn là vô cực."); return { k: "inf", s: sg as 1 | -1 }; }
    if (ln.k === "val" && ld.k === "inf") { steps.push("Tử hữu hạn, mẫu → ∞ nên giới hạn bằng 0."); return { k: "val", v: sZero() }; }
  }
  // dự phòng bằng số
  return numericLimit(f, v, pt, dir, steps);
}
function hasDivZero(_f: Node, _v: string, _pt: Pt): boolean { return false; }
function splitQuotient(f: Node): { n: Node; d: Node } | null {
  if (f.t !== "mul") return null;
  const nums: Node[] = [], dens: Node[] = [];
  for (const x of f.a) { if (x.t === "pow" && x.e.t === "num" && rsign(x.e.v) < 0) dens.push(rint(x.e.v) && x.e.v.n === -1n ? x.b : pw(x.b, num(rneg(x.e.v)))); else nums.push(x); }
  if (!dens.length) return null;
  return { n: nums.length === 1 ? nums[0] : mul(...nums), d: dens.length === 1 ? dens[0] : mul(...dens) };
}
function rfLimit(rf0: RF, pt: Pt, dir: number, steps: string[], orig: Node, v: string): Lim {
  const rf = rfReduce(rf0); const n = ptrim(rf.n), d = ptrim(rf.d);
  if (!n.length) return { k: "val", v: sZero() };
  if (pt.k === "inf") {
    const dn = n.length - 1, dd = d.length - 1; const ln = n[n.length - 1], ld = d[d.length - 1];
    steps.push(`Chia tử và mẫu cho ${v}^${Math.max(dn, dd)} (số mũ cao nhất): bậc tử = ${dn}, bậc mẫu = ${dd}.`);
    if (dn < dd) return { k: "val", v: sZero() };
    if (dn === dd) return { k: "val", v: sConst(rdiv(ln, ld)) };
    const sg = rsign(ln) * rsign(ld) * (pt.s < 0 && (dn - dd) % 2 ? -1 : 1);
    return { k: "inf", s: sg as 1 | -1 };
  }
  const ar = sConstVal(pt.a);
  if (!ar) { const val = sSubst(toSum(orig), v, pt.a); return { k: "val", v: val }; }
  const da = peval(d, ar), na = peval(n, ar);
  const ostr = (() => { try { const S0 = sSubst(toSum(orig), v, pt.a); return printSum(S0); } catch { return null; } })();
  if (!rzero(da)) { if (ostr === null) steps.push("Rút gọn phân thức (khử nhân tử chung) rồi thay " + v + " = " + rstr(ar)); else steps.push(`Thay trực tiếp ${v} = ${rstr(ar)}`); return { k: "val", v: sConst(rdiv(na, da)) }; }
  const m = rootMult(d, ar); steps.push(`Sau khi rút gọn nhân tử chung, mẫu vẫn bằng 0 tại ${v} = ${rstr(ar)} (nhân tử (${v} - ${rstr(ar)}) bội ${m}), tử khác 0 ⇒ giới hạn vô cực.`);
  const dq = peval(pdivmod(d, powLin(ar, m)).q, ar);
  const sgn = rsign(na) * rsign(dq);
  if (m % 2 === 0) return { k: "inf", s: sgn as 1 | -1 };
  if (dir === 0) return { k: "dne", why: `hai phía cho ${sgn > 0 ? "+∞ và -∞" : "-∞ và +∞"}` };
  return { k: "inf", s: (sgn * dir) as 1 | -1 };
}
function powLin(a: Rat, m: number): P { let p: P = [ONE]; for (let i = 0; i < m; i++) p = pmul(p, [rneg(a), ONE]); return p; }
function numericLimit(f: Node, v: string, pt: Pt, dir: number, steps: string[]): Lim {
  let S0: Sum | null = null; try { S0 = toSum(f); } catch { S0 = null; }
  const ev = (x: number): number => { try { return S0 ? evalSum(S0, { [v]: x }) : evalNode(f, { [v]: x }); } catch { return NaN; } };
  const seq = (side: number): number[] => {
    const out: number[] = [];
    if (pt.k === "fin") { const a = pt.an; for (const h of [1e-2, 1e-3, 1e-4, 1e-5, 1e-6]) out.push(ev(a + side * h)); }
    else for (const X of [1e2, 1e3, 1e4, 1e5, 1e6]) out.push(ev(pt.s * X));
    return out;
  };
  const sides = pt.k === "inf" ? [1] : dir === 0 ? [1, -1] : [dir];
  const res: Lim[] = sides.map((sd) => {
    const s = seq(sd); const last = s[s.length - 1], prev = s[s.length - 2];
    if (s.some((x) => Number.isNaN(x))) return { k: "dne", why: "hàm không xác định gần điểm này" } as Lim;
    if (Math.abs(last) > 1e8 || !isFin(last)) return { k: "inf", s: (last > 0 ? 1 : -1) as 1 | -1 };
    if (close(last, prev, 1e-6)) return { k: "approx", v: last, rat: recognize(last) };
    const d1 = Math.abs(s[s.length - 1] - s[s.length - 2]), d0 = Math.abs(s[s.length - 2] - s[s.length - 3]);
    if (d1 < d0 && d1 < 1e-3 * (1 + Math.abs(last))) return { k: "approx", v: last, rat: recognize(last) };
    return { k: "unk", why: "dãy giá trị tính được không hội tụ rõ ràng; chưa kết luận" } as Lim;
  });
  steps.push("Chưa có phép biến đổi ký hiệu cho dạng này: ước lượng bằng số (GẦN ĐÚNG, chưa phải chứng minh).");
  if (res.length === 2) {
    const [p, q] = res;
    if (p.k === "approx" && q.k === "approx") return close(p.v, q.v, 1e-5) ? p : { k: "dne", why: `giới hạn trái ≈ ${fmt(q.v)}, giới hạn phải ≈ ${fmt(p.v)} khác nhau` };
    if (p.k === "inf" && q.k === "inf") return p.s === q.s ? p : { k: "dne", why: "hai phía cho +∞ và -∞" };
    if ((p.k === "inf" && q.k === "approx") || (p.k === "approx" && q.k === "inf")) return { k: "dne", why: "một phía hữu hạn, một phía vô cực" };
    return { k: "unk", why: "chưa kết luận được bằng thuật toán hiện tại" };
  }
  return res[0];
}
export function opLimit(expr: string, vIn: string | undefined, to: string, direction = "both"): MathResult {
  const f = parse(expr); const v = pickVar(f, vIn);
  const t = to.trim().toLowerCase().replace(/∞/g, "inf").replace(/\s+/g, "");
  let pt: Pt; let dir = 0;
  if (/^\+?inf(inity)?$|^\+inf$/.test(t) || t === "+∞") pt = { k: "inf", s: 1 };
  else if (/^-inf(inity)?$/.test(t)) pt = { k: "inf", s: -1 };
  else {
    let tt = t; if (tt.endsWith("+")) { dir = 1; tt = tt.slice(0, -1); } else if (tt.endsWith("-") && tt.length > 1) { dir = -1; tt = tt.slice(0, -1); }
    const a = toSum(parse(tt)); pt = { k: "fin", a, an: evalSum(a, {}) };
  }
  if (direction === "+" || direction === "right") dir = 1; if (direction === "-" || direction === "left") dir = -1;
  const steps: string[] = [`Tính giới hạn của ${show(f, v)} khi ${v} → ${pt.k === "inf" ? (pt.s > 0 ? "+∞" : "-∞") : printSum(pt.a)}${dir > 0 ? "⁺" : dir < 0 ? "⁻" : ""}`];
  const L = limNode(f, v, pt, dir, steps, 0);
  steps.push(`Kết quả: ${limStr(L)}`);
  // kiểm chứng bằng số độc lập
  const sides = pt.k === "inf" ? [1] : dir === 0 ? [1, -1] : [dir];
  let passed: boolean | null = null; let detail = "";
  const vals: number[] = [];
  for (const sd of sides) {
    const x = pt.k === "inf" ? pt.s * 1e5 : pt.an + sd * 1e-6; const y = evalNode(f, { [v]: x }); vals.push(y);
  }
  if (L.k === "val" || L.k === "approx") { const target = numFinite(L); passed = vals.every((y) => isFin(y) && close(y, target, 1e-3)); detail = `giá trị gần điểm: ${vals.map(fmt).join(" ; ")}, kết quả ${fmt(target)}`; }
  else if (L.k === "inf") { passed = vals.every((y) => Math.abs(y) > 1e3 && Math.sign(y) === L.s); detail = `giá trị gần điểm: ${vals.map(fmt).join(" ; ")}`; }
  else { passed = null; detail = "không có giá trị để đối chiếu"; }
  if (L.k === "unk") steps.push("Không kết luận được: tôi không đưa ra đáp án đoán.");
  return { op: "limit", ok: L.k !== "dne" || true, input: expr, answer: `lim = ${limStr(L)}`, exact: L.k === "val" || L.k === "inf", steps, verification: { method: "tính số gần điểm giới hạn", passed, detail }, notes: L.k === "approx" ? ["Kết quả gần đúng, chưa có chứng minh ký hiệu."] : [], data: { kind: L.k, value: L.k === "inf" ? L.s * Infinity : L.k === "dne" || L.k === "unk" ? null : numFinite(L), exactForm: L.k === "val" ? printSum(L.v) : null } };
}

// ---------- GIẢI PHƯƠNG TRÌNH ----------
type Root = { text: string; num: number; exact: boolean };
function quadraticRoots(p: P): Sum[] | { none: true } {
  const a = p[2], b = p[1], c = p[0]; const D = rsub(rmul(b, b), rmul(R(4), rmul(a, c)));
  if (rsign(D) < 0) return { none: true };
  const sq = sPow(sConst(D), R(1, 2)); const den = rdiv(ONE, rmul(R(2), a));
  return [sScale(sAdd(sConst(rneg(b)), sNeg(sq)), den), sScale(sAdd(sConst(rneg(b)), sq), den)];
}
function splitEq(s: string): { l: string; r: string; op: string } {
  const m = s.match(/^(.*?)(<=|>=|≤|≥|<|>|=)(.*)$/); if (!m) throw new MathError("Thiếu dấu =, <, >, ≤ hoặc ≥");
  return { l: m[1], r: m[3], op: m[2] === "<=" ? "≤" : m[2] === ">=" ? "≥" : m[2] };
}
const TRIG_DEG: Record<string, number[]> = { sin: [-90, -60, -45, -30, 0, 30, 45, 60, 90], cos: [0, 30, 45, 60, 90, 120, 135, 150, 180], tan: [-60, -45, -30, 0, 30, 45, 60], cot: [30, 45, 60, 90, 120, 135, 150] };
function trigSolve(S: Sum, v: string, steps: string[]): { text: string[]; check: (k: number) => number[] } | "none" | null {
  // S = c·F(u) + k0 với F∈{sin,cos,tan,cot}, u tuyến tính theo v
  if (S.size > 2) return null;
  let c: Rat | null = null; let kSum = sZero();
  let atom: { f: string; x: Sum } | null = null;
  for (const t of S.values()) {
    const ks = Object.keys(t.m);
    if (ks.every((k) => !dependsOn(k, v))) { kSum = sAdd(kSum, termToSum(t)); continue; }
    if (ks.length === 1 && req(t.m[ks[0]], ONE)) { const a = atomOf(ks[0]); if (a.k === "fn" && ["sin", "cos", "tan", "cot"].includes(a.f) && !atom) { atom = { f: a.f, x: a.x }; c = t.c; continue; } }
    return null;
  }
  if (!atom || !c) return null;
  const lin = linearOf(atom.x, v); if (!lin) return null;
  const val = sScale(sNeg(kSum), rdiv(ONE, c)); const vnum = evalSum(val, {}); const vv = R(Math.round(vnum * 1e9), 1000000000);
  if ((atom.f === "sin" || atom.f === "cos") && (vnum > 1 + 1e-12 || vnum < -1 - 1e-12)) { steps.push(`${atom.f}(u) = ${printSum(val)} nằm ngoài [-1; 1] nên vô nghiệm.`); return "none"; }
  let alpha: Sum | null = null;
  for (const d of TRIG_DEG[atom.f]) { const t = fnSum(atom.f, sScale(sPi(), R(d, 180))); if (sumKey(t) === sumKey(val)) { alpha = sScale(sPi(), R(d, 180)); break; } }
  const alphaTxt = alpha ? printSum(alpha) : `${atom.f === "sin" ? "asin" : atom.f === "cos" ? "acos" : atom.f === "tan" ? "atan" : "acot"}(${printSum(val)})`;
  const K = sVar("k"); const twoPiK = sScale(sMul(K, sPi()), R(2)); const piK = sMul(K, sPi());
  const U = atom.x; const inv = rdiv(ONE, lin.a);
  const toX = (u: Sum) => sScale(sAdd(u, sNeg(lin.b)), inv);
  steps.push(`Đặt u = ${printSum(U)}. Phương trình ${atom.f}(u) = ${printSum(val)} ⇒ góc cơ bản α = ${alphaTxt}.`);
  let alphaS: Sum;
  if (alpha) alphaS = alpha;
  else if (atom.f === "cot") return null;
  else alphaS = fnSum(atom.f === "sin" ? "asin" : atom.f === "cos" ? "acos" : "atan", val);
  let sols: Sum[] = [];
  if (atom.f === "sin") sols = [toX(sAdd(alphaS, twoPiK)), toX(sAdd(sAdd(sPi(), sNeg(alphaS)), twoPiK))];
  else if (atom.f === "cos") sols = [toX(sAdd(alphaS, twoPiK)), toX(sAdd(sNeg(alphaS), twoPiK))];
  else sols = [toX(sAdd(alphaS, piK))];
  steps.push(atom.f === "sin" ? "sin u = sin α ⇔ u = α + k2π hoặc u = π − α + k2π (k ∈ ℤ)" : atom.f === "cos" ? "cos u = cos α ⇔ u = ±α + k2π (k ∈ ℤ)" : `${atom.f} u = ${atom.f} α ⇔ u = α + kπ (k ∈ ℤ)`);
  if (!alpha) steps.push("(α không phải góc đặc biệt: giá trị ghi dưới dạng ký hiệu, kiểm tra bằng số.)");
  const text = sols.map((s) => `${v} = ${printSum(s)}`);
  const check = (k: number) => sols.map((s) => { const x = evalSum(s, { k }); return x; });
  // đồng thời phục hồi f để kiểm tra
  return { text, check };
}
function solveCore(S: Sum, v: string, steps: string[], excl: (x: number) => boolean): { roots: Root[]; exactAll: boolean; fnum: (x: number) => number; none?: boolean } {
  const fnum = (x: number) => evalSum(S, { [v]: x });
  const rf = sumToRF(S, v);
  if (rf) {
    const r = rfReduce(rf); const N = ptrim(r.n);
    if (!N.length) return { roots: [], exactAll: true, fnum, none: false };
    if (N.length === 1) { steps.push("Sau khi quy đồng, tử số là hằng số khác 0 nên phương trình vô nghiệm."); return { roots: [], exactAll: true, fnum, none: true }; }
    const poly = primitive(N).p; steps.push(`Quy đồng, rút gọn, đưa về phương trình: ${pstr(poly, v)} = 0`);
    const { roots, rest } = rationalRoots(poly); const out: Root[] = []; let exactAll = true;
    if (roots.length) steps.push(`Nghiệm hữu tỉ (thử ước của hệ số tự do chia ước của hệ số cao nhất): ${roots.map((x) => `${v} = ${rstr(x.r)}${x.m > 1 ? ` (bội ${x.m})` : ""}`).join("; ")}`);
    for (const { r: rt } of roots) out.push({ text: rstr(rt), num: rnum(rt), exact: true });
    const rr = ptrim(rest);
    if (rr.length === 3) {
      steps.push(`Phần còn lại: ${pstr(rr, v)} = 0, Δ = b² − 4ac = ${rstr(rsub(rmul(rr[1], rr[1]), rmul(R(4), rmul(rr[2], rr[0]))))}`);
      const q = quadraticRoots(rr);
      if (Array.isArray(q)) for (const s of q) out.push({ text: `${printSum(s)} (≈ ${fmt(evalSum(s, {}))})`, num: evalSum(s, {}), exact: true }); else steps.push("Δ < 0 nên phần này không có nghiệm thực.");
    } else if (rr.length > 3) {
      const ap = realRootsApprox(rr); exactAll = false;
      steps.push(`Phần còn lại bậc ${rr.length - 1} không phân tích được bằng nghiệm hữu tỉ: tìm nghiệm thực bằng phương pháp chia đôi (GẦN ĐÚNG).`);
      for (const x of ap) out.push({ text: `≈ ${fmt(x)}`, num: x, exact: false });
    }
    out.sort((a, b) => a.num - b.num);
    return { roots: out.filter((x) => !excl(x.num)), exactAll, fnum };
  }
  // thử công thức lượng giác (làm ở nơi gọi) hoặc số
  const out: Root[] = []; const lo = -30, hi = 30, step = 0.01; let prev = fnum(lo);
  for (let x = lo + step; x <= hi; x += step) {
    const cur = fnum(x);
    if (isFin(prev) && isFin(cur) && prev * cur <= 0) {
      let a = x - step, b = x, fa = prev; for (let i = 0; i < 80; i++) { const m = (a + b) / 2, fm = fnum(m); if (fa * fm <= 0) b = m; else { a = m; fa = fm; } }
      const r = (a + b) / 2;
      if (Math.abs(fnum(r)) < 1e-7 && !excl(r) && (!out.length || Math.abs(out[out.length - 1].num - r) > 1e-6)) {
        let done = false;
        for (let d = 1; d <= 60 && !done; d++) { const nn = Math.round(r * d); if (Math.abs(r - nn / d) < 1e-8) { try { if (sIsZero(sSubst(S, v, sConst(R(nn, d))))) { out.push({ text: rstr(R(nn, d)), num: nn / d, exact: true }); done = true; } } catch { /* bỏ qua */ } break; } }
        if (!done) out.push({ text: `≈ ${fmt(Number(r.toFixed(8)))}`, num: r, exact: false });
      }
    }
    prev = cur;
  }
  steps.push("Phương trình không phải dạng đa thức/phân thức: tìm nghiệm bằng phương pháp số trên [-30; 30] (GẦN ĐÚNG, có thể bỏ sót nghiệm ngoài khoảng này).");
  return { roots: out, exactAll: false, fnum };
}
export function opSolve(eq: string, vIn?: string): MathResult {
  const { l, r, op } = splitEq(eq); if (op !== "=") return opInequality(eq, vIn);
  const L = parse(l), Rr = parse(r); const f = sub(L, Rr); const v = pickVar(f, vIn);
  const free = astVars(f); if (free.size > 1) throw new MathError(`Phương trình có nhiều biến (${[...free].join(", ")}); hãy chỉ rõ biến cần giải hoặc dùng hệ phương trình`);
  const steps = [`Phương trình: ${show(L, v)} = ${show(Rr, v)}`];
  let S = toSum(f); const dens: Node[] = []; collectDen(f, dens);
  const dpolys = dens.map((d) => sumToPoly(toSum(d), v)).filter((x): x is P => !!x);
  const dnodes = dens.map((d) => toSum(d));
  const excl = (x: number) => dnodes.some((d) => { try { return Math.abs(evalSum(d, { [v]: x })) < 1e-9; } catch { return false; } });
  const dcond = dpolys.flatMap((p) => rationalRoots(p).roots.map((x) => rstr(x.r)));
  if (dcond.length) steps.push(`Điều kiện xác định: ${[...new Set(dcond)].map((x) => `${v} ≠ ${x}`).join(", ")}`);
  const tr = trigSolve(S, v, steps);
  if (tr === "none") return { op: "solve", ok: true, input: eq, answer: "Vô nghiệm", exact: true, steps, verification: { method: "giá trị lượng giác nằm ngoài [-1;1]", passed: true, detail: "" }, notes: [] };
  if (tr) {
    let bad = 0, n = 0;
    for (const k of [-2, -1, 0, 1, 2]) for (const x of tr.check(k)) { n++; const y = evalSum(S, { [v]: x }); if (!(Math.abs(y) < 1e-8)) bad++; }
    steps.push("Kết quả: " + tr.text.join(" hoặc ") + " (k ∈ ℤ)");
    return { op: "solve", ok: true, input: eq, answer: tr.text.join(" hoặc ") + " (k ∈ ℤ)", exact: true, steps, verification: { method: "thế nghiệm với k = -2…2 vào phương trình gốc", passed: bad === 0, detail: `${n - bad}/${n} thỏa` }, notes: [] };
  }
  const sol = solveCore(S, v, steps, excl);
  const excluded = [] as string[];
  if (!sol.roots.length && !sol.none) { if (S.size === 0) { return { op: "solve", ok: true, input: eq, answer: "Mọi giá trị của biến thuộc tập xác định đều là nghiệm (hai vế đồng nhất bằng nhau)", exact: true, steps, verification: { method: "hai vế rút gọn giống nhau", passed: true, detail: "" }, notes: [] }; } }
  // loại nghiệm ngoại lai (thuộc điều kiện mẫu) – thông báo
  const rfAll = sumToRF(S, v);
  if (rfAll && dpolys.length) { const r = rfReduce(rfAll); const N = ptrim(r.n); if (N.length > 1) for (const { r: rt } of rationalRoots(primitive(N).p).roots) { const x = rnum(rt); if (excl(x)) excluded.push(rstr(rt)); } }
  if (excluded.length) steps.push(`Loại nghiệm ${[...new Set(excluded)].join(", ")} vì làm mẫu bằng 0 (nghiệm ngoại lai).`);
  // kiểm chứng: thế vào phương trình gốc + quét đổi dấu
  let bad = 0; for (const x of sol.roots) { const y = evalNode(f, { [v]: x.num }); if (!(isFin(y) && Math.abs(y) < 1e-6 * (1 + Math.abs(x.num)))) bad++; }
  let missed = 0; { let prev = evalNode(f, { [v]: -50 }); for (let x = -49.99; x <= 50; x += 0.01) { const cur = evalNode(f, { [v]: x }); if (isFin(prev) && isFin(cur) && prev * cur < 0 && Math.abs(cur - prev) < 1) { if (!sol.roots.some((rt) => Math.abs(rt.num - x) < 0.05)) missed++; } prev = cur; } }
  const answer = sol.roots.length ? sol.roots.map((x) => (x.text.startsWith("≈") ? `${v} ${x.text}` : `${v} = ${x.text}`)).join("; ") : "Phương trình vô nghiệm (trong tập số thực)";
  steps.push(`Kết quả: ${answer}`);
  const passed = bad === 0 && missed === 0;
  return { op: "solve", ok: true, input: eq, answer, exact: sol.exactAll, steps, verification: { method: "thế từng nghiệm vào phương trình gốc + quét đổi dấu trên [-50; 50]", passed, detail: `${sol.roots.length - bad}/${sol.roots.length} nghiệm thỏa${missed ? `; có ${missed} chỗ đổi dấu chưa có nghiệm tương ứng` : "; không thấy chỗ đổi dấu bị bỏ sót"}` }, notes: sol.exactAll ? [] : ["Có nghiệm gần đúng (số)."], data: { roots: sol.roots.map((x) => x.num) } };
}
export function opInequality(ineq: string, vIn?: string): MathResult {
  const { l, r, op } = splitEq(ineq); const f = sub(parse(l), parse(r)); const v = pickVar(f, vIn);
  const S = toSum(f); const rf = sumToRF(S, v); if (!rf) throw new MathError("Chỉ hỗ trợ bất phương trình đa thức/phân thức");
  const red = rfReduce(rf); const N = ptrim(red.n), D = ptrim(red.d);
  const dens: Node[] = []; collectDen(f, dens); const dpol: P[] = dens.map((d) => sumToPoly(toSum(d), v)).filter((x): x is P => !!x);
  const steps = [`Bất phương trình: ${show(parse(l), v)} ${op} ${show(parse(r), v)}`, `Chuyển vế, quy đồng: ${showFinal(S, v)} ${op} 0`];
  const crit: { x: number; t: string; den: boolean }[] = [];
  const addRoots = (p: P, den: boolean) => { if (p.length < 2) return; const { roots, rest } = rationalRoots(primitive(p).p); for (const rr of roots) crit.push({ x: rnum(rr.r), t: rstr(rr.r), den });
    const q = ptrim(rest); if (q.length === 3) { const qq = quadraticRoots(q); if (Array.isArray(qq)) for (const s of qq) crit.push({ x: evalSum(s, {}), t: printSum(s), den }); } else if (q.length > 3) for (const x of realRootsApprox(q)) crit.push({ x, t: fmt(x), den }); };
  addRoots(N, false); addRoots(D, true); for (const p of dpol) addRoots(p, true);
  const pts: typeof crit = []; for (const c of crit.sort((a, b) => a.x - b.x)) { const same = pts.find((p) => Math.abs(p.x - c.x) < 1e-9); if (same) same.den = same.den || c.den; else pts.push({ ...c }); }
  steps.push(`Các điểm tới hạn (nghiệm của tử và mẫu): ${pts.map((p) => p.t + (p.den ? " (mẫu)" : "")).join(", ") || "không có"}`);
  const fv = (x: number) => evalSum(S, { [v]: x });
  const want = (y: number) => (op === "<" ? y < 0 : op === ">" ? y > 0 : op === "≤" ? y <= 0 : y >= 0);
  const bounds = [-Infinity, ...pts.map((p) => p.x), Infinity]; const intervals: string[] = [];
  const parts: { lo: number; hi: number; ok: boolean }[] = [];
  for (let i = 0; i < bounds.length - 1; i++) { const lo = bounds[i], hi = bounds[i + 1]; const m = lo === -Infinity && hi === Infinity ? 0 : lo === -Infinity ? hi - 1 : hi === Infinity ? lo + 1 : (lo + hi) / 2; const y = fv(m); parts.push({ lo, hi, ok: isFin(y) && want(y) }); steps.push(`  Trên (${lo === -Infinity ? "-∞" : fmt(lo)}; ${hi === Infinity ? "+∞" : fmt(hi)}): f(${fmt(m)}) = ${fmt(y)} → ${want(y) ? "thỏa" : "không thỏa"}`); }
  // gộp: khoảng + điểm tới hạn thỏa (nếu không phải điểm mẫu và dấu bằng)
  const incl = (i: number) => (op === "≤" || op === "≥") && !pts[i].den && Math.abs(fv(pts[i].x)) < 1e-9;
  const segs: { a: number; b: number; ai: boolean; bi: boolean; at: string; bt: string }[] = [];
  const name = (i: number) => (i < 0 ? "-∞" : i >= pts.length ? "+∞" : pts[i].t);
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].ok) { const prev = segs[segs.length - 1]; const ai = i - 1 >= 0 && incl(i - 1); const bi = i < pts.length && incl(i);
      if (prev && prev.b === i - 1 + 0 && false) { /* không gộp */ }
      segs.push({ a: i - 1, b: i, ai, bi, at: name(i - 1), bt: name(i) }); }
  }
  // gộp các đoạn liền nhau qua điểm tới hạn thuộc tập nghiệm
  const merged: typeof segs = [];
  for (const sg of segs) { const last = merged[merged.length - 1]; if (last && last.b === sg.a && last.bi && sg.ai) { last.b = sg.b; last.bi = sg.bi; last.bt = sg.bt; } else merged.push({ ...sg }); }
  for (const sg of merged) intervals.push(`${sg.a < 0 ? "(" : sg.ai ? "[" : "("}${sg.at}; ${sg.b >= pts.length ? "+∞)" : sg.bi ? sg.bt + "]" : sg.bt + ")"}`);
  const isolated: string[] = []; if (op === "≤" || op === "≥") pts.forEach((p, i) => { if (incl(i) && !merged.some((sg) => (sg.a <= i && sg.b >= i + 1) || sg.a === i || sg.b === i)) isolated.push(`{${p.t}}`); });
  const answer = [...intervals, ...isolated].join(" ∪ ") || "Vô nghiệm (không có giá trị nào thỏa)";
  steps.push(`Tập nghiệm: ${answer}`);
  // kiểm chứng: lấy mẫu số 400 điểm và so với tập nghiệm
  let bad = 0, n = 0;
  const inSet = (x: number) => merged.some((sg) => { const lo = sg.a < 0 ? -Infinity : pts[sg.a].x, hi = sg.b >= pts.length ? Infinity : pts[sg.b].x; return (x > lo || (sg.ai && Math.abs(x - lo) < 1e-12)) && (x < hi || (sg.bi && Math.abs(x - hi) < 1e-12)); }) || pts.some((p, i) => incl(i) && Math.abs(p.x - x) < 1e-12);
  for (let x = -20.013; x <= 20; x += 0.0997) { const y = fv(x); if (!isFin(y)) continue; n++; if (want(y) !== inSet(x)) bad++; }
  return { op: "inequality", ok: true, input: ineq, answer, exact: pts.every((p) => !/^[0-9.\-]+$/.test(p.t) || true), steps, verification: { method: `lấy mẫu ${n} điểm trên [-20; 20], so tập nghiệm với dấu thực của biểu thức`, passed: bad === 0, detail: bad === 0 ? "khớp" : `${bad} điểm lệch` }, notes: [] };
}

// ---------- HỆ PHƯƠNG TRÌNH TUYẾN TÍNH ----------
export function opSystem(eqs: string[]): MathResult {
  if (eqs.length < 2 || eqs.length > 4) throw new MathError("Hỗ trợ hệ 2 đến 4 phương trình bậc nhất");
  const rows: { co: Record<string, Rat>; k: Rat }[] = []; const vars = new Set<string>();
  for (const e of eqs) {
    const { l, r, op } = splitEq(e); if (op !== "=") throw new MathError("Hệ phương trình cần dấu =");
    const S = toSum(sub(parse(l), parse(r))); const co: Record<string, Rat> = {}; let k = ZERO;
    for (const t of S.values()) { const ks = Object.keys(t.m); if (!ks.length) { k = rneg(t.c); continue; } if (ks.length === 1 && req(t.m[ks[0]], ONE) && atomOf(ks[0]).k === "var") { const nm = (atomOf(ks[0]) as { n: string }).n; co[nm] = radd(co[nm] ?? ZERO, t.c); vars.add(nm); } else throw new MathError("Chỉ hỗ trợ hệ phương trình bậc nhất"); }
    rows.push({ co, k });
  }
  const vs = [...vars].sort(); if (vs.length > 4) throw new MathError("Quá nhiều biến");
  const m = rows.map((r) => [...vs.map((x) => r.co[x] ?? ZERO), r.k]); const steps = ["Hệ phương trình: " + eqs.join("; "), `Biến: ${vs.join(", ")}. Dùng phương pháp khử Gauss trên ma trận hệ số mở rộng.`];
  const nR = m.length, nC = vs.length; let rank = 0; const piv: number[] = [];
  for (let c = 0; c < nC && rank < nR; c++) {
    let p = rank; while (p < nR && rzero(m[p][c])) p++; if (p === nR) continue; [m[rank], m[p]] = [m[p], m[rank]];
    const pv = m[rank][c]; m[rank] = m[rank].map((x) => rdiv(x, pv));
    for (let i = 0; i < nR; i++) if (i !== rank && !rzero(m[i][c])) { const f = m[i][c]; m[i] = m[i].map((x, j) => rsub(x, rmul(f, m[rank][j]))); }
    piv.push(c); rank++;
  }
  for (let i = rank; i < nR; i++) if (!rzero(m[i][nC])) return { op: "system", ok: true, input: eqs.join("; "), answer: "Hệ vô nghiệm", exact: true, steps: [...steps, "Có hàng 0 = số khác 0: vô nghiệm."], verification: { method: "khử Gauss", passed: true, detail: "mâu thuẫn" }, notes: [] };
  if (rank < nC) return { op: "system", ok: true, input: eqs.join("; "), answer: "Hệ có vô số nghiệm (số phương trình độc lập ít hơn số biến)", exact: true, steps, verification: { method: "hạng ma trận", passed: true, detail: `hạng = ${rank} < ${nC}` }, notes: [] };
  const sol: Record<string, Rat> = {}; piv.forEach((c, i) => { sol[vs[c]] = m[i][nC]; });
  const answer = vs.map((x) => `${x} = ${rstr(sol[x])}`).join("; ");
  steps.push("Kết quả: " + answer);
  let bad = 0; for (const e of eqs) { const { l, r } = splitEq(e); const env: Record<string, number> = {}; for (const x of vs) env[x] = rnum(sol[x]); if (!close(evalNode(parse(l), env), evalNode(parse(r), env), 1e-9)) bad++; }
  return { op: "system", ok: true, input: eqs.join("; "), answer, exact: true, steps, verification: { method: "thế nghiệm vào từng phương trình gốc", passed: bad === 0, detail: `${eqs.length - bad}/${eqs.length} phương trình thỏa` }, notes: [], data: { solution: Object.fromEntries(vs.map((x) => [x, rnum(sol[x])])) } };
}

// ---------- Điểm vào chung ----------
export type MathArgs = { op: string; expression?: string; variable?: string; at?: string; from?: string; to?: string; direction?: string; order?: number; equations?: string[]; vars?: Record<string, string> };
export function runMath(a: MathArgs): MathResult {
  resetAtoms();
  const input = a.expression ?? (a.equations ?? []).join("; ");
  try {
    switch (a.op) {
      case "derivative": return opDerivative(need(a.expression), a.variable, a.order ?? 1, a.at);
      case "integral": return opIntegral(need(a.expression), a.variable, a.from, a.to);
      case "limit": return opLimit(need(a.expression), a.variable, a.to ?? a.at ?? "", a.direction ?? "both");
      case "solve": return opSolve(need(a.expression), a.variable);
      case "inequality": return opInequality(need(a.expression), a.variable);
      case "system": return opSystem(a.equations ?? []);
      case "simplify": return opSimplify(need(a.expression));
      case "evaluate": return opEvaluate(need(a.expression), a.vars ?? {});
      default: throw new MathError(`Phép toán không hỗ trợ: ${a.op}`);
    }
  } catch (e) {
    if (e instanceof MathError) return { op: a.op, ok: false, input, answer: "", exact: false, steps: [], verification: { method: "", passed: null, detail: "" }, notes: [], error: e.message };
    return { op: a.op, ok: false, input, answer: "", exact: false, steps: [], verification: { method: "", passed: null, detail: "" }, notes: [], error: "Lỗi nội bộ khi tính: " + (e as Error).message };
  }
}
function need(s?: string): string { if (!s || !s.trim()) throw new MathError("Thiếu biểu thức"); return s; }
export { rfloor, babs, polyPow, neg, sym };
