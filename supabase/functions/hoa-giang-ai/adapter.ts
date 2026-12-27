// Model Adapter: MỌI chi tiết riêng của nhà cung cấp AI (hiện là Google Gemini) nằm ở file này và chỉ ở đây.
// Phần còn lại của hệ thống (brain.ts, handler.ts, tools.ts) chỉ dùng kiểu trung lập bên dưới.
// Muốn thêm nhà cung cấp khác: viết thêm một lớp implements ModelAdapter, không phải sửa brain.ts.

export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> }; // parameters: JSON Schema
export type ToolCall = { name: string; args: unknown };
export type Turn =
  | { role: "user"; text: string }
  | { role: "assistant"; text?: string; toolCalls?: ToolCall[]; providerState?: unknown } // providerState: dữ liệu bắt buộc của nhà cung cấp, phải gửi lại nguyên văn (Gemini: thoughtSignature)
  | { role: "tool"; results: { name: string; result: unknown }[] };

export type GenRequest = { system: string; turns: Turn[]; tools?: ToolSpec[]; maxOutputTokens: number; signal: AbortSignal };
export type GenResult =
  | { ok: true; text: string; toolCalls: ToolCall[]; providerState: unknown; usage: { in: number; out: number } }
  | { ok: false; kind: "config" | "quota" | "busy" | "upstream"; status: number };

export interface ModelAdapter {
  readonly provider: string;
  generate(req: GenRequest): Promise<GenResult>;
}

// Đường truyền HTTP được "tiêm" vào (Deno fetch thật ở index.ts, giả lập trong test)
export type Transport = (payload: Record<string, unknown>, signal: AbortSignal) => Promise<{ status: number; json: unknown }>;

type Part = Record<string, unknown>;

// Gemini dùng kiểu schema viết hoa (OBJECT, STRING...). Tài liệu nội bộ viết JSON Schema chuẩn (chữ thường).
function geminiSchema(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(geminiSchema);
  if (!x || typeof x !== "object") return x;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) out[k] = k === "type" && typeof v === "string" ? v.toUpperCase() : geminiSchema(v);
  return out;
}

export function toGeminiContents(turns: Turn[]): { role: string; parts: Part[] }[] {
  return turns.map((t) => {
    if (t.role === "user") return { role: "user", parts: [{ text: t.text }] };
    if (t.role === "tool") return { role: "user", parts: t.results.map((r) => ({ functionResponse: { name: r.name, response: { result: r.result } } })) };
    if (Array.isArray(t.providerState)) return { role: "model", parts: t.providerState as Part[] };
    const parts: Part[] = [];
    if (t.text) parts.push({ text: t.text });
    for (const c of t.toolCalls ?? []) parts.push({ functionCall: { name: c.name, args: c.args } });
    return { role: "model", parts };
  });
}

export class GeminiAdapter implements ModelAdapter {
  readonly provider = "gemini";
  private transport: Transport;
  constructor(transport: Transport) {
    this.transport = transport;
  }

  async generate(req: GenRequest): Promise<GenResult> {
    const payload: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: toGeminiContents(req.turns),
      generationConfig: { maxOutputTokens: req.maxOutputTokens },
    };
    if (req.tools?.length) payload.tools = [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, parameters: geminiSchema(t.parameters) })) }];
    let r = await this.transport(payload, req.signal);
    // Lỗi tạm thời phía Gemini (500/502/503/504, thường là quá tải): thử lại đúng 1 lần sau ~0,8 giây
    if ([500, 502, 503, 504].includes(r.status) && !req.signal?.aborted) {
      await new Promise((ok) => setTimeout(ok, 800));
      if (!req.signal?.aborted) r = await this.transport(payload, req.signal);
    }
    // Gemini: 400 khóa sai (API_KEY_INVALID), 401/403 không có quyền, 404 sai tên mô hình; 429 hết hạn mức
    if ([400, 401, 403, 404].includes(r.status)) return { ok: false, kind: "config", status: r.status };
    if (r.status === 429) return { ok: false, kind: "quota", status: r.status };
    if ([500, 502, 503, 504].includes(r.status)) return { ok: false, kind: "busy", status: r.status };
    if (r.status < 200 || r.status >= 300) return { ok: false, kind: "upstream", status: r.status };
    const json = r.json as { candidates?: { content?: { parts?: Part[] } }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } } | null;
    const parts = json?.candidates?.[0]?.content?.parts;
    const list = Array.isArray(parts) ? parts : [];
    const text = list.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text as string).join("").trim();
    const toolCalls = list.filter((p) => p.functionCall).map((p) => p.functionCall as ToolCall);
    return { ok: true, text, toolCalls, providerState: toolCalls.length ? list : undefined, usage: { in: json?.usageMetadata?.promptTokenCount ?? 0, out: json?.usageMetadata?.candidatesTokenCount ?? 0 } };
  }
}
