// Bộ test cho lõi tính chuyên cần. Chạy: node --test tests/attendance-core.test.js
// Không cần cài gì thêm (dùng trình chạy test có sẵn của Node 18+). Không đụng Supabase, không dùng dữ liệu thật.
const test = require("node:test");
const assert = require("node:assert/strict");
require("../supabase/functions/hoa-giang-ai/attendance-core.js");

const TODAY = "2026-12-20";
function make(holidays = []) {
  return globalThis.AttendanceCore.create({ today: () => TODAY, holidays: () => holidays });
}
const mass = (id, date, kind = "Lễ", closed = false) => ({ id, mass_date: date, kind, title: "Lượt " + id, closed_at: closed ? date + "T10:00:00Z" : null });
const stu = (id, extra = {}) => ({ id, active: true, start_date: null, end_date: null, ...extra });
const wentOf = (...pairs) => new Set(pairs.map(([m, s]) => m + ":" + s));

test("một ngày nhiều lượt vẫn là MỘT buổi", () => {
  const core = make();
  const days = core.groupDays([mass(1, "2026-12-06"), mass(2, "2026-12-06", "Học"), mass(3, "2026-12-13")]);
  assert.equal(days.length, 2);
  assert.equal(days[0].date, "2026-12-13"); // ngày mới xếp trên
  assert.equal(days[1].masses.length, 2);
});

test("ngày đã qua tự khép lại, hôm nay chỉ khép khi bấm Kết thúc", () => {
  const core = make();
  const [past] = core.groupDays([mass(1, "2026-12-06")]);
  const [todayOpen] = core.groupDays([mass(2, TODAY)]);
  const [todayClosed] = core.groupDays([mass(3, TODAY, "Lễ", true)]);
  assert.equal(past.closed, true);
  assert.equal(todayOpen.closed, false);
  assert.equal(todayClosed.closed, true);
});

test("ngày chưa hoàn tất: không ai bị tính vắng", () => {
  const core = make();
  const [day] = core.groupDays([mass(1, TODAY)]);
  assert.equal(core.dayResult(stu(1), day, new Set()).state, "open");
  const t = core.summarizeDays(stu(1), [day], new Set());
  assert.equal(t.required, 0);
  assert.equal(t.rate, null);
});

test("đủ / một phần / vắng trong ngày có 2 lượt", () => {
  const core = make();
  const [day] = core.groupDays([mass(1, "2026-12-06"), mass(2, "2026-12-06", "Học")]);
  const went = wentOf([1, 10], [2, 10], [1, 11]);
  assert.equal(core.dayResult(stu(10), day, went).state, "full");
  assert.equal(core.dayResult(stu(11), day, went).state, "partial");
  assert.equal(core.dayResult(stu(12), day, went).state, "absent");
});

test("có mặt một phần đang tính là đã dự buổi (chờ Ban điều hành xác nhận)", () => {
  const core = make();
  assert.equal(globalThis.AttendanceCore.PARTIAL_COUNTS_AS_ATTENDED, true);
  const days = core.groupDays([mass(1, "2026-12-06"), mass(2, "2026-12-06", "Học"), mass(3, "2026-12-13")]);
  const went = wentOf([1, 10], [3, 10]); // ngày 6: một phần, ngày 13: đủ
  const t = core.summarizeDays(stu(10), days, went);
  assert.deepEqual([t.required, t.full, t.partial, t.absent, t.attended, t.rate], [2, 1, 1, 0, 2, 100]);
});

test("tỷ lệ = buổi đã dự / buổi phải dự, làm tròn", () => {
  const core = make();
  const days = core.groupDays([mass(1, "2026-12-06"), mass(2, "2026-12-13"), mass(3, "2026-12-14")]);
  const t = core.summarizeDays(stu(1), days, wentOf([1, 1])); // 1/3
  assert.equal(t.rate, 33);
  assert.equal(t.absent, 2);
});

test("ngày nghỉ toàn bộ không vào mẫu số", () => {
  const core = make([{ active: true, start_date: "2026-12-13", end_date: "2026-12-13" }]);
  const days = core.groupDays([mass(1, "2026-12-06"), mass(2, "2026-12-13")]);
  const t = core.summarizeDays(stu(1), days, wentOf([1, 1]));
  assert.equal(t.required, 1);
  assert.equal(t.rate, 100);
  assert.equal(core.countable(mass(2, "2026-12-13")), false);
});

test("kỳ nghỉ đã tắt (active=false) thì không có tác dụng", () => {
  const core = make([{ active: false, start_date: "2026-12-13", end_date: "2026-12-13" }]);
  assert.equal(core.countable(mass(2, "2026-12-13")), true);
});

test("em vào sinh hoạt muộn không bị tính vắng các buổi trước ngày vào", () => {
  const core = make();
  const days = core.groupDays([mass(1, "2026-12-06"), mass(2, "2026-12-13")]);
  const t = core.summarizeDays(stu(1, { start_date: "2026-12-13" }), days, new Set());
  assert.equal(t.required, 1);
  assert.equal(t.absent, 1);
});

test("em đã nghỉ (end_date) không bị tính vắng các buổi sau ngày nghỉ", () => {
  const core = make();
  const days = core.groupDays([mass(1, "2026-12-06"), mass(2, "2026-12-13")]);
  const t = core.summarizeDays(stu(1, { active: false, end_date: "2026-12-06" }), days, wentOf([1, 1]));
  assert.equal(t.required, 1);
  assert.equal(t.rate, 100);
});

test("GHI CHÚ: em ngưng sinh hoạt mà KHÔNG có end_date bị loại khỏi mọi ngày, kể cả quá khứ", () => {
  // Giao diện luôn đặt end_date khi ngưng (app.js: bật/tắt sinh hoạt), nhưng nhập Excel có thể tạo ra trường hợp này.
  const core = make();
  const days = core.groupDays([mass(1, "2026-12-06")]);
  const t = core.summarizeDays(stu(1, { active: false, end_date: null }), days, wentOf([1, 1]));
  assert.equal(t.required, 0);
  assert.equal(t.rate, null);
});

test("lọc theo loại buổi: ngày vẫn chỉ hoàn tất khi MỌI lượt (cả loại khác) đã kết thúc", () => {
  const core = make();
  const list = [mass(1, TODAY, "Lễ", true), mass(2, TODAY, "Học", false)];
  const days = core.groupDays(list, "Lễ");
  assert.equal(days.length, 1);
  assert.equal(days[0].masses.length, 1);
  assert.equal(days[0].closed, false); // lượt Học chưa kết thúc
});

test("ngày không có lượt thuộc loại đã chọn thì không xuất hiện", () => {
  const core = make();
  assert.equal(core.groupDays([mass(1, "2026-12-06", "Lễ")], "Học").length, 0);
});

test("vắng liên tiếp: dừng ngay khi có mặt ít nhất một lượt", () => {
  const core = make();
  const days = core.groupDays([mass(1, "2026-12-06"), mass(2, "2026-12-13"), mass(3, "2026-12-14")]).filter((d) => d.closed);
  assert.equal(core.absentStreak(stu(1), days, new Set()), 3);
  assert.equal(core.absentStreak(stu(1), days, wentOf([2, 1])), 1); // mới nhất (14) vắng, 13 có mặt
  assert.equal(core.absentStreak(stu(1), days, wentOf([3, 1])), 0);
});

test("vắng liên tiếp: bỏ qua ngày em chưa thuộc danh sách", () => {
  const core = make();
  const days = core.groupDays([mass(1, "2026-12-06"), mass(2, "2026-12-13")]);
  assert.equal(core.absentStreak(stu(1, { start_date: "2026-12-13" }), days, new Set()), 1);
});

test("tổng hợp nhóm = cộng theo em-buổi, không phải trung bình các tỷ lệ", () => {
  const core = make();
  const days = core.groupDays([mass(1, "2026-12-06"), mass(2, "2026-12-13")]);
  const list = [stu(1), stu(2, { start_date: "2026-12-13" })];
  const g = core.summarizeGroup(list, days, wentOf([1, 1], [2, 1]));
  // em 1: 2/2, em 2: 0/1 → 2/3 = 67%
  assert.equal(g.required, 3);
  assert.equal(g.attended, 2);
  assert.equal(g.rate, 67);
  assert.equal(g.daysClosed, 2);
});

test("nhãn lượt: thêm tên lượt khi một ngày có 2 lượt cùng loại", () => {
  const core = make();
  const [day] = core.groupDays([mass(1, "2026-12-06", "Lễ"), mass(2, "2026-12-06", "Lễ")]);
  assert.match(core.actLabel(day, day.masses[0]), /^Thánh lễ "/);
  const [one] = core.groupDays([mass(3, "2026-12-13", "Học")]);
  assert.equal(core.actLabel(one, one.masses[0]), "Giáo lý");
});
