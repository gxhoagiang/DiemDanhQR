// Math Engine – BỘ ĐỊNH TUYẾN + TRÌNH BÀY LỜI GIẢI (tiếng Việt).
// routeMath: nhận diện câu hỏi toán rõ ràng → gọi thẳng thuật toán nội bộ (không tốn lượt Gemini).
import { type MathArgs, type MathResult, runMath } from "./math_ops.ts";

const HAS_MATH = /[0-9^+\-*/()=<>≤≥]|sin|cos|tan|cot|ln|exp|sqrt|\bpi\b/i;
const strip = (s: string) => s.trim().replace(/[?.!。]+$/g, "").replace(/\s*(bằng|là|được)\s+(bao nhiêu|mấy)\s*$/i, "").replace(/[?.!。]+$/g, "").replace(/\s*(nhé|nha|giúp mình|giúp tôi|giúp em|đi)$/i, "").trim();
const dropLead = (s: string) => s.replace(/^(hàm số\s+)?(y|f\(x\)|f\s*\(\s*[a-z]\s*\))\s*=\s*/i, "").trim();

export function routeMath(text: string): MathArgs | null {
  const t0 = text.trim().replace(/\s+/g, " ");
  if (!t0 || t0.length > 300) return null;
  const t = strip(t0.replace(/^(hãy|vui lòng|cho mình hỏi|cho em hỏi|bạn hãy)\s+/i, ""));
  let m: RegExpMatchArray | null;

  // đạo hàm
  if ((m = t.match(/^(?:tính\s+)?đạo hàm(?:\s+cấp\s+(\d))?(?:\s+của)?(?:\s+hàm số)?\s*:?\s*(.+)$/i))) {
    let expr = strip(m[2]); let at: string | undefined;
    const am = expr.match(/^(.*?)\s+tại\s+(?:x\s*=\s*)?(-?[0-9.\/pi]+)$/i); if (am) { expr = am[1]; at = am[2]; }
    expr = dropLead(expr); if (!HAS_MATH.test(expr)) return null;
    return { op: "derivative", expression: expr, order: m[1] ? Number(m[1]) : 1, at };
  }
  // tích phân xác định: "tích phân của f từ a đến b" | "tích phân từ a đến b của f"
  if ((m = t.match(/^(?:tính\s+)?tích phân(?:\s+của)?\s+(.+?)\s+từ\s+(.+?)\s+đến\s+(.+)$/i))) {
    const expr = dropLead(strip(m[1]).replace(/\s*d[xyt]$/i, "")); if (!HAS_MATH.test(expr)) return null;
    return { op: "integral", expression: expr, from: m[2].trim(), to: strip(m[3]) };
  }
  if ((m = t.match(/^(?:tính\s+)?tích phân\s+từ\s+(.+?)\s+đến\s+(.+?)\s+của\s+(.+)$/i))) {
    const expr = dropLead(strip(m[3]).replace(/\s*d[xyt]$/i, "")); if (!HAS_MATH.test(expr)) return null;
    return { op: "integral", expression: expr, from: m[1].trim(), to: m[2].trim() };
  }
  if ((m = t.match(/^(?:tính\s+)?(?:nguyên hàm|tích phân bất định)(?:\s+của)?\s+(.+)$/i)) || (m = t.match(/^∫\s*(.+)$/))) {
    const expr = dropLead(strip(m[1]).replace(/\s*d[xyt]$/i, "")); if (!HAS_MATH.test(expr)) return null;
    return { op: "integral", expression: expr };
  }
  // giới hạn: "giới hạn của f khi x → a" | "lim f (x→a)"
  if ((m = t.match(/^(?:tính\s+)?(?:giới hạn|lim)(?:\s+của)?\s+(.+?)\s+(?:khi|\(|_)\s*\(?\s*([a-z])\s*(?:→|->|=>|tiến tới|tiến về|dần tới|dần đến|=)\s*([^)]+?)\)?$/i))) {
    const expr = dropLead(strip(m[1])); if (!HAS_MATH.test(expr)) return null;
    const to = m[3].trim().replace(/vô cực|vô cùng/i, "inf").replace(/\^\s*([+-])/, "$1").replace(/\s+/g, "");
    return { op: "limit", expression: expr, variable: m[2].toLowerCase(), to };
  }
  // hệ phương trình
  if ((m = t.match(/^giải hệ(?:\s+phương trình)?\s*:?\s*(.+)$/i))) {
    const eqs = strip(m[1]).split(/\s*(?:;|\bvà\b|\n|,\s*(?=[^()]*=))\s*/i).map((x) => x.replace(/^[{(]|[})]$/g, "").trim()).filter(Boolean);
    if (eqs.length >= 2 && eqs.every((e) => e.includes("="))) return { op: "system", equations: eqs };
    return null;
  }
  // bất phương trình / phương trình
  if ((m = t.match(/^giải\s+(?:bất phương trình|bpt)\s*:?\s*(.+)$/i))) { const e = strip(m[1]); if (/[<>≤≥]/.test(e)) return { op: "inequality", expression: e }; return null; }
  if ((m = t.match(/^giải\s+(?:phương trình|pt)?\s*:?\s*(.+)$/i))) {
    const e = strip(m[1]); if (/[<>≤≥]/.test(e)) return { op: "inequality", expression: e };
    if (e.includes("=") && HAS_MATH.test(e) && !/\s(và|hoặc)\s/i.test(e)) return { op: "solve", expression: e.replace(/\s*(với|trên)\s+.*$/i, "") };
    return null;
  }
  if ((m = t.match(/^(?:rút gọn|khai triển)(?:\s+biểu thức)?\s*:?\s*(.+)$/i))) { const e = strip(m[1]); if (!HAS_MATH.test(e)) return null; return { op: "simplify", expression: e }; }
  if ((m = t.match(/^(?:tính|tính giá trị)\s*:?\s*(.+)$/i))) {
    const e = strip(m[1]);
    if (/^[-+*/^().,0-9\s]*(?:sqrt|sin|cos|tan|ln|exp|abs|pi|e)?[-+*/^().,0-9\sa-z]*$/i.test(e) && /[0-9]/.test(e) && !/[a-z]{4,}(?<!sqrt)(?<!sin)(?<!cos)(?<!tan)(?<!exp)/i.test(e.replace(/sqrt|sin|cos|tan|exp|abs|ln|pi/gi, ""))) {
      if (/[a-df-oq-z]/i.test(e.replace(/sqrt|sin|cos|tan|exp|abs|ln|pi/gi, ""))) return null; // còn biến → để AI xử lý
      return { op: "evaluate", expression: e };
    }
  }
  return null;
}

const tick = (p: boolean | null) => (p === true ? "✓ khớp" : p === false ? "✗ KHÔNG khớp" : "chưa kiểm tra được");
export function composeSolution(r: MathResult, opts: { detailed?: boolean } = {}): string {
  if (!r.ok) return `Không giải được: ${r.error}`;
  const lines: string[] = [];
  const title: Record<string, string> = { derivative: "Đạo hàm", integral: "Tích phân / nguyên hàm", limit: "Giới hạn", solve: "Giải phương trình", inequality: "Giải bất phương trình", system: "Giải hệ phương trình", simplify: "Rút gọn biểu thức", evaluate: "Tính giá trị" };
  lines.push(`**${title[r.op] ?? "Bài toán"}**: ${r.input}`);
  if (opts.detailed !== false) { lines.push("", "**Các bước giải**"); let k = 0; r.steps.forEach((s) => lines.push(s.startsWith("  ") ? `- ${s.trim()}` : `${++k}. ${s}`)); }
  lines.push("", `**Kết quả**: ${r.answer}`);
  if (r.notes.length) lines.push("", ...r.notes.map((n) => `Lưu ý: ${n}`));
  lines.push("", `**Kiểm tra** (${r.verification.method || "—"}): ${tick(r.verification.passed)}${r.verification.detail && r.verification.detail !== "khớp" ? ` — ${r.verification.detail}` : ""}`);
  lines.push("", r.exact ? "Tính bằng thuật toán toán học nội bộ (kết quả chính xác), không do AI đoán." : "Có phần kết quả gần đúng (tính số), đã ghi rõ ở trên.");
  return lines.join("\n");
}
export { runMath };
