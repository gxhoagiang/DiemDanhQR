// "Bộ não": vòng lặp Gemini gọi công cụ (function calling) → công cụ chạy bằng code → Gemini viết câu trả lời → kiểm chứng số liệu.
import { allowedTools, runTool, toGeminiDeclarations, type ToolCtx, type ToolDef } from "./tools.ts";
import { evidenceSet, findInconsistencies, findUnsupportedNumbers } from "./verify.ts";

export const BRAIN = { maxRounds: 4, maxCallsPerRound: 4, maxResultChars: 14000 };

type AI = (payload: Record<string, unknown>, signal: AbortSignal) => Promise<{ status: number; json: unknown }>;
type Part = Record<string, unknown>;
type Content = { role: string; parts: Part[] };

export type Scope = { from?: string; to?: string; class?: string; kind?: string; student?: string };
export type BrainResult =
  | { ok: true; text: string; tools: string[]; verified: boolean; fallback: boolean; tokensIn: number; tokensOut: number; scope: Scope | null; asOf: string | null; pages: string[] }
  | { ok: false; upstream: number; code: "upstream" | "empty" | "too_many_rounds" };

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

const textOf = (c: Content | undefined) => (c?.parts ?? []).filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text as string).join("").trim();
const callsOf = (c: Content | undefined) => (c?.parts ?? []).filter((p) => p.functionCall).map((p) => p.functionCall as { name: string; args?: unknown });

export async function runBrain(o: {
  system: string; history: Content[]; defs: ToolDef[]; ctx: ToolCtx; callAI: AI; signal: AbortSignal; maxOutputTokens: number; userTexts: string[]; knowledgeText?: string;
}): Promise<BrainResult> {
  const defs = allowedTools(o.defs, o.ctx.role);
  const contents: Content[] = [...o.history];
  const used: string[] = [];
  const results: unknown[] = [];
  let tin = 0, tout = 0, retried = false;

  const done = (text: string, verified: boolean, fallback: boolean): BrainResult => {
    const { scope, asOf } = scopeFrom(results);
    const pages = [...new Set(used.map((n) => PAGE_OF[n]).filter(Boolean))].slice(0, 2);
    return { ok: true, text, tools: used, verified, fallback, tokensIn: tin, tokensOut: tout, scope, asOf, pages };
  };

  const call = async (withTools: boolean) => {
    const payload: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: o.system }] },
      contents,
      generationConfig: { maxOutputTokens: o.maxOutputTokens },
    };
    if (withTools && defs.length) payload.tools = toGeminiDeclarations(defs);
    const r = await o.callAI(payload, o.signal);
    const u = (r.json as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } } | null)?.usageMetadata;
    tin += u?.promptTokenCount ?? 0; tout += u?.candidatesTokenCount ?? 0;
    return r;
  };

  for (let round = 0; round <= BRAIN.maxRounds; round++) {
    const r = await call(round < BRAIN.maxRounds); // vòng cuối: không cho gọi thêm công cụ, buộc trả lời
    if (r.status < 200 || r.status >= 300) return { ok: false, upstream: r.status, code: "upstream" };
    const content = (r.json as { candidates?: { content?: Content }[] })?.candidates?.[0]?.content;
    const calls = callsOf(content);

    if (calls.length && round < BRAIN.maxRounds) {
      // Gemini 3 yêu cầu gửi lại NGUYÊN VĂN phần trả lời của mô hình (kể cả thoughtSignature)
      contents.push({ role: "model", parts: content!.parts });
      const responses: Part[] = [];
      for (const c of calls.slice(0, BRAIN.maxCallsPerRound)) {
        const { result } = await runTool(o.defs, c.name, c.args, o.ctx);
        used.push(c.name);
        results.push(result);
        let json = JSON.stringify(result);
        if (json.length > BRAIN.maxResultChars) json = JSON.stringify({ error: "Kết quả quá dài. Hãy hỏi phạm vi nhỏ hơn.", summary_text: String((result as { summary_text?: unknown }).summary_text ?? "") });
        responses.push({ functionResponse: { name: c.name, response: { result: JSON.parse(json) } } });
      }
      contents.push({ role: "user", parts: responses });
      continue;
    }

    const text = textOf(content);
    if (!text) return { ok: false, upstream: 200, code: calls.length ? "too_many_rounds" : "empty" };
    // Có dùng công cụ: số phải khớp kết quả công cụ (hoặc câu hỏi). Không dùng công cụ: được phép dùng số trong tài liệu hướng dẫn.
    const bad = findUnsupportedNumbers(text, evidenceSet(results, used.length ? o.userTexts : [...o.userTexts, o.knowledgeText ?? ""]));

    if (!used.length) {
      // Không gọi công cụ mà vẫn nêu số liệu không có trong câu hỏi/tài liệu hướng dẫn → không được tin
      if (!bad.length) return done(text, false, false);
      if (!retried && round < BRAIN.maxRounds) {
        retried = true;
        contents.push({ role: "model", parts: content!.parts });
        contents.push({ role: "user", parts: [{ text: `Câu trả lời trên nêu số liệu (${bad.join(", ")}) mà bạn chưa lấy từ công cụ. Nếu cần số liệu thật, hãy gọi công cụ phù hợp; nếu không thì trả lời KHÔNG kèm số liệu.` }] });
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
      contents.push({ role: "model", parts: content!.parts });
      contents.push({ role: "user", parts: [{ text: `Câu trả lời trên có số liệu không có trong kết quả công cụ: ${bad.join(", ")}. Hãy viết lại, chỉ dùng đúng các số có trong kết quả công cụ (không tự cộng/trừ/tính), hoặc gọi lại công cụ nếu cần.` }] });
      continue;
    }
    // Vẫn không khớp: không đưa số chưa kiểm chứng cho người dùng; hiển thị số liệu gốc do code tạo ra
    const lines = results.map((x) => (x as { summary_text?: string }).summary_text).filter((x): x is string => Boolean(x));
    return done(`Mình chưa thể xác nhận chắc chắn các con số trong câu trả lời, nên chỉ đưa số liệu gốc từ hệ thống:\n${lines.map((l) => "- " + l).join("\n") || "- (không có số liệu)"}`, false, true);
  }
  return { ok: false, upstream: 200, code: "too_many_rounds" };
}
