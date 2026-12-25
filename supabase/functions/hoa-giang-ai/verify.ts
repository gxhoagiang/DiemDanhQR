// Lớp kiểm chứng: mọi con số trong câu trả lời có dùng dữ liệu phải xuất hiện trong kết quả công cụ (hoặc trong câu hỏi của người dùng).
// Mục đích: chặn AI "bịa" hoặc tự tính nhẩm sai. Số từ 0 đến 10 được bỏ qua (số thứ tự, "2 bước"...).

const norm = (t: string) => t.replace(/^0+(?=\d)/, "").replace(",", ".");

function tokens(text: string): string[] {
  return (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map(norm);
}

export function evidenceSet(results: unknown[], userTexts: string[]): Set<string> {
  const set = new Set<string>();
  const add = (text: string) => tokens(text).forEach((t) => set.add(t));
  for (const r of results) add(JSON.stringify(r));
  userTexts.forEach(add);
  // "2026-12-06" và "06/12" cùng chứa 2026, 12, 06 nên đã được phủ bởi tách số ở trên
  return set;
}

export function findUnsupportedNumbers(reply: string, evidence: Set<string>): string[] {
  // bỏ số thứ tự đầu dòng ("1. ", "12) ")
  const body = reply.split("\n").map((l) => l.replace(/^\s*\d+[.)]\s+/, "")).join("\n");
  const bad: string[] = [];
  for (const t of tokens(body)) {
    const n = Number(t);
    if (Number.isFinite(n) && n <= 10 && !t.includes(".")) continue;
    if (!evidence.has(t) && !bad.includes(t)) bad.push(t);
  }
  return bad;
}

// Phát hiện kết quả công cụ tự mâu thuẫn (lỗi dữ liệu/lỗi logic): đã dự > phải dự, tỷ lệ ngoài 0-100.
export function findInconsistencies(results: unknown[]): string[] {
  const out: string[] = [];
  const walk = (x: unknown, path: string) => {
    if (Array.isArray(x)) { x.forEach((y, i) => walk(y, `${path}[${i}]`)); return; }
    if (!x || typeof x !== "object") return;
    const o = x as Record<string, unknown>;
    for (const [att, req] of [["em_buổi_đã_dự", "em_buổi_phải_dự"], ["buổi_đã_dự", "buổi_phải_dự"], ["đã_dự", "phải_dự"]]) {
      if (typeof o[att] === "number" && typeof o[req] === "number" && (o[att] as number) > (o[req] as number)) out.push(`${path}: ${att} lớn hơn ${req}`);
    }
    for (const [k, val] of Object.entries(o)) {
      if (/tỷ_lệ/.test(k) && typeof val === "number" && (val < 0 || val > 100)) out.push(`${path}.${k} ngoài khoảng 0-100`);
      walk(val, `${path}.${k}`);
    }
  };
  results.forEach((r, i) => walk(r, `kết_quả[${i}]`));
  return out;
}
