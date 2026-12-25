// "Bộ não": vòng lặp Gemini gọi công cụ (function calling) → công cụ chạy bằng code → Gemini viết câu trả lời → kiểm chứng số liệu.
import { allowedTools, runTool, toGeminiDeclarations, type ToolCtx, type ToolDef } from "./tools.ts";
import { evidenceSet, findUnsupportedNumbers } from "./verify.ts";

export const BRAIN = { maxRounds: 4, maxCallsPerRound: 4, maxResultChars: 14000 };

type AI = (payload: Record<string, unknown>, signal: AbortSignal) => Promise<{ status: number; json: unknown }>;
type Part = Record<string, unknown>;
type Content = { role: string; parts: Part[] };

export type BrainResult =
  | { ok: true; text: string; tools: string[]; verified: boolean; fallback: boolean; tokensIn: number; tokensOut: number }
  | { ok: false; upstream: number; code: "upstream" | "empty" | "too_many_rounds" };

const textOf = (c: Content | undefined) => (c?.parts ?? []).filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text as string).join("").trim();
const callsOf = (c: Content | undefined) => (c?.parts ?? []).filter((p) => p.functionCall).map((p) => p.functionCall as { name: string; args?: unknown });

export async function runBrain(o: {
  system: string; history: Content[]; defs: ToolDef[]; ctx: ToolCtx; callAI: AI; signal: AbortSignal; maxOutputTokens: number; userTexts: string[];
}): Promise<BrainResult> {
  const defs = allowedTools(o.defs, o.ctx.role);
  const contents: Content[] = [...o.history];
  const used: string[] = [];
  const results: unknown[] = [];
  let tin = 0, tout = 0, retried = false;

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
    if (!used.length) return { ok: true, text, tools: used, verified: false, fallback: false, tokensIn: tin, tokensOut: tout };

    const bad = findUnsupportedNumbers(text, evidenceSet(results, o.userTexts));
    if (!bad.length) return { ok: true, text, tools: used, verified: true, fallback: false, tokensIn: tin, tokensOut: tout };
    if (!retried && round < BRAIN.maxRounds) {
      retried = true;
      contents.push({ role: "model", parts: content!.parts });
      contents.push({ role: "user", parts: [{ text: `Câu trả lời trên có số liệu không có trong kết quả công cụ: ${bad.join(", ")}. Hãy viết lại, chỉ dùng đúng các số có trong kết quả công cụ (không tự cộng/trừ/tính), hoặc gọi lại công cụ nếu cần.` }] });
      continue;
    }
    // Vẫn không khớp: không đưa số chưa kiểm chứng cho người dùng; hiển thị số liệu gốc do code tạo ra
    const lines = results.map((x) => (x as { summary_text?: string }).summary_text).filter((x): x is string => Boolean(x));
    const fb = `Mình chưa thể xác nhận chắc chắn các con số trong câu trả lời, nên chỉ đưa số liệu gốc từ hệ thống:\n${lines.map((l) => "- " + l).join("\n") || "- (không có số liệu)"}`;
    return { ok: true, text: fb, tools: used, verified: false, fallback: true, tokensIn: tin, tokensOut: tout };
  }
  return { ok: false, upstream: 200, code: "too_many_rounds" };
}
