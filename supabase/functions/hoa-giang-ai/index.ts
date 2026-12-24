// Điểm vào của Supabase Edge Function "hoa-giang-ai" (chạy trên Deno).
// Secrets cần đặt bằng `supabase secrets set` (KHÔNG ghi vào file, KHÔNG đưa lên GitHub):
//   GEMINI_API_KEY   khóa API Google Gemini (tạo ở Google AI Studio)
//   GEMINI_MODEL     mã mô hình (copy từ trang danh sách mô hình của Google, không có giá trị mặc định)
// Tùy chọn: ALLOWED_ORIGINS (phân cách bằng dấu phẩy; mặc định https://gxhoagiang.github.io)
//           SB_PUBLISHABLE_KEY (chỉ cần nếu SUPABASE_ANON_KEY không có sẵn trong môi trường)
import { createClient } from "jsr:@supabase/supabase-js@2";
import { handle } from "./handler.ts";

const store = new Map<string, number[]>();
const model = Deno.env.get("GEMINI_MODEL") ?? "";
const aiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? "https://gxhoagiang.github.io").split(",").map((s) => s.trim()).filter(Boolean);

Deno.serve((req) =>
  handle(req, {
    allowedOrigins,
    model,
    store,
    now: () => Date.now(),
    newRef: () => crypto.randomUUID().slice(0, 8),
    log: (entry) => console.log(JSON.stringify(entry)), // không bao giờ ghi nội dung câu hỏi/trả lời
    // Dùng chính đăng nhập của người dùng: RLS vẫn áp dụng. Không dùng service_role.
    getUser: async (authHeader) => {
      const url = Deno.env.get("SUPABASE_URL")!;
      const key = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SB_PUBLISHABLE_KEY") ?? "";
      const sb = createClient(url, key, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
      const { data, error } = await sb.auth.getUser();
      if (error || !data.user) return null;
      const { data: role, error: e2 } = await sb.rpc("my_role");
      if (e2) throw e2;
      return { id: data.user.id, role: typeof role === "string" ? role : null };
    },
    callAI: async (payload, signal) => {
      if (!model || !aiKey) return { status: 401, json: null }; // chưa cấu hình secrets
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": aiKey },
        body: JSON.stringify(payload),
      });
      let json: unknown = null;
      try { json = await res.json(); } catch { /* giữ null */ }
      return { status: res.status, json };
    },
  })
);
