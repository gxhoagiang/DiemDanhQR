// "Bộ não" (Orchestrator): vòng lặp mô hình ↔ công cụ → công cụ chạy bằng code → mô hình viết câu trả lời → kiểm chứng.
// Không chứa chi tiết riêng của nhà cung cấp AI: mọi thứ đó nằm ở adapter.ts.
import { allowedTools, runTool, type ToolCtx, type ToolDef } from "./tools.ts";
import { evidenceSet, findInconsistencies, findUnsupportedNumbers } from "./verify.ts";
import type { ModelAdapter, ToolSpec, Turn } from "./adapter.ts";

// Giới hạn cứng để không có vòng lặp vô hạn và để chặn chi phí: tối đa maxRounds+1 lần gọi mô hình (+1 lần thử lại), maxToolCalls lần chạy công cụ.
export const BRAIN = { maxRounds: 4, maxCallsPerRound: 4, maxToolCalls: 8, maxResultChars: 14000 };

export type Scope = { from?: string; to?: string; class?: string; kind?: string; student?: string };
export type BrainResult =
  | { ok: true; text: string; tools: string[]; verified: boolean; fallback: boolean; tokensIn: number; tokensOut: number; scope: Scope | null; asOf: string | null; pages: string[]; steps: Step[]; modelCalls: number }
  | { ok: false; upstream: number; code: "upstream" | "empty" | "too_many_rounds"; kind?: "config" | "quota" | "busy" | "upstream" };
export type Step = { tool: string; ok: boolean; ms: number }; // nhật ký thật của nhiệm vụ: không chứa nội dung, chỉ tên công cụ/kết quả/thời gian

const PAGE_OF: Record<string, string> = { get_attendance_overview: "dashboard", get_attendance_summary: "stats", get_class_attendance_stats: "stats", get_attendance_trend: "stats", compare_periods: "stats", list_students_needing_attention: "stats", get_student_attendance: "students", search_students: "students" };
const TRUNC_WORDS = /rút gọn|hiển thị|cắt bớt|một phần|đầu tiên|giới hạn|top/i;
const NO_DATA_TEXT = "Hiện tại mình chưa truy xuất được dữ liệu cần thiết để đưa ra kết quả chính xác. Bạn thử hỏi cụ thể hơn (khoảng thời gian, lớp) hoặc xem trang Thống kê / Tổng quan.";

function scopeFrom(results: unknown[]): { scope: Scope | null; asOf: string | null } {
  for (let i = results.length - 1; i >= 0; i--) {
    const r = results[i] as { scope?: Record<string, unknown>; as_of?: string; học_sinh?: { code?: string } };
    if (!r || typeof r !== "object" || (!r.scope && !r.học_sinh)) continue;
    const sc: Scope = {};
    const s = r.scope ?? {};
    if (typeof s.from === "string") sc.from = s.from;
    if (typeof s.to === "string") sc.to = s.to;
    if (typeof s.class === "string" && s.class !== "tất cả") sc.class = s.class;
    if (typeof s.kind === "string" && s.kind !== "cả hai") sc.kind = s.kind;
    if (typeof r.học_sinh?.code === "string") sc.student = r.học_sinh.code;
    return { scope: sc, asOf: typeof r.as_of === "string" ? r.as_of : null };
  }
  return { scope: null, asOf: null };
}
const isTruncated = (results: unknown[]) => results.some((x) => {
  const r = x as Record<string, unknown>;
  const shown = (r.số_em_hiển_thị ?? (Array.isArray(r.học_sinh) ? r.học_sinh.length : null)) as number | null;
  const tot = (r.tổng_số_em_thỏa_điều_kiện ?? r.tổng_số_em_vắng_liên_tiếp_từ_3_buổi ?? r.tổng_số_khớp) as number | null;
  return r.chi_tiết_bị_cắt_bớt === true || (typeof shown === "number" && typeof tot === "number" && tot > shown);
});

// Câu trả lời có nhắc tới nghiệp vụ giáo xứ hay không (dùng ở chế độ đa năng để biết khi nào phải chặt chẽ về số liệu)
const DOMAIN = /chuyên cần|điểm danh|buổi|học sinh|\blớp\b|vắng|HS\d{3,}|thiếu nhi|sinh hoạt|giáo lý/i;

export async function runBrain(o: {
  system: string; history: Turn[]; defs: ToolDef[]; ctx: ToolCtx; adapter: ModelAdapter; signal: AbortSignal; maxOutputTokens: number; userTexts: string[]; knowledgeText?: string;
  general?: boolean; // chế độ đa năng: câu trả lời kiến thức chung/toán/lập trình có số mà không cần công cụ
}): Promise<BrainResult> {
  const defs = allowedTools(o.defs, o.ctx.role);
  const specs: ToolSpec[] = defs.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
  const turns: Turn[] = [...o.history];
  const used: string[] = [];
  const steps: Step[] = [];
  const results: unknown[] = [];
  let tin = 0, tout = 0, retried = false, modelCalls = 0, toolRuns = 0;

  const done = (text: string, verified: boolean, fallback: boolean): BrainResult => {
    const { scope, asOf } = scopeFrom(results);
    const pages = [...new Set(used.map((n) => PAGE_OF[n]).filter(Boolean))].slice(0, 2);
    return { ok: true, text, tools: used, verified, fallback, tokensIn: tin, tokensOut: tout, scope, asOf, pages, steps, modelCalls };
  };

  for (let round = 0; round <= BRAIN.maxRounds; round++) {
    modelCalls++;
    const g = await o.adapter.generate({ system: o.system, turns, tools: round < BRAIN.maxRounds ? specs : undefined, maxOutputTokens: o.maxOutputTokens, signal: o.signal }); // vòng cuối: không cho gọi thêm công cụ, buộc trả lời
    if (!g.ok) return { ok: false, upstream: g.status, code: "upstream", kind: g.kind };
    tin += g.usage.in; tout += g.usage.out;

    if (g.toolCalls.length && round < BRAIN.maxRounds) {
      turns.push({ role: "assistant", text: g.text, toolCalls: g.toolCalls, providerState: g.providerState });
      const rs: { name: string; result: unknown }[] = [];
      for (const c of g.toolCalls.slice(0, BRAIN.maxCallsPerRound)) {
        if (toolRuns >= BRAIN.maxToolCalls) { rs.push({ name: c.name, result: { error: "Đã đạt giới hạn số lần tra cứu cho một câu hỏi. Hãy trả lời bằng dữ liệu đã có." } }); steps.push({ tool: c.name, ok: false, ms: 0 }); continue; }
        toolRuns++;
        const t = await runTool(o.defs, c.name, c.args, o.ctx);
        used.push(c.name); steps.push({ tool: c.name, ok: t.ok, ms: t.ms });
        results.push(t.result);
        let json = JSON.stringify(t.result);
        if (json.length > BRAIN.maxResultChars) json = JSON.stringify({ error: "Kết quả quá dài. Hãy hỏi phạm vi nhỏ hơn.", summary_text: String((t.result as { summary_text?: unknown }).summary_text ?? "") });
        rs.push({ name: c.name, result: JSON.parse(json) });
      }
      turns.push({ role: "tool", results: rs });
      continue;
    }

    const text = g.text;
    if (!text) return { ok: false, upstream: 200, code: g.toolCalls.length ? "too_many_rounds" : "empty" };
    // Có dùng công cụ: số phải khớp kết quả công cụ (hoặc câu hỏi). Không dùng công cụ: được dùng số trong tài liệu hướng dẫn.
    const bad = findUnsupportedNumbers(text, evidenceSet(results, used.length ? o.userTexts : [...o.userTexts, o.knowledgeText ?? ""]));

    if (!used.length) {
      // Không gọi công cụ mà vẫn nêu số liệu lạ → không được tin. Chế độ đa năng: chỉ áp dụng khi câu trả lời nói về nghiệp vụ giáo xứ (toán/lập trình thuần được phép có số).
      const strict = !o.general || DOMAIN.test(text) || DOMAIN.test(o.userTexts[o.userTexts.length - 1] ?? "");
      if (!bad.length || !strict) return done(text, false, false);
      if (!retried && round < BRAIN.maxRounds) {
        retried = true;
        turns.push({ role: "assistant", text }, { role: "user", text: `Câu trả lời trên nêu số liệu (${bad.join(", ")}) mà bạn chưa lấy từ công cụ. Nếu cần số liệu thật, hãy gọi công cụ phù hợp; nếu không thì trả lời KHÔNG kèm số liệu.` });
        continue;
      }
      return done(NO_DATA_TEXT, false, true);
    }

    const incons = findInconsistencies(results);
    if (incons.length) return done("Mình phát hiện số liệu truy vấn không nhất quán nên không đưa ra kết luận để tránh sai. Bạn thử hỏi lại hoặc đối chiếu ở trang Thống kê, và báo quản trị viên nếu lặp lại.", false, true);

    if (!bad.length) {
      let out = text;
      if (isTruncated(results) && !TRUNC_WORDS.test(text)) out += "\n\n(Lưu ý: danh sách/chi tiết trên đã được rút gọn, chưa phải toàn bộ.)";
      return done(out, true, false);
    }
    if (!retried && round < BRAIN.maxRounds) {
      retried = true;
      turns.push({ role: "assistant", text }, { role: "user", text: `Câu trả lời trên có số liệu không có trong kết quả công cụ: ${bad.join(", ")}. Hãy viết lại, chỉ dùng đúng các số có trong kết quả công cụ (không tự cộng/trừ/tính; cần phép tính thì dùng công cụ calculate), hoặc gọi lại công cụ nếu cần.` });
      continue;
    }
    // Vẫn không khớp: không đưa số chưa kiểm chứng cho người dùng; hiển thị số liệu gốc do code tạo ra
    const lines = results.map((x) => (x as { summary_text?: string }).summary_text).filter((x): x is string => Boolean(x));
    return done(`Mình chưa thể xác nhận chắc chắn các con số trong câu trả lời, nên chỉ đưa số liệu gốc từ hệ thống:\n${lines.map((l) => "- " + l).join("\n") || "- (không có số liệu)"}`, false, true);
  }
  return { ok: false, upstream: 200, code: "too_many_rounds" };
}
