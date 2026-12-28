// LÕI QUY TẮC CHUYÊN CẦN – MỘT NƠI ĐỊNH NGHĨA DUY NHẤT.
// File này được dùng bởi:
//   1) Trình duyệt (index.html nạp bằng thẻ <script>) cho Tổng quan, Thống kê, Hồ sơ học sinh;
//   2) Edge Function "hoa-giang-ai" (import) cho các công cụ số liệu của Hòa Giang AI.
// Không phụ thuộc DOM, Supabase hay Deno: chỉ là hàm thuần. Muốn đổi quy tắc thì sửa Ở ĐÂY rồi chạy bộ test.
//
// BUỔI SINH HOẠT = MỘT NGÀY.
// Mỗi dòng bảng masses là một LƯỢT điểm danh (Thánh lễ, Giáo lý...). Một ngày có thể có nhiều lượt nhưng chỉ là MỘT buổi.
//   Ngày hoàn tất  = mọi lượt trong ngày đã kết thúc (hoặc ngày đã qua). Chưa hoàn tất thì không ai bị tính vắng.
//   Vắng cả buổi   = vắng TẤT CẢ lượt của một ngày hoàn tất.
//   Có mặt đủ      = có mặt mọi lượt. Có mặt một phần = có ít nhất 1 lượt nhưng không đủ.
//   Ngày nghỉ toàn bộ không vào mẫu số. Ngày trước ngày vào sinh hoạt / sau ngày nghỉ của em không tính cho em đó.
// "Có mặt một phần" tạm tính là đã dự buổi (không bị tính vắng, không quy đổi nửa buổi); chờ Ban điều hành xác nhận.
(function (root) {
  "use strict";

  const RULE_VERSION = "V39";
  const PARTIAL_COUNTS_AS_ATTENDED = true;

  // env.today(): chuỗi ngày hôm nay "YYYY-MM-DD" (theo giờ địa phương).
  // env.holidays(): mảng kỳ nghỉ {active, start_date, end_date} (đọc lại mỗi lần gọi, vì danh sách có thể được tải lại).
  function create(env) {
    const holidayOn = (iso) => env.holidays().find((h) => h.active && h.start_date <= iso && iso <= h.end_date) || null;
    const countable = (m) => !holidayOn(m.mass_date);
    const kindOf = (m) => (m.kind === "Học" ? "Học" : "Lễ");
    const isClosed = (m) => Boolean(m.closed_at) || m.mass_date < env.today();

    // Em có thuộc danh sách của ngày này không (ngày vào, ngày nghỉ, đang sinh hoạt, ngày nghỉ toàn bộ)
    function isEligible(s, m) {
      if (holidayOn(m.mass_date)) return false;
      if (!s.active && !s.end_date) return false;
      if (s.start_date && s.start_date > m.mass_date) return false;
      if (s.end_date && s.end_date < m.mass_date) return false;
      return true;
    }

    // Gom các lượt thành các ngày sinh hoạt, ngày mới xếp trên. `closed`: mọi lượt trong ngày đã kết thúc.
    // `kind` (tùy chọn, "Lễ" | "Học"): chỉ GIỮ các lượt thuộc loại đó để tính có mặt, nhưng `closed` vẫn xét trên TẤT CẢ lượt của ngày
    // (list phải gồm đủ mọi lượt trong ngày). Ngày không có lượt thuộc loại đó thì không xuất hiện.
    function groupDays(list, kind = null) {
      const map = new Map();
      list.forEach((m) => {
        if (!map.has(m.mass_date)) map.set(m.mass_date, { date: m.mass_date, masses: [] });
        map.get(m.mass_date).masses.push(m);
      });
      const order = (m) => (kindOf(m) === "Lễ" ? 0 : 1);
      return [...map.values()]
        .map((d) => {
          const all = d.masses.sort((a, b) => order(a) - order(b) || a.id - b.id);
          return { date: d.date, masses: kind ? all.filter((m) => kindOf(m) === kind) : all, closed: all.every(isClosed) };
        })
        .filter((d) => d.masses.length)
        .sort((a, b) => b.date.localeCompare(a.date));
    }

    // Kết quả của MỘT em trong MỘT ngày. `went` là Set các chuỗi "idLượt:idEm".
    //   state: null (em không thuộc danh sách hôm đó) | "open" (ngày chưa hoàn tất) | "full" | "partial" | "absent"
    function dayResult(s, day, went) {
      const total = day.masses.length;
      const present = day.masses.filter((m) => went.has(m.id + ":" + s.id)).length;
      if (!isEligible(s, { mass_date: day.date })) return { state: null, present, total };
      if (!day.closed) return { state: "open", present, total };
      return { state: present === total ? "full" : present > 0 ? "partial" : "absent", present, total };
    }

    // Tổng hợp nhiều ngày cho một em. required = số buổi (ngày đã hoàn tất) em phải dự.
    function summarizeDays(s, days, went) {
      const t = { required: 0, full: 0, partial: 0, absent: 0, open: 0, attended: 0, rate: null, daysWent: 0, activities: 0 };
      days.forEach((day) => {
        const r = dayResult(s, day, went);
        t.activities += r.present;           // số lượt có mặt
        if (r.present) t.daysWent++;         // số ngày có mặt ít nhất 1 lượt
        if (r.state === "open") t.open++;
        else if (r.state) { t.required++; t[r.state]++; }
      });
      t.attended = t.full + (PARTIAL_COUNTS_AS_ATTENDED ? t.partial : 0);
      t.rate = t.required ? Math.round((t.attended / t.required) * 100) : null;
      return t;
    }

    // Tên ngắn của một lượt trong ngày; nếu ngày có 2 lượt cùng loại thì thêm tên lượt để phân biệt
    function actLabel(day, m) {
      const base = kindOf(m) === "Lễ" ? "Thánh lễ" : "Giáo lý";
      return day.masses.filter((x) => kindOf(x) === kindOf(m)).length > 1 ? `${base} "${m.title}"` : base;
    }

    // Tổng hợp một NHÓM em (cả lớp, hoặc toàn bộ) qua nhiều ngày: tỷ lệ chuyên cần tính theo em-buổi.
    // Cùng một định nghĩa với "Lớp cần chú ý" ở Tổng quan (Σ buổi đã dự / Σ buổi phải dự trên các ngày hoàn tất).
    function summarizeGroup(studentList, days, went) {
      const g = { students: studentList.length, required: 0, attended: 0, full: 0, partial: 0, absent: 0, open: 0, rate: null, daysClosed: 0, daysOpen: 0 };
      days.forEach((d) => (d.closed ? g.daysClosed++ : g.daysOpen++));
      studentList.forEach((s) => {
        const t = summarizeDays(s, days, went);
        g.required += t.required; g.attended += t.attended; g.full += t.full; g.partial += t.partial; g.absent += t.absent; g.open += t.open;
      });
      g.rate = g.required ? Math.round((g.attended / g.required) * 100) : null;
      return g;
    }

    // Số buổi vắng cả buổi liên tiếp gần nhất (tính từ ngày hoàn tất mới nhất lùi về trước). days phải mới → cũ và đã lọc ngày hoàn tất.
    function absentStreak(s, closedDays, went) {
      let streak = 0;
      for (const day of closedDays) {
        const r = dayResult(s, day, went);
        if (r.present) break;       // có mặt ít nhất 1 lượt: không phải vắng cả buổi
        if (r.state) streak++;      // ngày không thuộc danh sách của em thì bỏ qua
      }
      return streak;
    }

    return { holidayOn, countable, kindOf, isClosed, isEligible, groupDays, dayResult, summarizeDays, summarizeGroup, absentStreak, actLabel };
  }

  root.AttendanceCore = { create, RULE_VERSION, PARTIAL_COUNTS_AS_ATTENDED };
})(typeof globalThis !== "undefined" ? globalThis : this);
