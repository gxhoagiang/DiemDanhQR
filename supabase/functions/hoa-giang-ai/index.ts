// Điểm vào của Supabase Edge Function "hoa-giang-ai" (chạy trên Deno).
// Secrets cần đặt bằng `supabase secrets set` (KHÔNG ghi vào file, KHÔNG đưa lên GitHub):
//   GEMINI_API_KEY   khóa API Google Gemini (tạo ở Google AI Studio)
//   GEMINI_MODEL     mã mô hình (copy từ trang danh sách mô hình của Google, không có giá trị mặc định)
//   AI_RATE_PER_10MIN (tùy chọn) số câu hỏi tối đa mỗi người trong 10 phút (5..1000, mặc định 60)
//   AI_GENERAL_MIN_ROLE (tùy chọn) viewer (mặc định) | editor | admin | off: vai trò tối thiểu được dùng chế độ đa năng (kiến thức chung, toán)
//   AI_PRICE_IN_PER_M / AI_PRICE_OUT_PER_M (tùy chọn) đơn giá USD/1M token để ghi log chi phí ước tính
//   AI_DATA_LEVEL    (tùy chọn) 0 = chỉ hướng dẫn, không đọc dữ liệu | 2 = đọc dữ liệu, CHỈ gửi mã HS (mặc định)
//                    | 3 = đọc dữ liệu và gửi cả TÊN học sinh cho Gemini (chỉ bật khi Cha/Ban điều hành đã đồng ý, nên dùng gói trả phí)
// Tùy chọn: ALLOWED_ORIGINS (phân cách bằng dấu phẩy; mặc định https://gxhoagiang.github.io)
//           SB_PUBLISHABLE_KEY (chỉ cần nếu SUPABASE_ANON_KEY không có sẵn trong môi trường)
import { createClient } from "jsr:@supabase/supabase-js@2";
import { handle } from "./handler.ts";
import { TooMuch, type DataSource, type Level } from "./tools.ts";

const store = new Map<string, number[]>();
const model = Deno.env.get("GEMINI_MODEL") ?? "";
const aiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? "https://gxhoagiang.github.io").split(",").map((s) => s.trim()).filter(Boolean);

// Chế độ đa năng (kiến thức chung/toán/lập trình): mặc định BẬT cho mọi tài khoản đã đăng nhập (viewer). Đổi bằng secret AI_GENERAL_MIN_ROLE = viewer | editor | admin; "off" = tắt hẳn
const rawGeneral = (Deno.env.get("AI_GENERAL_MIN_ROLE") ?? "viewer").toLowerCase();
const generalMin = (["viewer", "editor", "admin"].includes(rawGeneral) ? rawGeneral : "off") as "viewer" | "editor" | "admin" | "off";
// Đơn giá (USD / 1 triệu token) để log ước tính chi phí; tùy chọn
const pIn = Number(Deno.env.get("AI_PRICE_IN_PER_M")), pOut = Number(Deno.env.get("AI_PRICE_OUT_PER_M"));
const rateEnv = Number(Deno.env.get("AI_RATE_PER_10MIN") ?? "");
const rateLimit = Number.isFinite(rateEnv) && rateEnv >= 5 && rateEnv <= 1000 ? Math.floor(rateEnv) : undefined; // tùy chọn; mặc định theo LIMITS.perWindow
const price = pIn > 0 && pOut > 0 ? { inPerM: pIn, outPerM: pOut } : undefined;
const rawLevel = Deno.env.get("AI_DATA_LEVEL") ?? "2";
const dataLevel: Level | 0 = rawLevel === "0" ? 0 : rawLevel === "3" ? 3 : 2; // giá trị lạ → mức an toàn 2

const PAGE = 1000; // PostgREST giới hạn ~1000 dòng mỗi lần nên phải đọc theo trang
const MAX_ROWS = { students: 5000, attendance: 40000, masses: 2000 };

// deno-lint-ignore no-explicit-any
async function readAll(build: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: unknown }>, cap: number) {
  // deno-lint-ignore no-explicit-any
  const out: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (out.length > cap) throw new TooMuch();
    if (!data || data.length < PAGE) return out;
  }
}

// Đọc dữ liệu bằng CHÍNH đăng nhập của người hỏi (RLS áp dụng). Chỉ chọn các cột cần cho tính chuyên cần; không đọc ghi chú.
function makeSource(authHeader: string): DataSource {
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SB_PUBLISHABLE_KEY") ?? "";
  const sb = createClient(url, key, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  return {
    students: () => readAll((a, b) => sb.from("students").select("id,code,saint_name,full_name,class_name,active,start_date,end_date").order("id").range(a, b), MAX_ROWS.students),
    masses: (from, to) => readAll((a, b) => sb.from("masses").select("id,mass_date,title,kind,closed_at").gte("mass_date", from).lte("mass_date", to).order("id").range(a, b), MAX_ROWS.masses),
    holidays: () => readAll((a, b) => sb.from("holidays").select("active,start_date,end_date").order("start_date").range(a, b), 2000),
    attendance: async (ids) => {
      const out = [];
      for (let i = 0; i < ids.length; i += 50) {
        const chunk = ids.slice(i, i + 50);
        out.push(...(await readAll((a, b) => sb.from("attendance").select("mass_id,student_id").in("mass_id", chunk).order("mass_id").order("student_id").range(a, b), MAX_ROWS.attendance)));
        if (out.length > MAX_ROWS.attendance) throw new TooMuch();
      }
      return out;
    },
  };
}

Deno.serve((req) =>
  handle(req, {
    allowedOrigins,
    model,
    store,
    now: () => Date.now(),
    general: { minRole: generalMin },
    rateLimit,
    price,
    data: dataLevel === 0 ? undefined : { level: dataLevel, source: makeSource },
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
