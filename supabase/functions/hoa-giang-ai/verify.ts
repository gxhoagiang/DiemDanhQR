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
