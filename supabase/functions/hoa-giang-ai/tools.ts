// Công cụ dữ liệu của Hòa Giang AI. CHỈ ĐỌC. Mọi phép tính chuyên cần đi qua attendance-core.js (cùng file với trình duyệt).
// AI không bao giờ tự tính: nó gọi công cụ, công cụ trả số đã tính sẵn kèm phạm vi, thời điểm và quy tắc.
// Không có công cụ nào ghi/sửa/xóa, không có SQL tự do. Quyền theo vai trò được kiểm ở đây (và RLS ở Supabase vẫn áp dụng
// vì dữ liệu đọc bằng chính đăng nhập của người hỏi).

import { runMath } from "./math_ops.ts";
import "./attendance-core.js";

// deno-lint-ignore no-explicit-any
const Core: any = (globalThis as any).AttendanceCore;

export type Student = { id: number; code: string; saint_name?: string | null; full_name: string; class_name: string | null; active: boolean; start_date: string | null; end_date: string | null };
export type Mass = { id: number; mass_date: string; title: string; kind: string | null; closed_at: string | null };
export type Holiday = { active: boolean; start_date: string; end_date: string };
export type Present = { mass_id: number; student_id: number };

// Nguồn dữ liệu được "tiêm" vào để test được. Cài đặt thật (supabase-js với đăng nhập của người dùng) nằm ở index.ts.
export class TooMuch extends Error {}
export type DataSource = {
  students(): Promise<Student[]>;
  masses(from: string, to: string): Promise<Mass[]>;
  attendance(massIds: number[]): Promise<Present[]>;
  holidays(): Promise<Holiday[]>;
};

export type Level = 2 | 3; // 2 = chỉ mã HS và số liệu; 3 = có cả tên (chỉ khi quản trị viên bật AI_DATA_LEVEL=3)
export type ToolCtx = { ds: DataSource; level: Level; now: number; role: string };
export type ToolDef = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  minRole: "viewer" | "editor" | "admin";
  kind?: "read" | "calc" | "file" | "action"; // READ: đọc dữ liệu · CALC: tính toán thuần · FILE/ACTION: để dành, chưa có công cụ nào
  timeoutMs?: number; // mặc định 15 giây
  run: (args: Record<string, unknown>, ctx: ToolCtx) => Promise<Record<string, unknown>>;
};

const RANK: Record<string, number> = { viewer: 1, editor: 2, admin: 3 };
export const allowedTools = (defs: ToolDef[], role: string) => defs.filter((t) => (RANK[role] ?? 0) >= RANK[t.minRole]);

// ----- tiện ích -----
export const vnToday = (now: number) => new Date(now + 7 * 3600_000).toISOString().slice(0, 10); // giờ Việt Nam (UTC+7)
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: unknown): s is string => typeof s === "string" && ISO.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86400_000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400_000);
const plain = (t: unknown) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replaceAll("đ", "d").trim();
const MAX_DAYS = 366;

class ArgError extends Error {}

function parseRange(a: Record<string, unknown>, today: string) {
  const to = a.to == null ? today : a.to;
  if (!validDate(to)) throw new ArgError("'to' phải có dạng YYYY-MM-DD.");
  const from = a.from == null ? addDays(to, -29) : a.from;
  if (!validDate(from)) throw new ArgError("'from' phải có dạng YYYY-MM-DD.");
  if (from > to) throw new ArgError("'from' phải trước hoặc bằng 'to'.");
  if (daysBetween(from, to) > MAX_DAYS) throw new ArgError("Khoảng thời gian tối đa 366 ngày.");
  return { from, to, defaulted: a.from == null || a.to == null };
}
function parseKind(a: Record<string, unknown>) {
  if (a.kind == null || a.kind === "") return null;
  if (a.kind === "Lễ" || a.kind === "Học") return a.kind as "Lễ" | "Học";
  throw new ArgError("'kind' chỉ nhận 'Lễ' (Thánh lễ) hoặc 'Học' (Giáo lý).");
}
function parseClass(a: Record<string, unknown>) {
  if (a.class_name == null || a.class_name === "") return null;
  if (typeof a.class_name !== "string" || a.class_name.length > 40) throw new ArgError("'class_name' không hợp lệ.");
  return a.class_name.trim();
}
function parseLimit(a: Record<string, unknown>, def: number, max: number) {
  if (a.limit == null) return def;
  const n = Number(a.limit);
  if (!Number.isInteger(n) || n < 1) throw new ArgError("'limit' phải là số nguyên dương.");
  return Math.min(n, max);
}

const nameOf = (s: Student) => [s.saint_name, s.full_name].filter(Boolean).join(" ");
// Mức 2: chỉ mã + lớp. Mức 3: thêm tên.
const who = (s: Student, ctx: ToolCtx) => (ctx.level === 3 ? { code: s.code, name: nameOf(s), class: s.class_name } : { code: s.code, class: s.class_name });

// Nạp dữ liệu và dựng "lõi quy tắc" cho một khoảng ngày.
async function load(ctx: ToolCtx, from: string, to: string, kind: "Lễ" | "Học" | null, className: string | null) {
  const today = vnToday(ctx.now);
  const hol = await ctx.ds.holidays();
  const core = Core.create({ today: () => today, holidays: () => hol });
  const allMasses = await ctx.ds.masses(from, to);
  const countableAll = allMasses.filter((m) => core.countable(m)); // đủ mọi lượt trong ngày: ngày hoàn tất xét trên TẤT CẢ lượt, rồi mới lọc loại buổi
  const masses = countableAll.filter((m) => !kind || core.kindOf(m) === kind);
  const att = masses.length ? await ctx.ds.attendance(masses.map((m) => m.id)) : [];
  const went = new Set(att.map((r) => `${r.mass_id}:${r.student_id}`));
  let students = await ctx.ds.students();
  if (className) students = students.filter((s) => plain(s.class_name) === plain(className));
  const days = core.groupDays(countableAll, kind);
  return { core, today, days, closedDays: days.filter((d: { closed: boolean }) => d.closed), openDays: days.filter((d: { closed: boolean }) => !d.closed), went, students, masses, holidayMasses: allMasses.filter((m) => !core.countable(m)).length };
}

const RULE_TEXT = "Một ngày sinh hoạt là một buổi (nhiều lượt trong ngày vẫn là một buổi). Có mặt ít nhất một lượt thì tính là đã dự buổi. Chỉ tính ngày đã kết thúc; ngày chưa kết thúc không ai bị tính vắng. Ngày nghỉ toàn bộ không vào mẫu số. Em chỉ được tính từ ngày vào sinh hoạt đến ngày nghỉ (nếu có).";
const FORMULA = "Tỷ lệ chuyên cần = số buổi đã dự / số buổi phải dự, làm tròn đến 1%.";

function envelope(r: { from: string; to: string; defaulted?: boolean }, ctx: ToolCtx, extra: Record<string, unknown>, rows: number, scope: Record<string, unknown> = {}) {
  return {
    scope: { from: r.from, to: r.to, range_defaulted_to_last_30_days: Boolean(r.defaulted), ...scope },
    as_of: vnToday(ctx.now),
    rule_version: Core.RULE_VERSION,
    rule: RULE_TEXT,
    formula: FORMULA,
    rows_read: rows,
    data_level: ctx.level,
    ...extra,
  };
}

const rangeProps = {
  from: { type: "string", description: "Ngày bắt đầu, dạng YYYY-MM-DD. Bỏ trống = 29 ngày trước 'to'." },
  to: { type: "string", description: "Ngày kết thúc, dạng YYYY-MM-DD. Bỏ trống = hôm nay." },
};
const classProp = { class_name: { type: "string", description: "Tên lớp, ví dụ 'TS1'. Bỏ trống = tất cả các lớp." } };
const kindProp = { kind: { type: "string", description: "'Lễ' = chỉ Thánh lễ, 'Học' = chỉ Giáo lý. Bỏ trống = cả hai." } };
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });

// ----- các công cụ -----
const getAttendanceSummary: ToolDef = {
  name: "get_attendance_summary",
  description: "Tổng hợp chuyên cần của toàn bộ (hoặc một lớp) trong một khoảng ngày: số buổi đã diễn ra, số em-buổi phải dự, đã dự, vắng, tỷ lệ chuyên cần, và chi tiết từng ngày. Dùng cho câu hỏi như 'tháng này chuyên cần thế nào', 'buổi gần nhất bao nhiêu em có mặt'.",
  parameters: obj({ ...rangeProps, ...classProp, ...kindProp }),
  minRole: "viewer",
  kind: "read",
  async run(a, ctx) {
    const r = parseRange(a, vnToday(ctx.now)); const kind = parseKind(a); const cls = parseClass(a);
    const L = await load(ctx, r.from, r.to, kind, cls);
    const g = L.core.summarizeGroup(L.students, L.closedDays, L.went);
    const perDay = L.closedDays.slice(0, 60).map((day: { date: string; masses: unknown[] }) => {
      let eligible = 0, full = 0, partial = 0, absent = 0;
      L.students.forEach((s: Student) => { const x = L.core.dayResult(s, day, L.went); if (!x.state) return; eligible++; if (x.state === "full") full++; else if (x.state === "partial") partial++; else if (x.state === "absent") absent++; });
      const attended = full + partial;
      return { date: day.date, lượt: day.masses.length, phải_dự: eligible, đã_dự: attended, đủ_lượt: full, một_phần: partial, vắng_cả_buổi: absent, tỷ_lệ: eligible ? Math.round((attended / eligible) * 100) : null };
    });
    const text = `Từ ${r.from} đến ${r.to}${cls ? `, lớp ${cls}` : ", tất cả các lớp"}: ${g.daysClosed} buổi đã diễn ra, ${g.students} em, ${g.attended}/${g.required} em-buổi có mặt, ${g.absent} em-buổi vắng cả buổi, chuyên cần ${g.rate == null ? "chưa có dữ liệu" : g.rate + "%"}.`;
    return envelope(r, ctx, {
      summary_text: text,
      so_buổi_đã_diễn_ra: g.daysClosed, so_buổi_chưa_kết_thúc_không_tính: L.openDays.length, số_em: g.students,
      em_buổi_phải_dự: g.required, em_buổi_đã_dự: g.attended, em_buổi_đủ_lượt: g.full, em_buổi_một_phần: g.partial, em_buổi_vắng_cả_buổi: g.absent,
      tỷ_lệ_chuyên_cần_phần_trăm: g.rate,
      ngày_nghỉ_toàn_bộ_bị_loại_số_lượt: L.holidayMasses,
      chi_tiết_từng_ngày: perDay, chi_tiết_bị_cắt_bớt: L.closedDays.length > perDay.length,
    }, L.masses.length + L.students.length, { class: cls ?? "tất cả", kind: kind ?? "cả hai" });
  },
};

const getClassAttendanceStats: ToolDef = {
  name: "get_class_attendance_stats",
  description: "So sánh chuyên cần giữa các lớp trong một khoảng ngày (mỗi lớp: số em, em-buổi phải dự, đã dự, vắng, tỷ lệ). Dùng cho 'lớp nào chuyên cần nhất/kém nhất'.",
  parameters: obj({ ...rangeProps, ...kindProp }),
  minRole: "viewer",
  kind: "read",
  async run(a, ctx) {
    const r = parseRange(a, vnToday(ctx.now)); const kind = parseKind(a);
    const L = await load(ctx, r.from, r.to, kind, null);
    const byClass = new Map<string, Student[]>();
    L.students.forEach((s: Student) => { const k = s.class_name || "(chưa có lớp)"; (byClass.get(k) ?? byClass.set(k, []).get(k)!).push(s); });
    const rows = [...byClass.entries()].map(([lop, list]) => {
      const g = L.core.summarizeGroup(list, L.closedDays, L.went);
      return { lớp: lop, số_em: g.students, em_buổi_phải_dự: g.required, em_buổi_đã_dự: g.attended, em_buổi_vắng_cả_buổi: g.absent, tỷ_lệ_phần_trăm: g.rate };
    }).sort((x, y) => (x.tỷ_lệ_phần_trăm ?? 101) - (y.tỷ_lệ_phần_trăm ?? 101) || x.lớp.localeCompare(y.lớp, "vi"));
    const text = `Từ ${r.from} đến ${r.to}, ${L.closedDays.length} buổi đã diễn ra. ` + rows.map((x) => `${x.lớp}: ${x.tỷ_lệ_phần_trăm == null ? "chưa có dữ liệu" : x.tỷ_lệ_phần_trăm + "%"} (${x.em_buổi_đã_dự}/${x.em_buổi_phải_dự})`).join("; ") + ".";
    return envelope(r, ctx, { summary_text: text, so_buổi_đã_diễn_ra: L.closedDays.length, các_lớp_xếp_từ_thấp_đến_cao: rows }, L.masses.length + L.students.length, { kind: kind ?? "cả hai" });
  },
};

const listNeedingAttention: ToolDef = {
  name: "list_students_needing_attention",
  description: "Liệt kê học sinh cần quan tâm: vắng cả buổi liên tiếp từ N buổi trở lên (tính lùi từ buổi đã kết thúc gần nhất trong khoảng) và/hoặc có tỷ lệ chuyên cần thấp hơn ngưỡng. Dùng cho 'em nào vắng liên tục', 'ai cần liên hệ'.",
  parameters: obj({ ...rangeProps, ...classProp, ...kindProp, min_absent_streak: { type: "integer", description: "Số buổi vắng liên tiếp tối thiểu để liệt kê. Mặc định 3." }, max_rate_percent: { type: "integer", description: "Chỉ liệt kê em có tỷ lệ chuyên cần ≤ giá trị này (0-100). Bỏ trống = không lọc theo tỷ lệ." }, limit: { type: "integer", description: "Số em tối đa trả về (1-30). Mặc định 15." } }),
  minRole: "viewer",
  kind: "read",
  async run(a, ctx) {
    const r = parseRange(a, vnToday(ctx.now)); const kind = parseKind(a); const cls = parseClass(a); const limit = parseLimit(a, 15, 30);
    const minStreak = a.min_absent_streak == null ? 3 : Number(a.min_absent_streak);
    if (!Number.isInteger(minStreak) || minStreak < 1 || minStreak > 52) throw new ArgError("'min_absent_streak' phải từ 1 đến 52.");
    const maxRate = a.max_rate_percent == null ? null : Number(a.max_rate_percent);
    if (maxRate != null && (!Number.isFinite(maxRate) || maxRate < 0 || maxRate > 100)) throw new ArgError("'max_rate_percent' phải từ 0 đến 100.");
    const L = await load(ctx, r.from, r.to, kind, cls);
    const rows = L.students.filter((s: Student) => s.active).map((s: Student) => {
      const t = L.core.summarizeDays(s, L.closedDays, L.went);
      return { s, t, streak: L.core.absentStreak(s, L.closedDays, L.went) };
    }).filter((x: { t: { required: number; rate: number | null }; streak: number }) => x.t.required > 0 && (x.streak >= minStreak || (maxRate != null && x.t.rate != null && x.t.rate <= maxRate)))
      .sort((x: { streak: number; t: { rate: number } }, y: { streak: number; t: { rate: number } }) => y.streak - x.streak || x.t.rate - y.t.rate);
    const shown = rows.slice(0, limit).map((x: { s: Student; t: { required: number; attended: number; absent: number; rate: number | null }; streak: number }) => ({
      ...who(x.s, ctx), vắng_liên_tiếp_buổi: x.streak, buổi_phải_dự: x.t.required, buổi_đã_dự: x.t.attended, buổi_vắng: x.t.absent, tỷ_lệ_phần_trăm: x.t.rate,
    }));
    const text = `Từ ${r.from} đến ${r.to}${cls ? `, lớp ${cls}` : ""}: ${rows.length} em thỏa điều kiện (vắng liên tiếp từ ${minStreak} buổi${maxRate != null ? ` hoặc chuyên cần ≤ ${maxRate}%` : ""}), hiển thị ${shown.length}. Xét trên ${L.closedDays.length} buổi đã diễn ra.`;
    return envelope(r, ctx, { summary_text: text, so_buổi_đã_diễn_ra_trong_khoảng: L.closedDays.length, tổng_số_em_thỏa_điều_kiện: rows.length, số_em_hiển_thị: shown.length, học_sinh: shown, lưu_ý: "Vắng liên tiếp chỉ tính trong khoảng ngày đã chọn." }, L.masses.length + L.students.length, { class: cls ?? "tất cả", kind: kind ?? "cả hai", min_absent_streak: minStreak });
  },
};

function resolveStudent(list: Student[], a: Record<string, unknown>, ctx: ToolCtx): { one?: Student; many?: Student[]; error?: string } {
  const code = typeof a.student_code === "string" ? a.student_code.trim().toUpperCase() : "";
  const name = typeof a.name === "string" ? a.name.trim() : "";
  if (code) { const s = list.find((x) => x.code.toUpperCase() === code); return s ? { one: s } : { error: `Không tìm thấy mã ${code}.` }; }
  if (name) {
    if (ctx.level !== 3) return { error: "Ở chế độ bảo mật hiện tại chỉ tra cứu được bằng mã học sinh (ví dụ HS0001). Hãy hỏi người dùng mã học sinh." };
    const q = plain(name);
    const hit = list.filter((x) => plain(nameOf(x)).includes(q));
    if (hit.length === 1) return { one: hit[0] };
    if (hit.length === 0) return { error: "Không tìm thấy học sinh nào khớp tên này." };
    return { many: hit.slice(0, 8) };
  }
  return { error: "Cần 'student_code' (mã HS) hoặc 'name'." };
}

const studentProps = { student_code: { type: "string", description: "Mã học sinh, ví dụ HS0001." }, name: { type: "string", description: "Tên học sinh (chỉ dùng được khi hệ thống bật chế độ có tên)." } };

const getStudentAttendance: ToolDef = {
  name: "get_student_attendance",
  description: "Chuyên cần của MỘT học sinh trong một khoảng ngày: số buổi phải dự, đã dự, vắng, tỷ lệ, và kết quả từng ngày (có mặt đủ / một phần / vắng / chưa kết thúc).",
  parameters: obj({ ...studentProps, ...rangeProps, ...kindProp }),
  minRole: "viewer",
  kind: "read",
  async run(a, ctx) {
    const r = parseRange(a, vnToday(ctx.now)); const kind = parseKind(a);
    const all = await ctx.ds.students();
    const f = resolveStudent(all, a, ctx);
    if (f.error) return { error: f.error };
    if (f.many) return { cần_chọn_một: f.many.map((s) => who(s, ctx)), summary_text: "Có nhiều học sinh khớp tên, hãy hỏi người dùng chọn một em (theo mã)." };
    const s = f.one!;
    const L = await load(ctx, r.from, r.to, kind, null);
    const t = L.core.summarizeDays(s, L.closedDays, L.went);
    const perDay = L.days.slice(0, 60).map((day: { date: string; masses: { id: number }[] }) => {
      const x = L.core.dayResult(s, day, L.went);
      const label = { full: "có mặt đủ", partial: "có mặt một phần", absent: "vắng cả buổi", open: "chưa kết thúc" } as Record<string, string>;
      return { date: day.date, kết_quả: x.state ? label[x.state] : "không thuộc danh sách ngày này", lượt_có_mặt: x.present, tổng_lượt: x.total };
    });
    const text = `${s.code}, từ ${r.from} đến ${r.to}: phải dự ${t.required} buổi, đã dự ${t.attended}, vắng ${t.absent}, chuyên cần ${t.rate == null ? "chưa có dữ liệu" : t.rate + "%"}.`;
    return envelope(r, ctx, { summary_text: text, học_sinh: who(s, ctx), buổi_phải_dự: t.required, buổi_đã_dự: t.attended, buổi_có_mặt_đủ: t.full, buổi_có_mặt_một_phần: t.partial, buổi_vắng_cả_buổi: t.absent, buổi_chưa_kết_thúc_không_tính: t.open, tỷ_lệ_phần_trăm: t.rate, chi_tiết_từng_ngày: perDay, chi_tiết_bị_cắt_bớt: L.days.length > perDay.length }, L.masses.length + 1, { kind: kind ?? "cả hai" });
  },
};

const searchStudents: ToolDef = {
  name: "search_students",
  description: "Tìm học sinh theo mã, lớp (và theo tên nếu hệ thống bật chế độ có tên). Trả về mã, lớp, trạng thái sinh hoạt. Không trả thông tin liên lạc.",
  parameters: obj({ query: { type: "string", description: "Mã HS hoặc (nếu được bật) một phần tên." }, ...classProp, limit: { type: "integer", description: "Tối đa 1-20, mặc định 10." } }),
  minRole: "viewer",
  kind: "read",
  async run(a, ctx) {
    const cls = parseClass(a); const limit = parseLimit(a, 10, 20);
    const q = typeof a.query === "string" ? plain(a.query) : "";
    let list = await ctx.ds.students();
    if (cls) list = list.filter((s) => plain(s.class_name) === plain(cls));
    if (q) list = list.filter((s) => plain(s.code).includes(q) || (ctx.level === 3 && plain(nameOf(s)).includes(q)));
    const shown = list.slice(0, limit).map((s) => ({ ...who(s, ctx), đang_sinh_hoạt: s.active }));
    return { summary_text: `Tìm thấy ${list.length} học sinh, hiển thị ${shown.length}.`, as_of: vnToday(ctx.now), data_level: ctx.level, tổng_số_khớp: list.length, học_sinh: shown, ...(q && ctx.level !== 3 && !/^hs/i.test(String(a.query)) ? { lưu_ý: "Chế độ hiện tại chỉ tìm theo mã HS và lớp, không tìm theo tên." } : {}) };
  },
};


// ----- công cụ nâng cao: so sánh, xu hướng, tổng quan (mọi phép tính do code làm) -----
const pct = (a: number | null, b: number | null) => (a == null || b == null ? null : b - a);
const direction = (d: number | null) => (d == null ? "chưa đủ dữ liệu để so sánh" : d > 2 ? "tăng" : d < -2 ? "giảm" : "gần như không đổi");
const weekStart = (iso: string) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

function reqRange(a: Record<string, unknown>, fk: string, tk: string) {
  const f = a[fk], t = a[tk];
  if (!validDate(f) || !validDate(t)) throw new ArgError(`'${fk}' và '${tk}' bắt buộc, dạng YYYY-MM-DD.`);
  if (f > t) throw new ArgError(`'${fk}' phải trước hoặc bằng '${tk}'.`);
  if (daysBetween(f, t) > MAX_DAYS) throw new ArgError("Mỗi khoảng thời gian tối đa 366 ngày.");
  return { from: f, to: t };
}
const periodOf = (L: Awaited<ReturnType<typeof load>>, r: { from: string; to: string }) => {
  const g = L.core.summarizeGroup(L.students, L.closedDays, L.went);
  return { từ: r.from, đến: r.to, số_buổi_đã_diễn_ra: g.daysClosed, em_buổi_phải_dự: g.required, em_buổi_đã_dự: g.attended, em_buổi_vắng_cả_buổi: g.absent, tỷ_lệ_phần_trăm: g.rate as number | null };
};

const comparePeriods: ToolDef = {
  name: "compare_periods",
  description: "So sánh chuyên cần giữa HAI khoảng thời gian (ví dụ tháng này với tháng trước) cho toàn bộ hoặc một lớp. Trả về số liệu từng kỳ và mức chênh (điểm phần trăm) do hệ thống tính sẵn. Dùng cho 'so với tháng trước', 'tăng hay giảm'.",
  parameters: obj({ from_a: { type: "string", description: "Kỳ A (thường là kỳ cũ): ngày bắt đầu YYYY-MM-DD." }, to_a: { type: "string", description: "Kỳ A: ngày kết thúc." }, from_b: { type: "string", description: "Kỳ B (thường là kỳ mới): ngày bắt đầu." }, to_b: { type: "string", description: "Kỳ B: ngày kết thúc." }, ...classProp, ...kindProp }, ["from_a", "to_a", "from_b", "to_b"]),
  minRole: "viewer",
  kind: "read",
  async run(a, ctx) {
    const ra = reqRange(a, "from_a", "to_a"), rb = reqRange(a, "from_b", "to_b");
    const kind = parseKind(a), cls = parseClass(a);
    const [La, Lb] = [await load(ctx, ra.from, ra.to, kind, cls), await load(ctx, rb.from, rb.to, kind, cls)];
    const A = periodOf(La, ra), B = periodOf(Lb, rb);
    const d = pct(A.tỷ_lệ_phần_trăm, B.tỷ_lệ_phần_trăm);
    const text = `Kỳ A (${ra.from} đến ${ra.to}): ${A.tỷ_lệ_phần_trăm == null ? "chưa có dữ liệu" : A.tỷ_lệ_phần_trăm + "%"}; kỳ B (${rb.from} đến ${rb.to}): ${B.tỷ_lệ_phần_trăm == null ? "chưa có dữ liệu" : B.tỷ_lệ_phần_trăm + "%"}${d == null ? "." : `; chênh ${d > 0 ? "+" : ""}${d} điểm phần trăm (${direction(d)}).`}`;
    return envelope({ from: rb.from, to: rb.to }, ctx, { summary_text: text, kỳ_a: A, kỳ_b: B, chênh_lệch_điểm_phần_trăm_b_trừ_a: d, xu_hướng: direction(d), lưu_ý: "Mỗi kỳ có số buổi khác nhau nên so sánh theo tỷ lệ, không so số tuyệt đối." }, La.masses.length + Lb.masses.length + La.students.length, { class: cls ?? "tất cả", kind: kind ?? "cả hai" });
  },
};

const getTrend: ToolDef = {
  name: "get_attendance_trend",
  description: "Xu hướng chuyên cần theo tuần hoặc theo tháng trong một khoảng ngày (mỗi mốc có tỷ lệ), kèm mốc cao nhất/thấp nhất và hướng chung (tăng/giảm/không đổi). Dùng cho 'xu hướng', 'diễn biến', 'so sánh nhiều tháng'.",
  parameters: obj({ ...rangeProps, ...classProp, ...kindProp, granularity: { type: "string", description: "'week' hoặc 'month'. Bỏ trống: tự chọn (≤ 62 ngày dùng tuần, dài hơn dùng tháng)." } }),
  minRole: "viewer",
  kind: "read",
  async run(a, ctx) {
    const r = parseRange(a, vnToday(ctx.now)); const kind = parseKind(a); const cls = parseClass(a);
    const gran = a.granularity == null || a.granularity === "" ? (daysBetween(r.from, r.to) <= 62 ? "week" : "month") : a.granularity;
    if (gran !== "week" && gran !== "month") throw new ArgError("'granularity' chỉ nhận 'week' hoặc 'month'.");
    const L = await load(ctx, r.from, r.to, kind, cls);
    const buckets = new Map<string, typeof L.closedDays>();
    [...L.closedDays].reverse().forEach((day: { date: string }) => { const k = gran === "week" ? weekStart(day.date) : day.date.slice(0, 7); (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(day); });
    if (buckets.size > 60) throw new ArgError("Quá nhiều mốc; hãy chọn khoảng ngắn hơn hoặc granularity='month'.");
    const pts = [...buckets.entries()].map(([k, days]) => { const g = L.core.summarizeGroup(L.students, days, L.went); return { mốc: k, số_buổi: g.daysClosed, em_buổi_phải_dự: g.required, em_buổi_đã_dự: g.attended, tỷ_lệ_phần_trăm: g.rate as number | null }; });
    const withRate = pts.filter((p) => p.tỷ_lệ_phần_trăm != null);
    const first = withRate[0], last = withRate[withRate.length - 1];
    const d = withRate.length >= 2 ? pct(first.tỷ_lệ_phần_trăm, last.tỷ_lệ_phần_trăm) : null;
    const hi = withRate.length ? withRate.reduce((m, p) => (p.tỷ_lệ_phần_trăm! > m.tỷ_lệ_phần_trăm! ? p : m)) : null;
    const lo = withRate.length ? withRate.reduce((m, p) => (p.tỷ_lệ_phần_trăm! < m.tỷ_lệ_phần_trăm! ? p : m)) : null;
    const text = `Từ ${r.from} đến ${r.to} theo ${gran === "week" ? "tuần" : "tháng"}: ${pts.length} mốc` + (d == null ? ", chưa đủ dữ liệu để nêu xu hướng." : `, từ ${first.tỷ_lệ_phần_trăm}% (${first.mốc}) đến ${last.tỷ_lệ_phần_trăm}% (${last.mốc}), ${direction(d)} ${d > 0 ? "+" : ""}${d} điểm phần trăm.`);
    return envelope(r, ctx, { summary_text: text, theo: gran === "week" ? "tuần (bắt đầu từ thứ Hai)" : "tháng", các_mốc: pts, mốc_cao_nhất: hi, mốc_thấp_nhất: lo, chênh_lệch_điểm_phần_trăm_cuối_trừ_đầu: d, xu_hướng_chung: direction(d), lưu_ý: "Hướng chung chỉ so mốc đầu với mốc cuối, không phải kết luận nguyên nhân." }, L.masses.length + L.students.length, { class: cls ?? "tất cả", kind: kind ?? "cả hai" });
  },
};

const getOverview: ToolDef = {
  name: "get_attendance_overview",
  description: "Bức tranh tổng quan trong MỘT lần gọi: chuyên cần chung, từng lớp (từ thấp đến cao) và các em vắng liên tiếp từ 3 buổi. Dùng cho câu hỏi rộng như 'phân tích tình hình chuyên cần và lớp nào cần chú ý'.",
  parameters: obj({ ...rangeProps, ...kindProp }),
  minRole: "viewer",
  kind: "read",
  async run(a, ctx) {
    const r = parseRange(a, vnToday(ctx.now)); const kind = parseKind(a);
    const L = await load(ctx, r.from, r.to, kind, null);
    const total = periodOf(L, r);
    const byClass = new Map<string, Student[]>();
    L.students.forEach((s: Student) => { const k = s.class_name || "(chưa có lớp)"; (byClass.get(k) ?? byClass.set(k, []).get(k)!).push(s); });
    const classes = [...byClass.entries()].map(([lop, list]) => { const g = L.core.summarizeGroup(list, L.closedDays, L.went); return { lớp: lop, số_em: g.students, em_buổi_phải_dự: g.required, em_buổi_đã_dự: g.attended, tỷ_lệ_phần_trăm: g.rate as number | null }; })
      .sort((x, y) => (x.tỷ_lệ_phần_trăm ?? 101) - (y.tỷ_lệ_phần_trăm ?? 101) || x.lớp.localeCompare(y.lớp, "vi"));
    const watch = L.students.filter((s: Student) => s.active).map((s: Student) => ({ s, streak: L.core.absentStreak(s, L.closedDays, L.went), t: L.core.summarizeDays(s, L.closedDays, L.went) }))
      .filter((x: { streak: number }) => x.streak >= 3).sort((x: { streak: number }, y: { streak: number }) => y.streak - x.streak);
    const shown = watch.slice(0, 10).map((x: { s: Student; streak: number; t: { rate: number | null } }) => ({ ...who(x.s, ctx), vắng_liên_tiếp_buổi: x.streak, tỷ_lệ_phần_trăm: x.t.rate }));
    const lowest = classes.find((c) => c.tỷ_lệ_phần_trăm != null);
    const text = `Từ ${r.from} đến ${r.to}: ${total.số_buổi_đã_diễn_ra} buổi đã diễn ra, chuyên cần chung ${total.tỷ_lệ_phần_trăm == null ? "chưa có dữ liệu" : total.tỷ_lệ_phần_trăm + "%"}` + (lowest ? `; lớp thấp nhất ${lowest.lớp} (${lowest.tỷ_lệ_phần_trăm}%)` : "") + `; ${watch.length} em vắng liên tiếp từ 3 buổi.`;
    return envelope(r, ctx, { summary_text: text, chung: total, các_lớp_xếp_từ_thấp_đến_cao: classes, tổng_số_em_vắng_liên_tiếp_từ_3_buổi: watch.length, số_em_hiển_thị: shown.length, học_sinh_cần_chú_ý: shown }, L.masses.length + L.students.length, { kind: kind ?? "cả hai" });
  },
};


// ----- công cụ tính toán thuần (không eval, không truy cập dữ liệu) -----
// Bộ phân tích biểu thức tự viết: số, + - * / ^, ngoặc, hàm sqrt abs round floor ceil min max, hằng pi e.
function evalExpr(src: string): number {
  const s = src.replace(/\s+/g, "").replace(/×/g, "*").replace(/÷/g, "/");
  if (!s || s.length > 200) throw new ArgError("Biểu thức rỗng hoặc dài quá 200 ký tự.");
  if (!/^[0-9+\-*/^().,a-z]+$/.test(s)) throw new ArgError("Biểu thức chỉ được gồm số, + - * / ^, ngoặc, và các hàm sqrt, abs, round, floor, ceil, min, max.");
  let i = 0, depth = 0;
  const fn: Record<string, (...a: number[]) => number> = { sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, min: Math.min, max: Math.max };
  const peek = () => s[i];
  function num(): number {
    const m = /^\d+(\.\d+)?/.exec(s.slice(i));
    if (m) { i += m[0].length; return Number(m[0]); }
    const id = /^[a-z]+/.exec(s.slice(i));
    if (!id) throw new ArgError("Biểu thức không hợp lệ.");
    i += id[0].length;
    if (id[0] === "pi") return Math.PI;
    if (id[0] === "e") return Math.E;
    if (!(id[0] in fn)) throw new ArgError(`Không hỗ trợ '${id[0]}'.`);
    if (peek() !== "(") throw new ArgError(`Hàm ${id[0]} cần ngoặc.`);
    i++; if (++depth > 20) throw new ArgError("Lồng ngoặc quá sâu.");
    const args: number[] = [add()];
    while (peek() === ",") { i++; args.push(add()); }
    if (peek() !== ")") throw new ArgError("Thiếu dấu đóng ngoặc."); i++; depth--;
    return fn[id[0]](...args);
  }
  function atom(): number {
    if (peek() === "(") { i++; if (++depth > 20) throw new ArgError("Lồng ngoặc quá sâu."); const v = add(); if (peek() !== ")") throw new ArgError("Thiếu dấu đóng ngoặc."); i++; depth--; return v; }
    if (peek() === "-") { i++; return -pow(); }
    if (peek() === "+") { i++; return pow(); }
    return num();
  }
  function pow(): number { const b = atom(); if (peek() === "^") { i++; const e = pow(); if (Math.abs(e) > 1000) throw new ArgError("Số mũ quá lớn."); return Math.pow(b, e); } return b; }
  function mul(): number { let v = pow(); while (peek() === "*" || peek() === "/") { const op = s[i++]; const r = pow(); if (op === "/") { if (r === 0) throw new ArgError("Chia cho 0."); v /= r; } else v *= r; } return v; }
  function add(): number { let v = mul(); while (peek() === "+" || peek() === "-") { const op = s[i++]; const r = mul(); v = op === "+" ? v + r : v - r; } return v; }
  const v = add();
  if (i !== s.length) throw new ArgError("Biểu thức không hợp lệ gần vị trí " + (i + 1) + ".");
  if (!Number.isFinite(v)) throw new ArgError("Kết quả không hữu hạn.");
  return v;
}
export const calculate: ToolDef = {
  name: "calculate",
  description: "Tính một biểu thức số học chính xác (cộng trừ nhân chia, lũy thừa ^, ngoặc, sqrt, abs, round, floor, ceil, min, max, pi, e). Dùng khi cần phép tính mà các công cụ dữ liệu không trả sẵn (ví dụ chênh lệch giữa hai số đã có) và cho bài toán số học. Dấu thập phân là dấu chấm.",
  parameters: obj({ expression: { type: "string", description: "Biểu thức, ví dụ (45-40)/45*100 hoặc sqrt(16)+2^3." } }, ["expression"]),
  minRole: "viewer",
  kind: "calc",
  timeoutMs: 2000,
  async run(a) {
    if (typeof a.expression !== "string") throw new ArgError("'expression' phải là chuỗi.");
    const v = evalExpr(a.expression);
    const r = Number(v.toPrecision(12));
    return { expression: a.expression, result: r, summary_text: `${a.expression.trim()} = ${r}` };
  },
};

export const mathTool: ToolDef = {
  name: "math",
  description: "Máy giải toán THPT chính xác (thuật toán nội bộ, KHÔNG phải AI đoán): đạo hàm, nguyên hàm/tích phân, giới hạn, giải phương trình/bất phương trình/hệ phương trình bậc nhất, rút gọn, tính giá trị. Trả về đáp án, các bước, và kết quả kiểm chứng độc lập. BẮT BUỘC dùng công cụ này cho mọi phép tính giải tích/đại số thay vì tự tính. Biểu thức viết dạng văn bản: x^2, sqrt(x), sin(2x), e^x, ln(x), pi, (x+1)/(x-1).",
  parameters: obj({
    op: { type: "string", enum: ["derivative", "integral", "limit", "solve", "inequality", "system", "simplify", "evaluate"], description: "Phép toán." },
    expression: { type: "string", description: "Biểu thức; với solve/inequality là cả phương trình/bất phương trình, ví dụ x^2-5x+6=0." },
    variable: { type: "string", description: "Biến (mặc định x)." },
    from: { type: "string", description: "Cận dưới của tích phân xác định." },
    to: { type: "string", description: "Cận trên (tích phân) hoặc điểm tiến tới (giới hạn): số, pi/2, inf, -inf, 2+, 2-." },
    order: { type: "integer", description: "Cấp đạo hàm 1-4." },
    at: { type: "string", description: "Tính đạo hàm tại giá trị này (tùy chọn)." },
    equations: { type: "array", items: { type: "string" }, description: "Danh sách phương trình cho op=system." },
  }, ["op"]),
  minRole: "viewer",
  kind: "calc",
  timeoutMs: 4000,
  async run(a) {
    if (typeof a.op !== "string") throw new ArgError("'op' phải là chuỗi.");
    const r = runMath({ op: a.op, expression: typeof a.expression === "string" ? a.expression : undefined, variable: typeof a.variable === "string" ? a.variable : undefined, from: typeof a.from === "string" ? a.from : undefined, to: typeof a.to === "string" ? a.to : undefined, order: typeof a.order === "number" ? a.order : undefined, at: typeof a.at === "string" ? a.at : undefined, equations: Array.isArray(a.equations) ? a.equations.filter((x): x is string => typeof x === "string").slice(0, 4) : undefined });
    if (!r.ok) return { op: r.op, supported: false, error: r.error, summary_text: `Máy giải toán không xử lý được: ${r.error}. KHÔNG tự đưa đáp án như đã kiểm chứng.` };
    return { op: r.op, answer: r.answer, exact: r.exact, steps: r.steps.slice(0, 14), verification: r.verification, notes: r.notes, summary_text: `${r.answer} (kiểm tra độc lập: ${r.verification.passed === true ? "khớp" : r.verification.passed === false ? "KHÔNG khớp" : "chưa kiểm tra được"})` };
  },
};

export const TOOLS: ToolDef[] = [getAttendanceSummary, getClassAttendanceStats, listNeedingAttention, getStudentAttendance, searchStudents, getOverview, comparePeriods, getTrend, calculate];

// Chạy một công cụ: kiểm tra tên, quyền, tham số, thời gian; mọi lỗi trả về dạng {error} để AI nói lại với người dùng (không làm sập cuộc trò chuyện).
export const TOOL_TIMEOUT_MS = 15_000;
export async function runTool(defs: ToolDef[], name: string, args: unknown, ctx: ToolCtx): Promise<{ result: Record<string, unknown>; ok: boolean; ms: number }> {
  const t0 = Date.now();
  const end = (ok: boolean, result: Record<string, unknown>) => ({ ok, result, ms: Date.now() - t0 });
  const t = allowedTools(defs, ctx.role).find((x) => x.name === name);
  if (!t) return end(false, { error: "Công cụ không tồn tại hoặc vai trò hiện tại không được dùng." });
  const a = args && typeof args === "object" && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      t.run(a, ctx),
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new TimeoutErr()), t.timeoutMs ?? TOOL_TIMEOUT_MS); }),
    ]);
    return end(true, result);
  } catch (e) {
    if (e instanceof ArgError) return end(false, { error: e.message });
    if (e instanceof TooMuch) return end(false, { error: "Phạm vi dữ liệu quá lớn. Hãy hỏi khoảng thời gian ngắn hơn hoặc theo từng lớp." });
    if (e instanceof TimeoutErr) return end(false, { error: "Công cụ phản hồi quá lâu. Thử lại với phạm vi nhỏ hơn." });
    return end(false, { error: "Không đọc được dữ liệu lúc này. Thử lại sau." });
  } finally {
    if (timer) clearTimeout(timer);
  }
}
class TimeoutErr extends Error {}
