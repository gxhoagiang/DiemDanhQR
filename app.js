// ===== 1. Kết nối và công cụ nhỏ =====
const $ = (id) => document.getElementById(id);

let db;                    // kết nối Supabase
let students = [];         // danh sách học sinh
let present = new Map();   // id học sinh -> giờ điểm danh (của buổi đang chọn)
let filter = "all";
let scanner = null;        // máy quét (null = camera đang tắt)
let lastText = "", lastTime = 0;
let popupTimer;
let masses = [];           // danh sách buổi lễ
let editingMass = null;    // buổi đang được sửa
let audio = null;          // dùng để phát tiếng bíp
let stats = [];            // kết quả thống kê đang hiện
let role = null;           // admin | editor | viewer
const ROLE_NAMES = { admin: "Admin", editor: "Được sửa", viewer: "Chỉ xem" };
const canEdit = () => role === "admin" || role === "editor";
let current = null;        // học sinh đang mở trong hộp thông tin
let editing = null;        // học sinh đang được sửa (null = đang thêm mới)

// Tạo thẻ HTML. Dùng textContent nên tên có ký tự lạ cũng không chạy thành code.
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function popup(message, color) {
  const box = $("popup");
  // Biểu tượng đi kèm màu: không phụ thuộc hoàn toàn vào màu sắc
  const icon = { green: "✔ ", red: "✖ ", orange: "⚠ " }[color] || "";
  box.textContent = /^[✔✖⚠]/.test(message) ? message : icon + message;
  box.style.background = `var(--${color})`;
  box.style.display = "block";
  if (navigator.vibrate) navigator.vibrate(150);
  if (color === "green") beep(1000, 0.12);
  else beep(300, 0.35);
  clearTimeout(popupTimer);
  popupTimer = setTimeout(() => (box.style.display = "none"), 2500);
}

// Phát tiếng bíp: cao = thành công, trầm = có vấn đề
let soundOn = true; // bật/tắt âm báo (nhớ trên từng máy)
try { soundOn = localStorage.getItem("soundOn") !== "0"; } catch { /* bỏ qua */ }
function beep(frequency, seconds) {
  if (!audio || !soundOn) return;
  const tone = audio.createOscillator();
  tone.frequency.value = frequency;
  tone.connect(audio.destination);
  tone.start();
  tone.stop(audio.currentTime + seconds);
}

// Tạo file CSV và tải về (Excel mở được)
function downloadCsv(name, rows) {
  const cell = (value) => {
    let text = String(value ?? "");
    if (/^[=+\-@]/.test(text)) text = "'" + text; // không cho Excel hiểu là công thức
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const csv = rows.map((row) => row.map(cell).join(",")).join("\r\n");
  // "\uFEFF" giúp Excel đọc đúng tiếng Việt
  const link = el("a");
  link.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// Supabase trả tối đa 1000 dòng mỗi lần, nên lấy từng đợt cho đủ
// ordered = true khi câu truy vấn đã tự sắp xếp (cần sắp xếp cố định để các đợt không bị trùng/sót)
async function fetchAll(makeQuery, ordered = false) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const query = ordered ? makeQuery() : makeQuery().order("mass_id").order("student_id");
    const rows = await run(query.range(from, from + 999));
    all.push(...rows);
    if (rows.length < 1000) return all;
  }
}

// Đổ danh sách lớp vào ô chọn, giữ nguyên lớp đang chọn
function fillClasses(select) {
  const old = select.value;
  const names = [...new Set(students.map((s) => s.class_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi"));
  select.replaceChildren(new Option("Tất cả các lớp", ""), ...names.map((n) => new Option(n, n)));
  if (names.includes(old)) select.value = old;
}

// Mọi lệnh gọi database đi qua đây để báo lỗi một chỗ
async function run(query) {
  const { data, error } = await query;
  if (error) {
    popup("Lỗi: " + error.message, "red");
    throw error;
  }
  return data;
}

const fullName = (s) => [s.saint_name, s.full_name].filter(Boolean).join(" ");
const massId = () => Number($("mass-select").value);

// Bỏ dấu và chữ hoa để tìm "nguyen van" ra "Nguyễn Văn"
const plain = (text) => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replaceAll("đ", "d");

// Em có thuộc danh sách của buổi này không? (tính theo ngày vào / ngày nghỉ sinh hoạt)
// Em cũ chưa có ngày vào thì tính từ đầu. Em ngưng sinh hoạt mà chưa có ngày nghỉ thì không tính nữa.
// Ngày nghỉ toàn bộ (bảng holidays): buổi rơi vào ngày nghỉ không phải buổi sinh hoạt thực tế,
// không ai bị tính vắng, không vào mẫu số chuyên cần, không tính cảnh báo vắng liên tiếp.
// Lịch sử điểm danh cũ vẫn được giữ nguyên trong database.
let holidays = [];

// Quy tắc chuyên cần nằm ở MỘT file dùng chung: supabase/functions/hoa-giang-ai/attendance-core.js
// (trình duyệt nạp bằng thẻ <script>, máy chủ Hòa Giang AI import cùng file đó). Ở đây chỉ nối vào dữ liệu của trang.
const CORE = AttendanceCore.create({ today: () => today(), holidays: () => holidays });
const { holidayOn, countable, isEligible, isClosed, groupDays, dayResult, summarizeDays, actLabel } = CORE; // CORE.absentStreak, CORE.summarizeGroup dùng ở nơi cần
const PARTIAL_COUNTS_AS_ATTENDED = AttendanceCore.PARTIAL_COUNTS_AS_ATTENDED;

// Loại buổi: "Lễ" = Thánh lễ (cột TL), "Học" = Giáo lý (cột GL)
const KIND_TAG = { Lễ: "TL", Học: "GL" };
const kindOf = (mass) => (mass.kind === "Học" ? "Học" : "Lễ");

// ===== BUỔI SINH HOẠT = MỘT NGÀY: xem attendance-core.js (groupDays, dayResult, summarizeDays, actLabel) =====
const guessKind = (title) => (plain(title).includes("giao ly") ? "Học" : "Lễ");

// Sắp xếp theo tên gọi (từ cuối), giống cách xếp danh sách lớp
function byName(a, b) {
  const last = (s) => s.full_name.trim().split(/\s+/).pop();
  return last(a).localeCompare(last(b), "vi") || a.full_name.localeCompare(b.full_name, "vi");
}

// Tên người quét: nhớ trên từng máy
const NAME_KEY = "scannerName";
const scannerName = () => $("scanner-name").value.trim();

// Ngày hôm nay theo giờ của máy, dạng 2026-12-31
function today() {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
const showDate = (iso) => iso.split("-").reverse().join("/");

// ===== 2. Đăng nhập =====
async function showScreen() {
  const { data } = await db.auth.getSession();
  let ok = false;
  if (data.session) {
    role = await run(db.rpc("my_role"));
    ok = Boolean(role);
    if (!ok) {
      await db.auth.signOut();
      popup("Tài khoản này chưa được cấp quyền", "red");
    }
  }
  $("login-view").hidden = ok;
  $("app-view").hidden = !ok;
  if (ok) {
    document.body.className = "role-" + role; // CSS ẩn nút không dùng được
    $("role-name").textContent = ROLE_NAMES[role];
    await loadStudents();
    await loadHolidays();
    await loadMasses();
    $("today-text").textContent = new Date().toLocaleDateString("vi-VN", { weekday: "long", day: "numeric", month: "numeric", year: "numeric" });
    try { if (localStorage.getItem("sidebarCollapsed") === "1") document.body.classList.add("sb-collapsed"); } catch { /* bỏ qua */ }
    document.querySelector('#sidebar [data-tab="dashboard"]').click();
  }
}

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const { error } = await db.auth.signInWithPassword({
    email: $("email").value.trim(),
    password: $("password").value,
  });
  if (error) return popup("Sai email hoặc mật khẩu", "red");
  $("password").value = "";
  await showScreen();
});

$("logout").addEventListener("click", async () => {
  await stopCamera();
  await db.auth.signOut();
  location.reload();
});

// Trạng thái ngày nghỉ: "ok" tải được | "missing" chưa chạy nang_cap_6.sql (bảng chưa có, coi như chưa có kỳ nghỉ nào)
// | "error" lỗi mạng/quyền/khác: KHÔNG biết có ngày nghỉ hay không, nên khóa điểm danh, thống kê, báo cáo (giữ danh sách cũ, không xóa gì).
let holidaysState = "unknown";
const holidaysReady = () => holidaysState === "ok" || holidaysState === "missing";

async function loadHolidays() {
  try {
    holidays = await fetchAll(() => db.from("holidays").select("*").order("start_date"), true);
    holidaysState = "ok";
  } catch (error) {
    const missing = error.code === "PGRST205" || error.code === "42P01" || /could not find the table|does not exist/i.test(error.message || "");
    if (missing) { holidays = []; holidaysState = "missing"; }
    else holidaysState = "error";
    console.warn("Không tải được ngày nghỉ:", error.code, error.message);
  }
  renderHolidayBanner();
}

async function ensureHolidays() {
  if (!holidaysReady()) await loadHolidays();
  return holidaysReady();
}

function renderHolidayBanner() {
  const bar = $("holiday-warning");
  if (!bar) return;
  bar.hidden = holidaysState === "ok" || holidaysState === "unknown";
  $("holiday-warning-text").textContent = holidaysState === "error"
    ? "Chưa tải được danh sách ngày nghỉ. Điểm danh, thống kê và báo cáo tạm khóa để tránh sai số."
    : "Chưa cài bản ngày nghỉ trong Supabase (chạy nang_cap_6.sql). Hiện chưa có ngày nghỉ nào.";
  $("holiday-retry").hidden = holidaysState !== "error";
}

$("holiday-retry").addEventListener("click", async () => {
  await loadHolidays();
  if (holidaysReady()) { await loadMasses(massId()); popup("Đã tải lại ngày nghỉ", "green"); }
});

// ===== 3. Buổi lễ =====
async function loadMasses(selectId) {
  masses = await fetchAll(() => db.from("masses").select("*").order("mass_date", { ascending: false }).order("id", { ascending: false }), true);
  // mới nhất xếp trên; cùng ngày thì Thánh lễ trước Giáo lý
  masses.sort((a, b) => b.mass_date.localeCompare(a.mass_date) || (kindOf(a) === "Lễ" ? 0 : 1) - (kindOf(b) === "Lễ" ? 0 : 1) || b.id - a.id);
  const select = $("mass-select");
  const now = today();
  const option = (m) => {
    // "13/12 · TL · CN III Mùa Vọng": ngắn gọn, nhìn là biết ngày và loại buổi (năm chỉ hiện khi khác năm nay)
    const day = showDate(m.mass_date).slice(0, m.mass_date.slice(0, 4) === now.slice(0, 4) ? 5 : 10);
    const node = el("option", `${day} · ${kindOf(m) === "Học" ? "GL" : "TL"} · ${m.title}${holidayOn(m.mass_date) ? " (nghỉ toàn bộ)" : ""}`);
    node.value = m.id;
    return node;
  };
  const group = (label, list) => {
    const node = document.createElement("optgroup");
    node.label = label;
    node.append(...list.map(option));
    return node;
  };
  const past = masses.filter((m) => m.mass_date <= now);          // hôm nay và đã qua: mới nhất xếp trên
  const soon = masses.filter((m) => m.mass_date > now).sort((a, b) => a.mass_date.localeCompare(b.mass_date) || (kindOf(a) === "Lễ" ? 0 : 1) - (kindOf(b) === "Lễ" ? 0 : 1)); // sắp tới: gần nhất xếp trên
  select.replaceChildren(...(soon.length
    ? [past.length && group("Hôm nay và đã qua", past), group("Sắp tới", soon)].filter(Boolean)
    : past.map(option)));
  if (!masses.length) select.append(new Option("Chưa có buổi lễ, hãy tạo bên dưới", ""));
  // Tự chọn: buổi vừa thao tác > Thánh lễ hôm nay > buổi hôm nay > buổi gần nhất đã qua > buổi sắp tới gần nhất
  const todays = past.filter((m) => m.mass_date === now);
  const usable = (list) => list.filter(countable);
  const auto = usable(todays).find((m) => kindOf(m) === "Lễ") || usable(todays)[0] || usable(past)[0] || usable(soon)[0] || todays[0] || past[0] || soon[0];
  const pick = selectId || auto?.id;
  if (pick) select.value = pick;
  await loadAttendance();
}

function resetMassForm() {
  editingMass = null;
  $("mass-title").value = "";
  $("mass-kind").value = "Lễ";
  $("mass-date").value = today();
  $("mass-save").textContent = "Tạo buổi";
  $("mass-cancel").hidden = true;
}

$("mass-cancel").addEventListener("click", resetMassForm);

$("mass-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const info = { mass_date: $("mass-date").value, title: $("mass-title").value.trim(), kind: $("mass-kind").value };
  if (!info.title) return popup("Hãy nhập tên buổi lễ", "orange");
  const edited = editingMass;
  if (!(await ensureHolidays())) return popup("Chưa tải được danh sách ngày nghỉ nên chưa lưu buổi được. Bấm Thử lại.", "red");
  const hol = holidayOn(info.mass_date);
  if (hol) {
    if (role !== "admin") return popup(`Ngày ${showDate(info.mass_date)} là ngày nghỉ toàn bộ (${hol.title}), không tạo buổi`, "orange");
    if (!confirm(`Ngày ${showDate(info.mass_date)} đang là ngày nghỉ toàn bộ (${hol.title}).\nBuổi này sẽ KHÔNG được tính vào thống kê. Vẫn tạo?`)) return;
  }
  const query = edited ? db.from("masses").update(info).eq("id", edited) : db.from("masses").insert(info);
  const mass = await run(query.select().single());
  resetMassForm();
  await loadMasses(mass.id);
  popup(edited ? "Đã sửa buổi lễ" : "Đã tạo buổi lễ", "green");
});

$("mass-edit").addEventListener("click", () => {
  const mass = masses.find((m) => m.id === massId());
  if (!mass) return popup("Chưa chọn buổi lễ", "orange");
  editingMass = mass.id;
  $("mass-date").value = mass.mass_date;
  $("mass-title").value = mass.title;
  $("mass-kind").value = kindOf(mass);
  $("mass-save").textContent = "Lưu thay đổi";
  $("mass-cancel").hidden = false;
  $("mass-manage").open = true;
  $("mass-details").open = true;
});

$("mass-delete").addEventListener("click", async () => {
  const mass = masses.find((m) => m.id === massId());
  if (!mass) return popup("Chưa chọn buổi lễ", "orange");
  await loadAttendance(); // lấy số mới nhất trước khi hỏi
  if (!confirm(`Xóa buổi "${showDate(mass.mass_date)} - ${mass.title}" và ${present.size} lượt điểm danh của buổi này? Không khôi phục được.`)) return;
  // Một giao dịch trong database: xóa điểm danh của buổi và buổi cùng lúc, lỗi thì không xóa gì
  await run(db.rpc("delete_mass", { p_id: mass.id }));
  resetMassForm();
  await loadMasses();
  popup("Đã xóa buổi lễ", "green");
});

$("mass-select").addEventListener("change", loadAttendance);

// Trạng thái buổi: Chuẩn bị (chưa tới ngày) → Đang diễn ra → Đã kết thúc (khóa điểm danh)
function massStatus(m) {
  if (m.closed_at) return "Đã kết thúc (đã khóa điểm danh)";
  if (m.mass_date > today()) return "Chuẩn bị (chưa diễn ra)";
  if (m.mass_date === today()) return "Đang diễn ra";
  return "Đã qua, chưa khóa";
}

function showMassStatus() {
  const m = masses.find((x) => x.id === massId());
  const hol = m ? holidayOn(m.mass_date) : null;
  $("mass-status").textContent = m ? "Trạng thái: " + (hol ? `NGHỈ TOÀN BỘ (${hol.title}). Không điểm danh, không tính vắng.` : massStatus(m)) : "";
  const mm = m;
  $("scan-context").textContent = !mm ? "Chưa chọn buổi. Hãy chọn hoặc tạo buổi trước khi điểm danh."
    : hol ? `Ngày nghỉ toàn bộ (${hol.title}): không điểm danh.`
    : `Đang điểm danh: ${kindOf(mm) === "Lễ" ? "Thánh lễ" : "Giáo lý"} · ${showDate(mm.mass_date)} · ${mm.title} · ${$("class-filter").value || "tất cả các lớp"}`
      + (mm.closed_at ? (role === "admin" ? " · ĐÃ KẾT THÚC (Admin vẫn ghi được)" : " · ĐÃ KẾT THÚC: không ghi thêm được") : "");
  $("scan-context").className = "scan-context" + (!mm || hol || mm.closed_at ? " warn" : "");
  $("mass-target").textContent = m ? `Các nút Kết thúc, Mở lại, Sửa, Xóa chỉ tác động lên buổi đang chọn: ${showDate(m.mass_date)} · ${m.title}` : "";
  $("mass-close").hidden = !m || Boolean(m.closed_at);
  $("mass-reopen").hidden = !m || !m.closed_at;
}

$("mass-close").addEventListener("click", async () => {
  const m = masses.find((x) => x.id === massId());
  if (!m) return popup("Chưa chọn buổi lễ", "orange");
  if (m.mass_date > today()) return popup("Buổi chưa diễn ra, chưa kết thúc được", "orange");
  if (!confirm(`Kết thúc buổi "${showDate(m.mass_date)} - ${m.title}"? Sau đó em nào chưa quét sẽ được tính là vắng, và chỉ Admin sửa được điểm danh buổi này.`)) return;
  await run(db.from("masses").update({ closed_at: new Date().toISOString() }).eq("id", m.id));
  await loadMasses(m.id);
  popup("Đã kết thúc buổi", "green");
});

$("mass-reopen").addEventListener("click", async () => {
  const m = masses.find((x) => x.id === massId());
  if (!m || !confirm("Mở lại buổi này để sửa điểm danh?")) return;
  await run(db.from("masses").update({ closed_at: null }).eq("id", m.id));
  await loadMasses(m.id);
  popup("Đã mở lại buổi", "green");
});

// ===== 4. Điểm danh =====
async function loadAttendance() {
  const id = massId();
  const rows = id ? await run(db.from("attendance").select("student_id, scanned_at, scanned_by, note").eq("mass_id", id)) : [];
  if (id !== massId()) return; // đã đổi buổi trong lúc chờ
  present = new Map(rows.map((r) => [r.student_id, r]));
  renderAttendance();
}

async function markPresent(student, note = "") {
  const id = massId();
  const mass = masses.find((m) => m.id === id);
  if (!mass) return popup("Hãy chọn hoặc tạo buổi lễ trước", "orange");
  if (!holidaysReady()) { loadHolidays(); return popup("Chưa tải được danh sách ngày nghỉ nên chưa điểm danh được. Bấm Thử lại ở thanh cảnh báo.", "red"); }
  const hol = holidayOn(mass.mass_date);
  if (hol) return popup(`Ngày ${showDate(mass.mass_date)} là ngày nghỉ toàn bộ (${hol.title}), không điểm danh`, "orange");
  if (mass.mass_date > today()) return popup("Buổi này chưa diễn ra, chưa điểm danh được", "orange");
  if (mass.closed_at && role !== "admin") return popup("Buổi này đã kết thúc, không điểm danh thêm được", "orange");
  const by = scannerName();
  if (!by) return popup("Hãy nhập tên người quét trước", "orange");
  const { error } = await db.from("attendance").insert({ mass_id: id, student_id: student.id, scanned_by: by, note });
  // 23505 = trùng khóa: em này đã được điểm danh (có thể bởi máy khác)
  if (error && error.code !== "23505") { addRecent("bad", fullName(student) + " (lỗi lưu)"); return popup("Chưa lưu được: " + error.message + ". Kiểm tra mạng rồi quét lại.", "red"); }
  if (error) { addRecent("dup", fullName(student)); popup(fullName(student) + " đã điểm danh rồi", "orange"); }
  else { addRecent("ok", fullName(student)); popup("✔ " + fullName(student), "green"); }
  await loadAttendance();
}

// Lượt quét gần đây (chỉ trong phiên này, không lưu): để người quét biết vừa rồi có ghi được không
const recentScans = [];
const RECENT_LABEL = { ok: "✔ Đã ghi", dup: "⚠ Đã điểm danh trước đó", bad: "✖ Chưa ghi" };
function addRecent(kind, text) {
  recentScans.unshift({ kind, text, at: new Date() });
  recentScans.length = Math.min(recentScans.length, 8);
  renderRecent();
}
function renderRecent() {
  $("recent-scans").replaceChildren(...(recentScans.length ? recentScans.map((r) => {
    const li = el("li"), info = el("span", r.text);
    info.append(el("small", RECENT_LABEL[r.kind]));
    li.append(info, el("small", r.at.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }), "muted"));
    return li;
  }) : [el("li", "Chưa quét em nào trong phiên này.", "empty")]));
}

$("manual-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const value = $("manual-code").value.trim();
  if (!value) return popup("Hãy nhập mã học sinh, ví dụ HS0001", "orange");
  lastText = ""; // nhập tay thì không chặn quét trùng trong 3 giây
  await onScan(value);
  $("manual-code").value = "";
  $("manual-code").focus();
});

async function onScan(text) {
  if (!canEdit()) return;
  const code = text.trim().toUpperCase();
  const now = Date.now();
  const same = code === lastText && now - lastTime < 3000;
  lastText = code;
  lastTime = now;
  if (same) return;

  if (!massId()) return popup("Hãy chọn hoặc tạo buổi lễ trước", "orange");
  let student = students.find((s) => s.code === code);
  if (!student) {
    await loadStudents(); // có thể admin khác vừa thêm
    student = students.find((s) => s.code === code);
  }
  if (!student) { addRecent("bad", "Mã không có trong danh sách: " + code); return popup("Mã không có trong danh sách: " + code, "red"); }
  if (!student.active) { addRecent("bad", fullName(student) + " (đã ngưng sinh hoạt)"); return popup(fullName(student) + " đã ngưng sinh hoạt", "orange"); }
  if (student.qr_enabled === false) { addRecent("bad", fullName(student) + " (thẻ bị vô hiệu hóa)"); return popup(`Thẻ QR của ${fullName(student)} đã bị vô hiệu hóa (mất thẻ?). Hãy điểm danh tay và ghi lý do`, "red"); }
  const only = $("class-filter").value;
  if (only && student.class_name !== only) {
    addRecent("bad", `${fullName(student)} (thuộc ${student.class_name}, đang điểm danh ${only})`);
    return popup(`${fullName(student)} thuộc ${student.class_name}, không phải ${only}`, "orange");
  }
  await markPresent(student);
}

function setCam(text, tone) {
  $("cam-state").textContent = text;
  $("cam-state").className = "cam-state " + tone;
}

async function stopCamera() {
  if (!scanner) return;
  const old = scanner;
  scanner = null;
  $("camera-btn").textContent = "Bật camera";
  setCam("● Camera chưa bật", "");
  await old.stop().catch(() => {});
}

$("camera-btn").addEventListener("click", async () => {
  if (scanner) return stopCamera();
  audio = audio || new AudioContext(); // trình duyệt chỉ cho bật tiếng sau khi người dùng bấm
  audio.resume();
  const button = $("camera-btn");
  button.disabled = true;
  const next = new Html5Qrcode("reader");
  setCam("◌ Đang khởi động camera…", "wait");
  try {
    await next.start({ facingMode: "environment" }, { fps: 10, qrbox: 230 }, onScan);
    scanner = next;
    button.textContent = "Tắt camera";
    setCam("● Camera sẵn sàng. Đưa thẻ QR vào khung.", "ok");
  } catch (error) {
    setCam("✖ Camera không hoạt động. Xem hướng dẫn bên dưới hoặc nhập mã thủ công.", "bad");
    popup("Không mở được camera. Xem mục \"Camera không hoạt động?\" bên dưới, hoặc nhập mã thủ công.", "red");
    $("camera-help").open = true;
  }
  button.disabled = false;
});

function classList() {
  const name = $("class-filter").value;
  const mass = masses.find((m) => m.id === massId());
  return students.filter((s) => (present.has(s.id) || (mass ? isEligible(s, mass) : s.active)) && (!name || s.class_name === name));
}

function renderAttendance() {
  fillClasses($("class-filter"));
  showMassStatus();
  const locked = Boolean(masses.find((m) => m.id === massId())?.closed_at) && role !== "admin";
  const list = classList();
  const nPresent = list.filter((s) => present.has(s.id)).length;
  // đếm theo lựa chọn "Điểm danh cho": chung hoặc một lớp
  $("scan-count").textContent = nPresent;
  $("scan-total").textContent = list.length;
  $("n-present").textContent = `(${nPresent})`;
  $("n-absent").textContent = `(${list.length - nPresent})`;

  const shown = list.filter((s) => filter === "all" || (filter === "present") === present.has(s.id));
  $("attendance-list").replaceChildren(...shown.map((s) => {
    const here = present.has(s.id);
    const li = el("li");
    const info = el("span", fullName(s));
    const row = present.get(s.id);
    const time = here ? " · " + new Date(row.scanned_at).toLocaleTimeString("vi-VN") : "";
    const by = here && row.scanned_by && canEdit() ? " · bởi " + row.scanned_by : "";
    info.append(el("small", `${s.code} · ${s.class_name}${time}${by}`));
    if (here && row.note) info.append(el("small", "Điểm danh tay: " + row.note));
    const tag = el("b", here ? "Có mặt" : "Vắng", "tag " + (here ? "present" : "absent"));
    // Nút sửa tay: khi quên thẻ hoặc quét nhầm
    const button = el("button", here ? "Bỏ điểm danh" : "Điểm danh", here ? "ghost danger" : "");
    button.addEventListener("click", async () => {
      if (!massId()) return popup("Hãy tạo buổi lễ trước", "orange");
      if (!here) return askReason(s);
      if (!confirm(`Bỏ điểm danh ${fullName(s)}?`)) return;
      await run(db.from("attendance").delete().eq("mass_id", massId()).eq("student_id", s.id));
      await loadAttendance();
    });
    li.append(info, tag);
    if (canEdit() && !locked) li.append(button);
    return li;
  }));
}

document.querySelectorAll("[data-filter]").forEach((button) => {
  button.addEventListener("click", () => {
    filter = button.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach((b) => b.classList.toggle("active", b === button));
    renderAttendance();
  });
});

$("class-filter").addEventListener("change", renderAttendance);

// Điểm danh tay: hỏi lý do (quên thẻ, mất thẻ...) rồi mới ghi
let reasonFor = null;
function askReason(student) {
  if (!massId()) return popup("Hãy tạo buổi lễ trước", "orange");
  reasonFor = student;
  $("reason-who").textContent = `${fullName(student)} (${student.code})`;
  $("reason-note").value = "";
  $("reason-dialog").showModal();
}
$("reason-close").addEventListener("click", () => $("reason-dialog").close());
$("reason-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const note = [$("reason-kind").value, $("reason-note").value.trim()].filter(Boolean).join(": ");
  const student = reasonFor;
  $("reason-dialog").close(); // đóng trước để thông báo nổi không bị che
  if (student) await markPresent(student, note);
});

$("scanner-name").addEventListener("input", () => {
  try { localStorage.setItem(NAME_KEY, scannerName()); } catch { /* máy chặn lưu: bỏ qua */ }
});

$("export-mass").addEventListener("click", async () => {
  const mass = masses.find((m) => m.id === massId());
  if (!mass) return popup("Chưa chọn buổi lễ", "orange");
  await loadAttendance();
  downloadCsv(`diem-danh-${mass.mass_date}.csv`, [
    ["Mã", "Tên thánh", "Họ và tên", "Lớp", "Trạng thái", "Giờ quét", "Người quét", "Ghi chú"],
    ...classList().map((s) => {
      const row = present.get(s.id);
      return [s.code, s.saint_name, s.full_name, s.class_name, row ? "Có mặt" : "Vắng",
        row ? new Date(row.scanned_at).toLocaleTimeString("vi-VN") : "", row?.scanned_by ?? "", row?.note ?? ""];
    }),
  ]);
});

// ===== 5. Học sinh và thẻ QR =====
async function loadStudents() {
  students = await fetchAll(() => db.from("students").select("*").order("code"), true);
  fillClasses($("class-filter"));
  fillClasses($("print-class"));
  $("print-class").options[0].text = "-- Chọn lớp --";
  fillClasses($("st-class"));
  if (stView.cls && ![...$("st-class").options].some((o) => o.value === stView.cls)) stView.cls = ""; // lớp không còn tồn tại
  syncStControls();
  renderStudents();
  renderPromote();
}

// Bộ lọc, sắp xếp, phân trang của danh sách học sinh (nhớ trên từng máy)
let stView = { cls: "", status: "", sort: "code", size: 25, page: 0 };
try { Object.assign(stView, JSON.parse(localStorage.getItem("stView") || "{}"), { page: 0 }); } catch { /* bỏ qua */ }
const saveStView = () => { try { localStorage.setItem("stView", JSON.stringify(stView)); } catch { /* bỏ qua */ } };
const givenName = (s) => s.full_name.trim().split(/\s+/).pop(); // tên gọi (từ cuối) để xếp A-Z theo kiểu Việt Nam
const SORTERS = {
  code: (a, b) => a.code.localeCompare(b.code, "vi", { numeric: true }),
  newest: (a, b) => b.code.localeCompare(a.code, "vi", { numeric: true }),
  name: (a, b) => givenName(a).localeCompare(givenName(b), "vi") || a.full_name.localeCompare(b.full_name, "vi"),
  class: (a, b) => a.class_name.localeCompare(b.class_name, "vi", { numeric: true }) || SORTERS.name(a, b),
};
function searchResult() {
  const key = plain($("search").value.trim());
  return students
    .filter((s) => plain(`${s.code} ${fullName(s)} ${s.class_name}`).includes(key))
    .filter((s) => !stView.cls || s.class_name === stView.cls)
    .filter((s) => !stView.status || (stView.status === "active") === Boolean(s.active))
    .sort(SORTERS[stView.sort] || SORTERS.code);
}

function renderStudents() {
  const all = searchResult();
  const size = stView.size || all.length || 1;
  const pages = Math.max(1, Math.ceil(all.length / size));
  stView.page = Math.min(stView.page, pages - 1);
  const from = stView.page * size;
  const shown = all.slice(from, from + size);
  $("st-info").textContent = !students.length ? "" : all.length ? `Hiển thị ${from + 1}–${from + shown.length} trong ${all.length} học sinh` : "";
  $("st-pager").hidden = pages <= 1;
  $("st-page").textContent = `Trang ${stView.page + 1} / ${pages}`;
  $("st-prev").disabled = stView.page === 0;
  $("st-next").disabled = stView.page >= pages - 1;
  if (!shown.length) {
    const li = el("li", "", "empty");
    if (!students.length) li.append("Chưa có học sinh nào. Thêm từng em ở biểu mẫu phía trên, hoặc nhập cả lớp từ file Excel.");
    else {
      li.append("Không tìm thấy học sinh phù hợp. Thử đổi từ khóa hoặc bỏ bớt bộ lọc. ");
      const clear = el("button", "Xóa bộ lọc", "ghost");
      clear.type = "button";
      clear.addEventListener("click", () => {
        $("search").value = ""; stView.cls = ""; stView.status = ""; stView.page = 0; saveStView(); syncStControls(); renderStudents();
      });
      li.append(clear);
    }
    return $("student-list").replaceChildren(li);
  }
  $("student-list").replaceChildren(...shown.map((s) => {
    const li = el("li");
    const info = el("span", fullName(s));
    info.append(el("small", `${s.code} · ${s.class_name}${s.area ? " · Khu " + s.area : ""}${s.active ? "" : " · đã ngưng"}`));
    const button = el("button", "Xem", "ghost");
    button.addEventListener("click", () => openDetail(s));
    // Các ô dưới đây chỉ hiện ở dạng bảng (màn hình rộng); điện thoại dùng dòng phụ trong info
    li.append(info, el("span", s.code, "tcell"), el("span", s.class_name, "tcell"), el("span", s.area || "–", "tcell"), el("span", s.active ? "Đang sinh hoạt" : "Đã ngưng", "tcell" + (s.active ? "" : " off")), button);
    return li;
  }));
}

function syncStControls() {
  $("st-class").value = stView.cls; $("st-status").value = stView.status; $("st-sort").value = stView.sort; $("st-size").value = String(stView.size);
}
$("search").addEventListener("input", () => { stView.page = 0; renderStudents(); });
[["st-class", "cls"], ["st-status", "status"], ["st-sort", "sort"], ["st-size", "size"]].forEach(([id, key]) => {
  $(id).addEventListener("change", () => {
    stView[key] = key === "size" ? Number($(id).value) : $(id).value;
    stView.page = 0; saveStView(); renderStudents();
  });
});
$("st-prev").addEventListener("click", () => { stView.page--; renderStudents(); $("student-list").scrollIntoView({ block: "start" }); });
$("st-next").addEventListener("click", () => { stView.page++; renderStudents(); $("student-list").scrollIntoView({ block: "start" }); });

// Biểu mẫu thêm/sửa học sinh nằm trong ngăn trượt bên phải
let formDirty = false;
function openForm() {
  $("student-form").classList.add("open");
  $("drawer-overlay").hidden = false;
  formDirty = false;
  setTimeout(() => $("name").focus(), 50);
}
function closeForm(ask) {
  if (ask && formDirty && !confirm("Bạn đã nhập dở thông tin chưa lưu. Đóng và bỏ phần đã nhập?")) return;
  $("student-form").classList.remove("open");
  $("drawer-overlay").hidden = true;
  formDirty = false;
  resetForm();
}
// Đưa biểu mẫu về chế độ "thêm mới"
function resetForm() {
  editing = null;
  $("student-form").reset();
  $("form-title").textContent = "Thêm học sinh";
  $("save-btn").textContent = "Thêm và tạo mã";
  $("cancel-edit").hidden = true;
}

$("cancel-edit").addEventListener("click", () => closeForm(true));
$("add-student-btn").addEventListener("click", () => { resetForm(); openForm(); });
$("form-close").addEventListener("click", () => closeForm(true));
$("drawer-overlay").addEventListener("click", () => closeForm(true));
$("student-form").addEventListener("input", () => (formDirty = true));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("student-form").classList.contains("open")) closeForm(true); });
// Cảnh báo khi tải lại / đóng tab lúc đang nhập dở
window.addEventListener("beforeunload", (e) => { if (formDirty && $("student-form").classList.contains("open")) { e.preventDefault(); e.returnValue = ""; } });

$("student-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const info = {
    saint_name: $("saint").value.trim(),
    full_name: $("name").value.trim(),
    birth_date: $("birth").value || null,
    birth_text: $("birth").value ? "" : $("birth-text").value.trim(), // ngày sinh chưa đủ, ghi dạng chữ
    gender: $("gender").value,
    class_name: $("class").value.trim(),
    area: $("area").value.trim(),
  };
  // Ngày vào sinh hoạt: để trống khi thêm mới thì database tự lấy hôm nay; khi sửa thì để trống = giữ nguyên
  if ($("start-date").value) info.start_date = $("start-date").value;
  if (!info.full_name || !info.class_name) return popup("Hãy nhập đủ họ tên và lớp", "orange");

  // Đang sửa thì cập nhật (giữ nguyên mã), không thì thêm mới
  const query = editing
    ? db.from("students").update(info).eq("id", editing.id)
    : db.from("students").insert(info);
  const student = await run(query.select().single());
  closeForm(false);
  await loadStudents();
  renderAttendance();
  await openDetail(student); // hiện thẻ QR
});

$("detail-edit").addEventListener("click", () => {
  editing = current;
  $("saint").value = editing.saint_name;
  $("name").value = editing.full_name;
  $("birth").value = editing.birth_date || "";
  $("birth-text").value = editing.birth_text || "";
  $("gender").value = editing.gender;
  $("class").value = editing.class_name;
  $("area").value = editing.area || "";
  $("start-date").value = editing.start_date || "";
  $("form-title").textContent = "Sửa " + editing.code;
  $("save-btn").textContent = "Lưu thay đổi";
  $("cancel-edit").hidden = false;
  $("detail").close();
  openForm();
});

$("export-students").addEventListener("click", () => {
  downloadCsv(`hoc-sinh-${today()}.csv`, [
    ["Mã", "Tên thánh", "Họ và tên", "Ngày sinh", "Giới tính", "Lớp", "Sinh hoạt"],
    ...searchResult().map((s) => [s.code, s.saint_name, s.full_name,
      s.birth_date ? showDate(s.birth_date) : "", s.gender, s.class_name, s.active ? "Có" : "Đã ngưng"]),
  ]);
});

// Đổi "5/3/2015" thành "2015-03-05"; trả về null nếu ngày không hợp lệ
function parseDate(text) {
  const match = text.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (!match) return null;
  const [, d, m, y] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCDate() !== d || date.getUTCMonth() !== m - 1) return null;
  const iso = date.toISOString().slice(0, 10);
  return iso <= today() ? iso : null;
}

$("import-btn").addEventListener("click", async () => {
  await loadStudents();
  const key = (s) => `${s.full_name.toLowerCase()}|${s.birth_date || ""}|${s.birth_date ? "" : s.class_name.toLowerCase()}`;
  const seen = new Set(students.map(key));
  const rows = [], errors = [];
  let skipped = 0;

  $("import-text").value.split("\n").forEach((line, i) => {
    if (!line.trim()) return;
    // Excel dán ra các cột cách nhau bằng phím Tab ("\t")
    const [saint = "", name = "", birth = "", gender = "", className = "", area = ""] = line.split("\t").map((c) => c.trim());
    const date = birth ? parseDate(birth) : null; // ngày sinh, giới tính có thể để trống, bổ sung sau
    const partial = birth && !date ? birth : ""; // ngày sinh chưa đủ (vd .../10/2019): giữ dạng chữ
    const g = gender ? { nam: "Nam", "nữ": "Nữ" }[gender.normalize("NFC").toLowerCase()] : "";
    if (!name || g === undefined) {
      errors.push(`Dòng ${i + 1}: ${!name ? "thiếu họ tên" : "giới tính phải là Nam hoặc Nữ (hoặc để trống)"}`);
      return;
    }
    const row = { saint_name: saint, full_name: name, birth_date: date, birth_text: partial, gender: g, class_name: className || clean($("import-default-class")?.value) || NO_CLASS, area };
    if (seen.has(key(row))) return skipped++; // đã có trong danh sách
    seen.add(key(row));
    rows.push(row);
  });

  // Có lỗi thì không nhập gì cả, để sửa xong dán lại
  $("paste-errors").textContent = errors.join("\n");
  if (errors.length) return popup("Có dòng sai, chưa nhập em nào", "red");
  if (!rows.length) return popup(`Không có em mới (bỏ qua ${skipped} em trùng)`, "orange");
  if (!confirm(`Nhập ${rows.length} em mới? (bỏ qua ${skipped} em trùng)`)) return;
  await run(db.from("students").insert(rows));
  $("import-text").value = "";
  await loadStudents();
  renderAttendance();
  popup(`Đã nhập ${rows.length} em`, "green");
});

function drawQr(box, code) {
  box.replaceChildren();
  new QRCode(box, { text: code, width: 240, height: 240 });
}

// Tên giáo xứ in trên thẻ: thêm dòng const CARD_ORG = "..."; vào config.js
const cardOrg = () => (typeof CARD_ORG === "undefined" ? "GIÁO XỨ ..." : CARD_ORG);

// Năm học: từ tháng 8 trở đi tính là năm học mới
function schoolYear() {
  const [y, m] = today().split("-").map(Number);
  return m >= 8 ? `${y} - ${y + 1}` : `${y - 1} - ${y}`;
}

// Tạo một thẻ học sinh (dùng cho cả xem trước và in)
function makeCard(s) {
  const card = el("div", "", "id-card");

  const head = el("div", "", "id-head");
  head.append(el("b", cardOrg()), el("span", `THẺ HỌC SINH GIÁO LÝ · ${schoolYear()}`));

  const body = el("div", "", "id-body");
  const info = el("div", "", "id-info");
  if (s.saint_name) info.append(el("span", s.saint_name, "id-saint"));
  info.append(el("strong", s.full_name, s.full_name.length > 20 ? "id-name long" : "id-name"));
  if (s.birth_date) info.append(el("span", "Sinh ngày: " + showDate(s.birth_date)));
  info.append(el("span", "Lớp: " + (s.class_name || "")));

  const side = el("div", "", "id-side");
  const qr = el("div", "", "id-qr");
  drawQr(qr, s.code);
  side.append(qr, el("b", s.code));

  body.append(el("div", "Ảnh", "id-photo"), info, side);
  card.append(head, body);
  return card;
}

async function openDetail(s) {
  current = s;
  $("detail-card").replaceChildren(makeCard(s));
  $("detail-info").textContent = [
    "Ngày sinh: " + (s.birth_date ? showDate(s.birth_date) : s.birth_text ? s.birth_text + " (chưa đủ)" : "(chưa có)"),
    "Giới tính: " + (s.gender || "(chưa có)"),
    "Lớp: " + (s.class_name || "(chưa có)"),
    "Khu: " + (s.area || "(chưa có)"),
    "Thẻ QR: " + (s.qr_enabled === false ? "ĐÃ VÔ HIỆU HÓA" : "đang dùng được"),
  ].join(" · ");
  $("detail-qr").textContent = s.qr_enabled === false ? "Bật lại thẻ QR" : "Vô hiệu hóa thẻ QR";
  $("detail-toggle").textContent = s.active ? "Ngưng sinh hoạt" : "Cho sinh hoạt lại";
  $("detail-history").replaceChildren();
  $("detail").showModal();

  const rows = await run(db.from("attendance").select("mass_id").eq("student_id", s.id));
  const past = (await fetchAll(() => db.from("masses").select("*").order("mass_date", { ascending: false }).order("id", { ascending: false }), true))
    .filter((m) => m.mass_date <= today() && isEligible(s, m)); // bỏ buổi sắp tới, ngày nghỉ và buổi trước ngày em vào sinh hoạt
  if (current !== s) return;
  const went = new Set(rows.map((r) => r.mass_id + ":" + s.id));
  const days = groupDays(past); // một ngày = một buổi; các lượt điểm danh trong ngày vẫn hiện riêng bên dưới
  const t = summarizeDays(s, days, went);
  $("detail-info").textContent += ` · Có mặt ${t.attended}/${t.required} buổi`
    + (t.partial ? ` (trong đó ${t.partial} buổi có mặt một phần)` : "")
    + (t.absent ? ` · Vắng cả buổi: ${t.absent}` : "")
    + (t.open ? ` · ${t.open} buổi chưa kết thúc, chưa tính` : "");
  $("detail-history").replaceChildren(...days.slice(0, 20).map((day) => {
    const r = dayResult(s, day, went);
    const multi = day.masses.length > 1;
    const li = el("li");
    const who = el("span", `${showDate(day.date)} - ${day.masses.map((m) => m.title).join(" + ")}`);
    if (multi) who.append(el("small", day.masses.map((m) => `${actLabel(day, m)}: ${went.has(m.id + ":" + s.id) ? "có mặt" : "vắng"}`).join(" · ")));
    const [text, cls] = r.state === "open" ? [r.present ? "Chưa kết thúc (đã quét)" : "Chưa kết thúc", ""]
      : r.state === "full" ? ["Có mặt", "present"]
      : r.state === "partial" ? ["Có mặt một phần", "partial"]
      : [multi ? "Vắng cả buổi" : "Vắng", "absent"];
    li.append(who, el("b", text, "tag " + cls));
    return li;
  }));
}

$("detail-close").addEventListener("click", () => $("detail").close());

// Admin vô hiệu hóa thẻ QR (mất thẻ): mã HS và thẻ khác không đổi; quét thẻ này bị từ chối, vẫn điểm danh tay được (có ghi chú)
$("detail-qr").addEventListener("click", async () => {
  const off = current.qr_enabled !== false;
  if (!confirm(off
    ? `Vô hiệu hóa thẻ QR của ${fullName(current)} (${current.code})?\nThẻ cũ sẽ không quét được nữa. Em vẫn điểm danh tay được. Có thể bật lại bất cứ lúc nào.`
    : `Bật lại thẻ QR của ${fullName(current)} (${current.code})?`)) return;
  await run(db.from("students").update({ qr_enabled: !off }).eq("id", current.id));
  $("detail").close();
  await loadStudents();
  renderAttendance();
  popup(off ? "Đã vô hiệu hóa thẻ QR" : "Đã bật lại thẻ QR", "green");
});

$("detail-toggle").addEventListener("click", async () => {
  // Ngưng sinh hoạt thì ghi ngày nghỉ (các buổi sau đó không tính vắng); cho sinh hoạt lại thì xóa ngày nghỉ
  await run(db.from("students").update({ active: !current.active, end_date: current.active ? today() : null }).eq("id", current.id));
  $("detail").close();
  await loadStudents();
  renderAttendance();
});

function printCards(list) {
  $("print-area").replaceChildren(...list.map(makeCard));
  $("detail").close();
  setTimeout(() => window.print(), 300); // đợi vẽ xong mã QR
}

$("detail-print").addEventListener("click", () => printCards([current]));
$("print-class-btn").addEventListener("click", () => {
  const name = $("print-class").value;
  if (!name) return popup("Hãy chọn lớp cần in thẻ", "orange");
  const list = students.filter((s) => s.active && s.class_name === name).sort(byName);
  if (!list.length) return popup("Lớp này chưa có em nào đang sinh hoạt", "orange");
  if (confirm(`In thẻ cho ${list.length} em lớp ${name}?`)) printCards(list);
});
$("print-all").addEventListener("click", () => printCards(searchResult().filter((s) => s.active)));

// ===== Nhập học sinh từ Excel (nhiều file một lúc; chỉ bắt buộc có Họ tên) =====
const HEADERS = ["Tên thánh", "Họ và tên", "Ngày sinh", "Giới tính", "Lớp"];
const OPTIONAL_HEADERS = ["Khu"]; // cột không bắt buộc
const NO_CLASS = "Chưa xếp lớp";
const KNOWN_CLASSES = ["Đồng Mạ Non", "Nảy Mầm", ...["I", "II", "III"].flatMap((n) => ["Rước Lễ", "Thêm Sức"].map((c) => `${c} ${n}`))];

// Chuẩn hóa chữ để so sánh (tiếng Việt có 2 kiểu gõ dấu nên cần normalize)
const clean = (value) => String(value ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
const same = (value) => clean(value).toLowerCase();

// Đổi ngày trong Excel (số, chữ 20/03/2015 hoặc 2015-03-20) thành 2015-03-20. Sai thì trả về null.
function toDate(value, allowFuture = false) {
  let y, m, d;
  if (typeof value === "number") {
    const parts = XLSX.SSF.parse_date_code(value);
    if (!parts) return null;
    ({ y, m, d } = parts);
  } else {
    const text = clean(value);
    let match = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (match) [d, m, y] = match.slice(1).map(Number);
    else if ((match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/))) [y, m, d] = match.slice(1).map(Number);
    else return null;
  }
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCDate() !== d || check.getUTCMonth() !== m - 1) return null; // ví dụ 31/02
  const iso = check.toISOString().slice(0, 10);
  return y >= 1900 && y <= 2100 && (allowFuture || iso <= today()) ? iso : null;
}

// Số 1/2/3 đứng riêng thành I/II/III để "Thêm Sức 3" khớp "Thêm Sức III"
const classKey = (text) => plain(text).replace(/\b3\b/g, "iii").replace(/\b2\b/g, "ii").replace(/\b1\b/g, "i").replace(/\s+/g, " ").trim();

// Đoán lớp từ chữ (dòng tiêu đề, tên file): lấy tên lớp dài nhất xuất hiện nguyên từ
function guessClass(texts) {
  const names = [...new Set([...students.map((s) => s.class_name).filter((c) => c && c !== NO_CLASS), ...KNOWN_CLASSES])];
  for (const text of texts) {
    const hay = " " + classKey(text).replace(/[^a-z0-9]+/g, " ") + " ";
    let best = null;
    for (const name of names) {
      const k = classKey(name).replace(/[^a-z0-9]+/g, " ");
      if (k && hay.includes(" " + k + " ") && (!best || k.length > best.k.length)) best = { name, k };
    }
    if (best) return best.name;
  }
  return "";
}

// Tìm dòng tiêu đề (trong 15 dòng đầu) và vị trí các cột. Chỉ cần có cột Họ tên.
function findColumns(rows) {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const cells = (rows[r] || []).map((c) => plain(clean(c)).replace(/\s+/g, " "));
    let name = cells.findIndex((c) => c === "ho va ten" || c === "ho ten" || c === "ho & ten");
    if (name < 0) name = cells.findIndex((c) => c === "ten" || c === "hoc sinh");
    if (name < 0) continue;
    const find = (test) => cells.findIndex(test);
    return {
      headerRow: r, name,
      saint: find((c) => c === "ten thanh" || c === "thanh"),
      birth: find((c) => c.includes("sinh") && !c.includes("noi sinh")),
      gender: find((c) => c.includes("gioi tinh") || c === "phai"),
      className: find((c) => c === "lop" || c === "ten lop"),
      area: find((c) => c === "khu" || c === "giao khu"),
    };
  }
  return null;
}

// Đọc 1 file: chọn sheet "DANH SÁCH" (hoặc sheet đầu có cột Họ tên), bỏ qua sheet điểm/điểm danh
function readWorkbook(book, fileName, defaultClass) {
  const order = [...book.SheetNames].sort((a, b) => (plain(b) === "danh sach") - (plain(a) === "danh sach"));
  let sheetName = "", rows = [], cols = null;
  for (const name of order) {
    rows = XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, blankrows: true, raw: true });
    cols = findColumns(rows);
    if (cols) { sheetName = name; break; }
  }
  const info = { sheet: sheetName, note: "", rows: [], skipped: 0, noName: 0, warnings: [] };
  if (!cols) { // không thấy tiêu đề: coi cột A là danh sách họ tên
    sheetName = book.SheetNames[0];
    rows = XLSX.utils.sheet_to_json(book.Sheets[sheetName], { header: 1, blankrows: true, raw: true });
    cols = { headerRow: -1, name: 0, saint: -1, birth: -1, gender: -1, className: -1, area: -1 };
    info.sheet = sheetName;
    info.note = "không thấy dòng tiêu đề, coi cột A là họ tên";
  }
  const titleText = rows.slice(0, Math.max(cols.headerRow, 0)).flat().map(clean).join(" ");
  const fileClass = guessClass([titleText, fileName.replace(/\.[^.]+$/, "")]);
  info.fileClass = fileClass || defaultClass || NO_CLASS;
  info.hasClassCol = cols.className >= 0;
  info.classFrom = fileClass ? "tên file/tiêu đề" : defaultClass ? "ô lớp mặc định" : info.hasClassCol ? "cột Lớp" : "chưa biết";

  rows.slice(cols.headerRow + 1).forEach((row, i) => {
    const name = clean(row[cols.name]);
    const line = cols.headerRow + 2 + i;
    if (!name || /^\d+$/.test(name)) { if (row.some((c) => clean(c) && !/^\d+$/.test(clean(c)))) info.noName++; return; }
    const cell = (c) => (c >= 0 ? row[c] : "");
    const birthRaw = clean(cell(cols.birth));
    const birthDate = birthRaw ? toDate(cell(cols.birth)) : null;
    const genderRaw = clean(cell(cols.gender));
    const gender = genderRaw ? ({ nam: "Nam", nu: "Nữ" })[plain(genderRaw)] ?? "" : "";
    if (genderRaw && !gender) info.warnings.push(`Dòng ${line}: ${name} (giới tính "${genderRaw}" không hiểu, để trống)`);
    if (birthRaw && !birthDate) info.warnings.push(`Dòng ${line}: ${name} (ngày sinh "${birthRaw}" chưa đủ/sai, lưu dạng chữ)`);
    info.rows.push({
      saint_name: clean(cell(cols.saint)), full_name: name,
      birth_date: birthDate, birth_text: birthRaw && !birthDate ? birthRaw : "",
      gender, area: clean(cell(cols.area)), class_name: clean(cell(cols.className)) || info.fileClass,
    });
  });
  return info;
}

// Gộp các em vừa đọc vào danh sách: em mới → thêm; em đã có → chỉ điền chỗ còn trống
function mergeRows(parsed, existing) {
  const pool = existing.map((s) => ({ ref: s, db: true, patch: {} }));
  const toInsert = [], stats = { added: 0, filled: 0, complete: 0, ambiguous: [], conflicts: [] };
  const emptyClass = (c) => !c || c === NO_CLASS;
  for (const row of parsed) {
    const hits = pool.filter((p) => {
      const s = { ...p.ref, ...p.patch };
      return plain(s.full_name) === plain(row.full_name)
        && (emptyClass(s.class_name) || emptyClass(row.class_name) || same(s.class_name) === same(row.class_name))
        && (!s.birth_date || !row.birth_date || s.birth_date === row.birth_date);
    });
    if (!hits.length) {
      const entry = { ref: { ...row }, db: false, patch: {} };
      pool.push(entry); toInsert.push(entry); stats.added++;
      continue;
    }
    if (hits.length > 1) { stats.ambiguous.push(row.full_name); continue; }
    const target = hits[0], now = { ...target.ref, ...target.patch }, fill = {};
    for (const f of ["saint_name", "area", "gender"]) {
      if (row[f] && !now[f]) fill[f] = row[f];
      else if (row[f] && now[f] && same(row[f]) !== same(now[f])) stats.conflicts.push(`${row.full_name} (${{ saint_name: "tên thánh", area: "khu", gender: "giới tính" }[f]})`);
    }
    if (emptyClass(now.class_name) && !emptyClass(row.class_name)) fill.class_name = row.class_name;
    if (row.birth_date && !now.birth_date) { fill.birth_date = row.birth_date; if (now.birth_text) fill.birth_text = ""; }
    else if (row.birth_text && !now.birth_date && !now.birth_text) fill.birth_text = row.birth_text;
    if (!Object.keys(fill).length) { stats.complete++; continue; }
    Object.assign(target.patch, fill);
    if (target.db) stats.filled++; else stats.complete++; // dòng trùng ngay trong đợt nhập: gộp, không đếm là em mới
  }
  return {
    inserts: toInsert.map((e) => ({ ...e.ref, ...e.patch })),
    updates: pool.filter((p) => p.db && Object.keys(p.patch).length).map((p) => ({ id: p.ref.id, patch: p.patch })),
    stats,
  };
}

$("template-btn").addEventListener("click", () => {
  const sheet = XLSX.utils.aoa_to_sheet([[...HEADERS, ...OPTIONAL_HEADERS], ["Giuse", "Học sinh mẫu (xóa dòng này)", "20/03/2015", "Nam", "Lớp mẫu", "2A"]]);
  sheet["!cols"] = [{ wch: 14 }, { wch: 32 }, { wch: 14 }, { wch: 10 }, { wch: 14 }];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Hoc sinh");
  XLSX.writeFile(book, "mau_hoc_sinh.xlsx");
});

$("excel-file").addEventListener("change", async (e) => {
  const input = e.target;
  const files = [...input.files];
  if (!files.length) return;
  const list = $("import-errors");
  list.replaceChildren();
  input.disabled = true;
  try {
    await loadStudents(); // lấy danh sách mới nhất để so trùng
    const defaultClass = clean($("import-default-class")?.value);
    const lines = [], parsed = [];
    for (const file of files) {
      try {
        // raw: true giữ nguyên chữ trong file CSV, không tự đoán ngày theo kiểu Mỹ
        const info = readWorkbook(XLSX.read(await file.arrayBuffer(), { raw: true }), file.name, defaultClass);
        parsed.push(...info.rows);
        lines.push(`${file.name}: đọc ${info.rows.length} em (sheet "${info.sheet}", lớp ${info.hasClassCol ? "theo cột Lớp trong file, thiếu thì " : ""}"${info.fileClass}" lấy từ ${info.classFrom})` +
          (info.note ? ` — ${info.note}` : "") + (info.noName ? ` — bỏ ${info.noName} dòng có số thứ tự nhưng chưa có tên` : ""));
        if (info.classFrom === "chưa biết") lines.push(`  ⚠ ${file.name}: không biết lớp nào, tạm xếp "${NO_CLASS}". Gõ lớp vào ô "Lớp mặc định" rồi chọn lại file nếu muốn.`);
        info.warnings.slice(0, 20).forEach((w) => lines.push("  • " + w));
        if (info.warnings.length > 20) lines.push(`  • … và ${info.warnings.length - 20} cảnh báo nữa`);
      } catch (error) {
        lines.push(`${file.name}: KHÔNG đọc được (${error.message})`);
      }
    }
    const { inserts, updates, stats } = mergeRows(parsed, students);
    lines.push(`Tổng: ${parsed.length} dòng có tên → thêm mới ${stats.added}, bổ sung thông tin cho em đã có ${updates.length}, đã đủ/trùng ${stats.complete}.`);
    if (stats.ambiguous.length) lines.push(`⚠ Bỏ qua ${stats.ambiguous.length} em vì có nhiều em trùng tên, không biết là em nào: ${stats.ambiguous.slice(0, 10).join(", ")}`);
    if (stats.conflicts.length) lines.push(`⚠ ${stats.conflicts.length} chỗ khác với dữ liệu đang có (giữ nguyên, không ghi đè): ${stats.conflicts.slice(0, 10).join("; ")}`);
    list.replaceChildren(...lines.map((text) => el("li", text)));
    if (!inserts.length && !updates.length) return popup("Không có gì mới để thêm hoặc bổ sung", "orange");
    if (!confirm(`Từ ${files.length} file:\n• Thêm ${inserts.length} em mới\n• Bổ sung chỗ trống cho ${updates.length} em đã có (không ghi đè dữ liệu cũ)\n` +
      `• ${stats.complete} em đã đủ/trùng, bỏ qua\nChi tiết xem danh sách ngay dưới nút chọn file. Tiếp tục?`)) return;

    // Thêm theo từng nhóm 500 em, đúng thứ tự trong file để mã HS tăng theo thứ tự
    for (let i = 0; i < inserts.length; i += 500) await run(db.from("students").insert(inserts.slice(i, i + 500)));
    for (const { id, patch } of updates) await run(db.from("students").update(patch).eq("id", id));
    await loadStudents();
    renderAttendance();
    popup(`Đã thêm ${inserts.length} em, bổ sung ${updates.length} em`, "green");
  } catch (error) {
    popup("Không nhập được file: " + error.message, "red");
  } finally {
    input.value = ""; // để chọn lại cùng file được
    input.disabled = false;
  }
});

// ===== Nhập ĐIỂM DANH từ file Excel (theo tên học sinh) =====
// Mẫu: dòng tiêu đề có cột "Họ và tên" (cột "Lớp" nếu có) và các cột ngày dạng "06/12 TL", "06/12 GL" (TL = Thánh lễ, GL = Giáo lý).
// Ô có mặt ghi C (hoặc Có, ✓, 1). Ô khác (trống, P, KP...) = KHÔNG tạo điểm danh. Web chỉ THÊM, không xóa, không ghi đè.
const PRESENT_MARKS = new Set(["c", "co", "1", "✓", "✔", "v"]);

function readAttendanceSheet(rows, fileName, sheetName, year) {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const cells = (rows[r] || []).map((c) => plain(clean(c)).replace(/\s+/g, " "));
    const nameCol = cells.findIndex((c) => c === "ho va ten" || c === "ho ten");
    if (nameCol < 0) continue;
    const classCol = cells.findIndex((c) => c === "lop");
    const dateCols = [];
    cells.forEach((c, i) => {
      const m = /^(\d{1,2})[/.-](\d{1,2})\s*(tl|gl)$/.exec(c) || /^(tl|gl)\s*(\d{1,2})[/.-](\d{1,2})$/.exec(c);
      if (!m) return;
      const parts = /^(tl|gl)/.test(c) ? [m[2], m[3], m[1]] : [m[1], m[2], m[3]];
      const iso = toDate(`${parts[0]}/${parts[1]}/${year}`, true);
      if (iso) dateCols.push({ col: i, date: iso, kind: parts[2] === "tl" ? "Lễ" : "Học" });
    });
    if (!dateCols.length) continue;
    const fallbackClass = guessClass([sheetName, fileName.replace(/\.[^.]+$/, "")]);
    const out = [];
    let notRecorded = 0;
    rows.slice(r + 1).forEach((row) => {
      const name = clean(row[nameCol]);
      if (!name || /^\d+$/.test(name)) return;
      const cls = classCol >= 0 ? clean(row[classCol]) : "";
      dateCols.forEach(({ col, date, kind }) => {
        const v = plain(clean(row[col]));
        if (!v) return;
        if (PRESENT_MARKS.has(v)) out.push({ name, className: cls || fallbackClass, date, kind });
        else notRecorded++; // P, KP...: không có chỗ lưu "vắng có phép", chỉ không tạo điểm danh
      });
    });
    return { rows: out, notRecorded, dateCols };
  }
  return null;
}

$("att-excel-file").addEventListener("change", async (e) => {
  const input = e.target;
  const files = [...input.files];
  if (!files.length) return;
  const list = $("att-import-report");
  list.replaceChildren();
  input.disabled = true;
  try {
    const year = Number($("att-year").value) || new Date().getFullYear();
    await loadStudents(); await loadMasses(massId());
    if (!(await ensureHolidays())) throw new Error("Chưa tải được danh sách ngày nghỉ");
    const lines = [], items = [];
    let notRecorded = 0;
    for (const file of files) {
      try {
        const book = XLSX.read(await file.arrayBuffer(), { raw: true });
        let found = 0;
        for (const sheetName of book.SheetNames) {
          const rows = XLSX.utils.sheet_to_json(book.Sheets[sheetName], { header: 1, blankrows: true, raw: true });
          const result = readAttendanceSheet(rows, file.name, sheetName, year);
          if (!result) continue;
          found++; items.push(...result.rows); notRecorded += result.notRecorded;
          lines.push(`${file.name} / ${sheetName}: ${result.rows.length} lượt có mặt, ${result.dateCols.length} cột ngày`);
        }
        if (!found) lines.push(`${file.name}: KHÔNG thấy cột "Họ và tên" cùng các cột ngày dạng "06/12 TL"`);
      } catch (error) { lines.push(`${file.name}: KHÔNG đọc được (${error.message})`); }
    }
    // Khớp học sinh theo tên (và lớp nếu file có ghi)
    const warn = { none: new Set(), many: new Set(), ineligible: 0, otherClass: 0, holiday: new Set(), future: new Set() };
    const plan = new Map(); // "ngày|loại" -> Set studentId
    const moveStart = new Map(); // studentId -> ngày sớm nhất có điểm danh trong file (em có ngày vào muộn hơn)
    for (const it of items) {
      if (it.date > today()) { warn.future.add(showDate(it.date)); continue; }
      if (holidayOn(it.date)) { warn.holiday.add(showDate(it.date)); continue; }
      const byName = students.filter((s) => plain(s.full_name) === plain(it.name));
      let hits = byName.filter((s) => !it.className || same(s.class_name) === same(it.className) || s.class_name === NO_CLASS);
      if (!hits.length && byName.length === 1) { hits = byName; warn.otherClass++; } // tên duy nhất trên hệ thống nhưng lớp khác tên file: vẫn nhận
      if (!hits.length) { warn.none.add(`${it.name}${it.className ? " (" + it.className + ")" : ""}`); continue; }
      if (hits.length > 1) { warn.many.add(it.name); continue; }
      if (!isEligible(hits[0], { mass_date: it.date })) {
        // Chỉ vướng "ngày vào sinh hoạt" (hay gặp với em mới nhập, ngày vào = ngày nhập): đề xuất lùi ngày vào; ngưng/nghỉ thì bỏ qua
        if (isEligible({ ...hits[0], start_date: null }, { mass_date: it.date })) {
          const old = moveStart.get(hits[0].id);
          if (!old || it.date < old) moveStart.set(hits[0].id, it.date);
        } else { warn.ineligible++; continue; }
      }
      const key = it.date + "|" + it.kind;
      if (!plan.has(key)) plan.set(key, new Set());
      plan.get(key).add(hits[0].id);
    }
    // Buổi có sẵn thì dùng, chưa có thì sẽ tạo
    const newMasses = [], target = new Map();
    for (const key of plan.keys()) {
      const [date, kind] = key.split("|");
      const have = masses.filter((m) => m.mass_date === date && kindOf(m) === kind).sort((a, b) => a.id - b.id)[0];
      if (have) target.set(key, have.id); else newMasses.push({ mass_date: date, title: kind === "Lễ" ? "Thánh lễ" : "Giáo lý", kind });
    }
    const existing = new Set();
    const ids = [...target.values()];
    if (ids.length) (await fetchAll(() => db.from("attendance").select("mass_id, student_id").in("mass_id", ids))).forEach((r) => existing.add(r.mass_id + ":" + r.student_id));
    let toAdd = 0, already = 0;
    for (const [key, set] of plan) set.forEach((sid) => { if (target.has(key) && existing.has(target.get(key) + ":" + sid)) already++; else toAdd++; });
    lines.push(`Tổng: ${items.length} lượt có mặt trong file → ghi mới ${toAdd}, đã có sẵn ${already}, tạo thêm ${newMasses.length} buổi.`);
    if (notRecorded) lines.push(`ℹ ${notRecorded} ô vắng/có phép (P, KP...) không tạo điểm danh (hệ thống chỉ lưu em có mặt).`);
    if (warn.none.size) lines.push(`⚠ ${warn.none.size} tên KHÔNG thấy trên hệ thống (nhập học sinh trước): ${[...warn.none].slice(0, 12).join("; ")}`);
    if (warn.many.size) lines.push(`⚠ ${warn.many.size} tên trùng nhiều em, bỏ qua: ${[...warn.many].slice(0, 12).join("; ")}`);
    if (warn.otherClass) lines.push(`ℹ ${warn.otherClass} lượt khớp theo tên duy nhất dù tên lớp trong file khác lớp trên hệ thống`);
    if (moveStart.size) lines.push(`ℹ ${moveStart.size} em có "ngày vào sinh hoạt" muộn hơn ngày điểm danh trong file. Nếu đồng ý, web sẽ lùi ngày vào của các em này về ngày điểm danh sớm nhất.`);
    if (warn.ineligible) lines.push(`⚠ ${warn.ineligible} lượt bỏ qua vì em đã nghỉ/ngưng sinh hoạt ở ngày đó`);
    if (warn.holiday.size) lines.push(`⚠ Ngày nghỉ toàn bộ, bỏ qua: ${[...warn.holiday].join(", ")}`);
    if (warn.future.size) lines.push(`⚠ Ngày chưa diễn ra, bỏ qua: ${[...warn.future].join(", ")}`);
    list.replaceChildren(...lines.map((text) => el("li", text)));
    if (!toAdd) return popup("Không có điểm danh mới để ghi", "orange");
    if (!confirm(`Ghi ${toAdd} lượt điểm danh (${already} lượt đã có, bỏ qua)?\nTạo thêm ${newMasses.length} buổi: ${newMasses.map((m) => showDate(m.mass_date) + " " + m.title).join(", ") || "không"}.\n${moveStart.size ? `\nLùi ngày vào sinh hoạt của ${moveStart.size} em về ngày điểm danh sớm nhất trong file.` : ""}\nChỉ THÊM điểm danh, không xóa hay ghi đè. Xem chi tiết ngay dưới nút chọn file. Tiếp tục?`)) return;

    for (const [sid, date] of moveStart) await run(db.from("students").update({ start_date: date }).eq("id", sid));
    if (newMasses.length) {
      const made = await run(db.from("masses").insert(newMasses).select());
      made.forEach((m) => target.set(m.mass_date + "|" + kindOf(m), m.id));
    }
    const by = scannerName() || "Nhập từ Excel";
    const rows = [];
    for (const [key, set] of plan) set.forEach((sid) => { const mid = target.get(key); if (!existing.has(mid + ":" + sid)) rows.push({ mass_id: mid, student_id: sid, scanned_by: by, note: "Nhập từ file Excel" }); });
    for (let i = 0; i < rows.length; i += 200) await run(db.from("attendance").insert(rows.slice(i, i + 200)));
    await loadMasses(massId());
    renderAttendance();
    popup(`Đã ghi ${rows.length} lượt điểm danh`, "green");
  } catch (error) {
    popup("Không nhập được điểm danh: " + error.message, "red");
  } finally {
    input.value = "";
    input.disabled = false;
  }
});

// ===== Nhập lịch cả năm từ Excel: Ngày | Tên buổi | Loại =====
const SCHEDULE_HEADERS = ["Ngày", "Tên buổi", "Loại"];
const KIND_WORDS = { le: "Lễ", tl: "Lễ", "thanh le": "Lễ", hoc: "Học", gl: "Học", "giao ly": "Học" };

function checkSchedule(rows) {
  const header = (rows[0] || []).map(same);
  const [dateCol, titleCol, kindCol] = SCHEDULE_HEADERS.map((name) => header.indexOf(same(name)));
  if (dateCol === -1 || titleCol === -1) return { fatal: "File thiếu cột: Ngày, Tên buổi (cột Loại có hay không đều được)" };

  const key = (date, title) => date + "|" + same(title);
  const seen = new Set(masses.map((m) => key(m.mass_date, m.title)));
  const valid = [], errors = [];
  let duplicates = 0;
  rows.slice(1).forEach((row, index) => {
    const [rawDate, rawTitle, rawKind] = [row[dateCol], row[titleCol], kindCol === -1 ? "" : row[kindCol]];
    if (![rawDate, rawTitle, rawKind].some((v) => clean(v))) return; // dòng trống
    const mass = { mass_date: toDate(rawDate, true), title: clean(rawTitle) };
    const wrong = [];
    if (!mass.mass_date) wrong.push("ngày sai (cần ngày/tháng/năm)");
    if (!mass.title) wrong.push("thiếu tên buổi");
    if (clean(rawKind)) {
      mass.kind = KIND_WORDS[plain(clean(rawKind))];
      if (!mass.kind) wrong.push("loại phải là Lễ hoặc Học");
    } else mass.kind = guessKind(mass.title);

    const hol = mass.mass_date ? holidayOn(mass.mass_date) : null;
    if (hol && !wrong.length) wrong.push(`ngày nghỉ toàn bộ "${hol.title}", không tạo buổi`);
    if (wrong.length) errors.push(`Dòng ${index + 2}: ${wrong.join(", ")}`);
    else if (seen.has(key(mass.mass_date, mass.title))) duplicates++;
    else {
      seen.add(key(mass.mass_date, mass.title));
      valid.push(mass);
    }
  });
  return { valid, errors, duplicates };
}

$("schedule-template").addEventListener("click", () => {
  const sheet = XLSX.utils.aoa_to_sheet([
    SCHEDULE_HEADERS,
    ["13/12/2026", "CN III Mùa Vọng (dòng mẫu, hãy xóa)", "Lễ"],
    ["13/12/2026", "Giáo lý sau CN III Mùa Vọng (dòng mẫu, hãy xóa)", "Học"],
  ]);
  sheet["!cols"] = [{ wch: 14 }, { wch: 48 }, { wch: 10 }];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Lich");
  XLSX.writeFile(book, "mau_lich_nam.xlsx");
});

$("schedule-file").addEventListener("change", async (e) => {
  const input = e.target;
  const file = input.files[0];
  if (!file) return;
  $("schedule-errors").replaceChildren();
  input.disabled = true;
  try {
    const book = XLSX.read(await file.arrayBuffer(), { raw: true });
    await loadMasses(massId()); // lấy lịch mới nhất để so trùng
    const result = checkSchedule(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, blankrows: true, raw: true }));
    if (result.fatal) return popup(result.fatal, "red");

    const { valid, errors, duplicates } = result;
    $("schedule-errors").replaceChildren(...errors.map((text) => el("li", text)));
    if (!valid.length) return popup(`Không có buổi nào để thêm (lỗi ${errors.length}, trùng ${duplicates})`, "orange");
    const tl = valid.filter((m) => m.kind === "Lễ").length;
    if (!confirm(`Thêm ${valid.length} buổi (${tl} Thánh lễ, ${valid.length - tl} Giáo lý)?\nBỏ qua: ${errors.length} dòng lỗi, ${duplicates} buổi đã có.`)) return;

    for (let i = 0; i < valid.length; i += 100) await run(db.from("masses").insert(valid.slice(i, i + 100)));
    await loadMasses(massId());
    popup(`Đã thêm ${valid.length} buổi`, "green");
  } catch (error) {
    popup("Không nhập được file: " + error.message, "red");
  } finally {
    input.value = "";
    input.disabled = false;
  }
});

// ===== Chuyển lớp cuối năm =====
let promoteTargets = new Map(); // lớp hiện tại -> lớp mới (đang gõ dở, giữ lại khi vẽ lại)
let lastMove = null;            // trạng thái cũ của lần chuyển gần nhất, để hoàn tác

try { lastMove = JSON.parse(sessionStorage.getItem("lastMove")); } catch { lastMove = null; }
function keepLastMove() {
  try { sessionStorage.setItem("lastMove", JSON.stringify(lastMove)); } catch {}
}

const cleanClass = (text) => text.trim().replace(/\s+/g, " ");

// Các lớp đang có em sinh hoạt, kèm số em
function classCounts() {
  const counts = new Map();
  students.filter((s) => s.active && s.class_name)
    .forEach((s) => counts.set(s.class_name, (counts.get(s.class_name) || 0) + 1));
  return [...counts].sort((a, b) => a[0].localeCompare(b[0], "vi"));
}

function renderPromote() {
  const counts = classCounts();
  const old = $("move-from").value;
  $("move-from").replaceChildren(new Option("-- Chọn lớp cũ --", ""),
    ...counts.map(([name, n]) => new Option(`${name} (${n} em)`, name)));
  if (counts.some(([name]) => name === old)) $("move-from").value = old;
  $("class-options").replaceChildren(...counts.map(([name]) => new Option(name)));

  $("promote-list").replaceChildren(...counts.map(([name, n]) => {
    const li = el("li", "", "promote-row");
    const info = el("span", name);
    info.append(el("small", n + " em"));
    const input = el("input");
    input.type = "text";
    input.setAttribute("list", "class-options");
    input.placeholder = "Sang lớp... (trống = giữ nguyên)";
    input.value = promoteTargets.get(name)?.to || "";
    const stop = el("input");
    stop.type = "checkbox";
    stop.checked = promoteTargets.get(name)?.stop || false;
    const label = el("label");
    label.append(stop, "Nghỉ");
    const save = () => promoteTargets.set(name, { to: input.value, stop: stop.checked });
    input.addEventListener("input", save);
    stop.addEventListener("change", () => { save(); input.disabled = stop.checked; });
    input.disabled = stop.checked;
    li.append(info, input, label);
    return li;
  }));
  $("undo-move").hidden = !lastMove;
  if (lastMove) $("undo-move").textContent = `Hoàn tác lần chuyển vừa rồi (${lastMove.length} em)`;
}

// moves = [{ from, to, stop }]. Lấy danh sách em NGAY LÚC NÀY rồi mới đổi,
// nên chuyển "lớp 2 lên 3" và "lớp 1 lên 2" cùng lúc không bị trộn.
function planMoves(moves) {
  return moves.map((m) => ({
    ...m,
    ids: students.filter((s) => s.active && s.class_name === m.from).map((s) => s.id),
  })).filter((m) => m.ids.length);
}

function describeMoves(plan) {
  const lines = plan.map((m) => m.stop
    ? `• ${m.from}: ${m.ids.length} em NGHỈ (ngưng sinh hoạt)`
    : `• ${m.from} → ${m.to} (${m.ids.length} em)`);
  // cảnh báo nếu chuyển vào lớp đang có em mà lớp đó không chuyển đi
  const leaving = new Set(plan.map((m) => m.from));
  const merging = [...new Set(plan.filter((m) => !m.stop && !leaving.has(m.to)
    && classCounts().some(([name]) => name === m.to)).map((m) => m.to))];
  if (merging.length) lines.push("", `Lưu ý: lớp ${merging.join(", ")} đang có em, các em mới sẽ nhập chung vào.`);
  return lines.join("\n");
}

async function applyMoves(plan) {
  const byId = new Map(students.map((s) => [s.id, s]));
  // ghi lại trạng thái cũ TRƯỚC khi đổi, để hoàn tác được kể cả khi đổi dở chừng
  lastMove = plan.flatMap((m) => m.ids).map((id) => ({ id, class_name: byId.get(id).class_name, active: byId.get(id).active, end_date: byId.get(id).end_date ?? null }));
  keepLastMove();
  // Một giao dịch trong database: đổi hết hoặc không đổi gì (lỗi giữa chừng thì tự hoàn tác). Mã QR và lịch sử điểm danh không bị đụng tới.
  await run(db.rpc("apply_class_moves", { p_moves: plan.map((m) => ({ ids: m.ids, ...(m.stop ? { active: false, end_date: today() } : { class_name: m.to }) })) }));
  await loadStudents();
  renderAttendance();
  popup(`Đã chuyển ${lastMove.length} em. Có nút Hoàn tác nếu cần.`, "green");
}

$("move-one").addEventListener("click", async () => {
  const from = $("move-from").value;
  const to = cleanClass($("move-to").value);
  if (!from) return popup("Hãy chọn lớp cũ", "orange");
  if (!to) return popup("Hãy nhập lớp mới", "orange");
  if (to === from) return popup("Lớp mới trùng lớp cũ", "orange");
  const plan = planMoves([{ from, to, stop: false }]);
  if (!plan.length) return popup("Lớp này không có em nào", "orange");
  if (!confirm(describeMoves(plan) + "\n\nĐồng ý chuyển?")) return;
  await applyMoves(plan);
  $("move-to").value = "";
});

$("move-all").addEventListener("click", async () => {
  const moves = [];
  for (const [from, target] of promoteTargets) {
    const to = cleanClass(target.to || "");
    if (target.stop) moves.push({ from, to: "", stop: true });
    else if (to && to !== from) moves.push({ from, to, stop: false });
  }
  const plan = planMoves(moves);
  if (!plan.length) return popup("Chưa có lớp nào cần chuyển", "orange");
  if (!confirm(describeMoves(plan) + "\n\nĐồng ý chuyển?")) return;
  await applyMoves(plan);
  promoteTargets = new Map();
  renderPromote();
});

$("undo-move").addEventListener("click", async () => {
  if (!lastMove || !confirm(`Trả ${lastMove.length} em về lớp cũ?`)) return;
  // gom các em có cùng (lớp, trạng thái) để đổi một lượt
  const groups = new Map();
  lastMove.forEach((r) => {
    const key = JSON.stringify([r.class_name, r.active, r.end_date ?? null]);
    groups.set(key, [...(groups.get(key) || []), r.id]);
  });
  const undo = [...groups].map(([key, ids]) => {
    const [class_name, active, end_date] = JSON.parse(key);
    return { ids, class_name, active, end_date: end_date ?? "" };
  });
  await run(db.rpc("apply_class_moves", { p_moves: undo })); // một giao dịch
  lastMove = null;
  keepLastMove();
  await loadStudents();
  renderAttendance();
  popup("Đã hoàn tác", "green");
});

// ===== Thống kê theo tháng =====
// Buổi "đã khép lại" = đã bấm Kết thúc buổi, hoặc ngày đã qua. Buổi chưa kết thúc thì chưa ai bị tính vắng.
let statsRun = 0; // đánh số mỗi lần tải để bỏ kết quả cũ khi người dùng đổi lựa chọn

async function loadStats() {
  const run_ = ++statsRun;
  if (!(await ensureHolidays())) {
    $("stats-summary").textContent = "Chưa tải được ngày nghỉ nên chưa tính thống kê (tránh tính sai). Bấm Thử lại ở thanh cảnh báo.";
    $("stats-list").replaceChildren();
    $("streak-box").hidden = true;
    return;
  }
  await loadStudents();
  fillClasses($("stats-class"));
  const month = $("month").value;
  const kind = $("stats-kind").value;
  const allInMonth = masses.filter((m) => m.mass_date.startsWith(month));
  const inMonthAll = allInMonth.filter(countable); // ngày nghỉ toàn bộ không phải buổi sinh hoạt; đủ mọi lượt để xét ngày hoàn tất
  const inMonth = inMonthAll.filter((m) => !kind || kindOf(m) === kind);
  const holidayDays = new Set(allInMonth.filter((m) => !countable(m)).map((m) => m.mass_date)).size;
  const startedAll = inMonthAll.filter((m) => m.mass_date <= today()); // buổi sắp tới không tính
  const started = startedAll.filter((m) => !kind || kindOf(m) === kind);
  const rows = started.length
    ? await fetchAll(() => db.from("attendance").select("student_id, mass_id").in("mass_id", started.map((m) => m.id)))
    : [];
  if (run_ !== statsRun) return; // đã đổi lựa chọn trong lúc chờ

  // Một ngày = một buổi: gom các lượt điểm danh cùng ngày (xem groupDays)
  const days = groupDays(startedAll, kind || null); // ngày hoàn tất xét trên mọi lượt, rồi mới lọc loại buổi
  const went = new Set(rows.map((r) => r.mass_id + ":" + r.student_id));
  const name = $("stats-class").value;
  stats = students
    .filter((s) => s.active && (!name || s.class_name === name))
    .map((s) => {
      const t = summarizeDays(s, days, went);
      // Chuyên cần = số buổi có mặt / số buổi phải dự (buổi đã hoàn tất, em đã vào sinh hoạt, không tính ngày nghỉ)
      return { s, went: t.daysWent, absent: t.absent, required: t.required, attended: t.attended, partial: t.partial, activities: t.activities, rate: t.rate };
    })
    .sort((a, b) => b.absent - a.absent); // vắng nhiều xếp trên

  const upcoming = new Set(inMonth.filter((m) => m.mass_date > today()).map((m) => m.mass_date)).size;
  const sessionText = `${days.length} buổi sinh hoạt đã diễn ra trong tháng` + (started.length > days.length ? ` (${started.length} lượt điểm danh)` : "");
  $("stats-summary").textContent = (days.length || upcoming ? `${sessionText}${upcoming ? ` (${upcoming} buổi sắp tới chưa tính)` : ""}, ${stats.length} em. Vắng nhiều xếp trên.` : "Không có buổi sinh hoạt trong tháng này.") +
    (holidayDays ? ` ${holidayDays} ngày rơi vào ngày nghỉ toàn bộ, không tính.` : "");
  // Xu hướng theo ngày (dùng đúng dayResult của lõi tính chuyên cần, không tự tính lại quy tắc)
  const trend = days.filter((d) => d.closed).slice().reverse().map((d) => {
    let value = 0, total = 0;
    stats.forEach(({ s }) => {
      const r = dayResult(s, d, went);
      if (r.state && r.state !== "open") { total++; if (r.state === "full" || (AttendanceCore.PARTIAL_COUNTS_AS_ATTENDED && r.state === "partial")) value++; }
    });
    return { label: shortDay(d.date), value, total };
  });
  $("stats-trend-box").hidden = trend.length < 2;
  if (trend.length >= 2) drawBars($("stats-trend"), trend);
  statsPage = 0; // đổi tháng/lớp/loại buổi thì về trang đầu
  renderStatsPage();
  await loadStreak(run_);
}

// Danh sách thống kê: 25 em/trang cho gọn (tính toán vẫn trên toàn bộ danh sách `stats`)
const STATS_PAGE = 25;
let statsPage = 0;
function statsView() {
  const key = plain($("stats-search").value.trim());
  const list = stats.filter(({ s }) => plain(`${s.code} ${fullName(s)} ${s.class_name}`).includes(key));
  const mode = $("stats-sort").value;
  if (mode === "rate") list.sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || b.absent - a.absent);
  else if (mode === "name") list.sort((a, b) => byName(a.s, b.s));
  return list; // "absent": giữ thứ tự gốc (vắng nhiều trước)
}
function renderStatsPage() {
  const view = statsView();
  const pages = Math.max(1, Math.ceil(view.length / STATS_PAGE));
  statsPage = Math.min(Math.max(0, statsPage), pages - 1);
  const slice = view.slice(statsPage * STATS_PAGE, (statsPage + 1) * STATS_PAGE);
  if (!slice.length) { const li = el("li", stats.length ? "Không có em nào khớp từ khóa." : "", "empty"); $("stats-list").replaceChildren(li); }
  else $("stats-list").replaceChildren(...slice.map(({ s, went, absent, required, attended, partial, rate }) => {
    const li = el("li");
    const info = el("span", fullName(s));
    info.append(el("small", `${s.code} · ${s.class_name} · ` + (rate === null ? "Không có buổi sinh hoạt" : `Chuyên cần ${rate}% (${attended}/${required})`)));
    li.append(info, el("b", `Đi ${went}`, "tag present"));
    if (partial) li.append(el("b", `Một phần ${partial}`, "tag partial"));
    li.append(el("b", `Vắng ${absent}`, "tag absent"));
    return li;
  }));
  $("stats-pager").hidden = view.length <= STATS_PAGE;
  $("stats-page").textContent = `Trang ${statsPage + 1} / ${pages}`;
  $("stats-prev").disabled = statsPage === 0;
  $("stats-next").disabled = statsPage >= pages - 1;
}
$("stats-search").addEventListener("input", () => { statsPage = 0; renderStatsPage(); });
$("stats-sort").addEventListener("change", () => { statsPage = 0; renderStatsPage(); });
$("stats-prev").addEventListener("click", () => { statsPage--; renderStatsPage(); $("stats-list").scrollIntoView({ block: "start" }); });
$("stats-next").addEventListener("click", () => { statsPage++; renderStatsPage(); $("stats-list").scrollIntoView({ block: "start" }); });

// Em vắng liên tiếp N buổi gần nhất (theo lớp và loại buổi đang chọn)
async function loadStreak(run_ = statsRun) {
  const limit = 12; // chỉ xét 12 buổi (ngày) gần nhất
  const n = Math.min(10, Math.max(2, Math.round(Number($("streak-n").value)) || 3));
  const kind = $("stats-kind").value;
  const name = $("stats-class").value;
  // Một ngày = một buổi; chỉ xét ngày đã hoàn tất (mọi lượt trong ngày đã kết thúc)
  const recent = groupDays(masses.filter((m) => m.mass_date <= today() && countable(m)), kind || null).filter((d) => d.closed).slice(0, limit);
  const box = $("streak-box");
  if (recent.length < n) { box.hidden = true; return; }
  const rows = await fetchAll(() => db.from("attendance").select("student_id, mass_id").in("mass_id", recent.flatMap((d) => d.masses.map((m) => m.id))));
  if (run_ !== statsRun) return;

  const went = new Set(rows.map((r) => r.mass_id + ":" + r.student_id));
  const list = students
    .filter((s) => s.active && (!name || s.class_name === name))
    .map((s) => {
      const streak = CORE.absentStreak(s, recent, went); // cùng hàm với Hòa Giang AI
      return { s, streak };
    })
    .filter((x) => x.streak >= n)
    .sort((a, b) => b.streak - a.streak || byName(a.s, b.s));

  box.hidden = false;
  $("streak-text").textContent = list.length
    ? `${list.length} em vắng cả buổi từ ${n} buổi liên tiếp trở lên (tính ${recent.length} buổi gần nhất đã diễn ra). Em mới thêm vào danh sách có thể bị tính vắng cả những buổi trước khi có tên.`
    : `Không có em nào vắng ${n} buổi liên tiếp. 🎉`;
  $("streak-list").replaceChildren(...list.map(({ s, streak }) => {
    const li = el("li");
    const info = el("span", fullName(s));
    info.append(el("small", `${s.code} · ${s.class_name}`));
    li.append(info, el("b", `Vắng ${streak >= recent.length ? streak + "+" : streak} buổi liền`, "tag absent"));
    return li;
  }));
}

$("month").addEventListener("change", loadStats);
$("stats-class").addEventListener("change", loadStats);
$("stats-kind").addEventListener("change", loadStats);
$("streak-n").addEventListener("change", () => {
  try { localStorage.setItem("streakN", $("streak-n").value); } catch { /* bỏ qua */ }
  loadStreak();
});

// ===== Báo cáo tháng theo mẫu bản thông báo: mỗi tuần 2 cột TL (Thánh lễ) và GL (Giáo lý) =====
// Tuần = từ thứ Hai đến Chủ nhật, nên buổi lễ ngày thường nằm chung cột với Chủ nhật của tuần đó.
function weekKey(iso) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

async function buildReport() {
  const month = $("month").value;
  if (!month) { popup("Hãy chọn tháng", "orange"); return null; }
  if (!(await ensureHolidays())) { popup("Chưa tải được ngày nghỉ nên chưa xuất báo cáo (tránh sai số). Bấm Thử lại.", "red"); return null; }
  await loadStudents();
  const monthMasses = masses.filter((m) => m.mass_date.startsWith(month));
  const inMonth = monthMasses.filter(countable); // ngày nghỉ toàn bộ không vào báo cáo
  if (!inMonth.length) { popup(monthMasses.length ? "Tháng này chỉ có ngày nghỉ toàn bộ, không có buổi sinh hoạt" : "Tháng này chưa có buổi nào", "orange"); return null; }

  const started = inMonth.filter((m) => m.mass_date <= today());
  const rows = started.length
    ? await fetchAll(() => db.from("attendance").select("student_id, mass_id").in("mass_id", started.map((m) => m.id)))
    : [];
  const went = new Set(rows.map((r) => r.mass_id + ":" + r.student_id));
  const everWent = new Set(rows.map((r) => r.student_id));

  const weeks = [...new Set(inMonth.map((m) => weekKey(m.mass_date)))].sort();
  // Mỗi cột = (tuần, loại) → các buổi thuộc cột đó
  const columns = weeks.flatMap((w) => ["Lễ", "Học"].map((kind) => ({
    week: w, kind, list: inMonth.filter((m) => weekKey(m.mass_date) === w && kindOf(m) === kind),
  })));

  // Ô trống = tuần đó không có buổi loại này, hoặc buổi chưa diễn ra/chưa kết thúc mà em chưa có mặt
  const mark = (s, col) => {
    if (!col.list.length) return "";
    if (col.list.some((m) => went.has(m.id + ":" + s.id))) return "✓";
    // vắng chỉ khi buổi đã kết thúc và em đã vào sinh hoạt (trước đó để trống)
    return col.list.some((m) => isClosed(m) && isEligible(s, m)) ? "X" : "";
  };

  const only = $("stats-class").value;
  const classNames = only ? [only] : [...new Set(students.map((s) => s.class_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi"));
  const sheets = classNames.map((name) => {
    const people = students.filter((s) => s.class_name === name && (s.active || everWent.has(s.id))).sort(byName);
    return { name, people, grid: people.map((s) => columns.map((col) => mark(s, col))) };
  }).filter((sheet) => sheet.people.length);
  if (!sheets.length) { popup("Không có em nào trong lớp này", "orange"); return null; }
  return { month, weeks, sheets };
}

const monthLabel = (month) => month.split("-").reverse().join("/"); // 2026-12 → 12/2026

$("report-excel").addEventListener("click", async () => {
  if (typeof ExcelJS === "undefined") return popup("Chưa tải được thư viện Excel, hãy kiểm tra mạng rồi tải lại trang", "red");
  const report = await buildReport();
  if (!report) return;

  const book = new ExcelJS.Workbook();
  const line = { style: "thin", color: { argb: "FF000000" } };
  const border = { top: line, left: line, bottom: line, right: line };
  const middle = { horizontal: "center", vertical: "middle", wrapText: true };
  const font = (bold, size = 12) => ({ name: "Times New Roman", size, bold });
  const used = new Set();
  const lastCol = 2 + report.weeks.length * 2;

  report.sheets.forEach(({ name, people, grid }) => {
    // Tên sheet: tối đa 31 ký tự, không có \ / ? * [ ] :
    let sheetName = name.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "Lop";
    while (used.has(sheetName.toLowerCase())) sheetName = sheetName.slice(0, 28) + "_" + used.size;
    used.add(sheetName.toLowerCase());

    const sheet = book.addWorksheet(sheetName, { pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    sheet.getColumn(1).width = 11;
    sheet.getColumn(2).width = 36;
    for (let c = 3; c <= lastCol; c++) sheet.getColumn(c).width = 6;

    sheet.mergeCells(1, 1, 1, lastCol);
    const title = sheet.getCell(1, 1);
    title.value = `${cardOrg()} - ĐIỂM DANH THÁNG ${monthLabel(report.month)} - LỚP ${name.toUpperCase()}`;
    title.font = font(true, 13);
    title.alignment = middle;
    sheet.getRow(1).height = 26;

    sheet.mergeCells(2, 1, 3, 1);
    sheet.mergeCells(2, 2, 3, 2);
    sheet.getCell(2, 1).value = "Mã HS";
    sheet.getCell(2, 2).value = "Tên Thánh - Họ Và Tên";
    report.weeks.forEach((_, i) => {
      const c = 3 + i * 2;
      sheet.mergeCells(2, c, 2, c + 1);
      sheet.getCell(2, c).value = `TUẦN ${i + 1}`;
      sheet.getCell(3, c).value = "TL";
      sheet.getCell(3, c + 1).value = "GL";
    });
    for (let r = 2; r <= 3; r++) for (let c = 1; c <= lastCol; c++) {
      const cell = sheet.getCell(r, c);
      cell.font = font(true);
      cell.alignment = middle;
      cell.border = border;
    }

    people.forEach((s, i) => {
      const r = 4 + i;
      const row = sheet.getRow(r);
      row.values = [s.code, fullName(s), ...grid[i]];
      row.height = 22;
      for (let c = 1; c <= lastCol; c++) {
        const cell = row.getCell(c);
        cell.border = border;
        cell.font = font(c === 1 || grid[i][c - 3] === "✓" || grid[i][c - 3] === "X");
        cell.alignment = c === 2 ? { vertical: "middle", horizontal: "left", indent: 1 } : middle;
      }
    });
    sheet.views = [{ state: "frozen", ySplit: 3 }];
  });

  const buffer = await book.xlsx.writeBuffer();
  const slug = $("stats-class").value ? plain($("stats-class").value).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : "tat-ca-lop";
  const link = el("a");
  link.href = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  link.download = `diem-danh-${report.month}-${slug}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

// In báo cáo: mỗi lớp một trang A4, có ô ký tên
$("report-print").addEventListener("click", async () => {
  const report = await buildReport();
  if (!report) return;
  const pages = report.sheets.map(({ name, people, grid }) => {
    const page = el("section", "", "report-page");
    page.append(el("div", cardOrg(), "report-org"), el("h2", `ĐIỂM DANH THÁNG ${monthLabel(report.month)} - LỚP ${name.toUpperCase()}`));

    const table = el("table", "", "report-table");
    const head1 = el("tr"), head2 = el("tr");
    const top = (text, extra) => { const th = el("th", text); Object.assign(th, extra); return th; };
    head1.append(top("Mã HS", { rowSpan: 2 }), top("Tên Thánh - Họ Và Tên", { rowSpan: 2 }));
    report.weeks.forEach((_, i) => {
      head1.append(top(`TUẦN ${i + 1}`, { colSpan: 2 }));
      head2.append(el("th", "TL"), el("th", "GL"));
    });
    table.append(el("thead"));
    table.tHead.append(head1, head2);

    const body = el("tbody");
    people.forEach((s, i) => {
      const tr = el("tr");
      tr.append(el("td", s.code, "c"), el("td", fullName(s), "n"));
      grid[i].forEach((mark) => tr.append(el("td", mark, "c m" + mark)));
      body.append(tr);
    });
    // Dòng tổng: số em có mặt ở mỗi cột
    const total = el("tr", "", "total");
    total.append(top("Có mặt", { colSpan: 2 }));
    report.weeks.flatMap((_, i) => [2 * i, 2 * i + 1]).forEach((c) => {
      const cells = grid.map((row) => row[c]);
      total.append(el("td", cells.some((v) => v) ? String(cells.filter((v) => v === "✓").length) : "", "c"));
    });
    body.append(total);
    table.append(body);

    const sign = el("div", "", "report-sign");
    sign.append(el("span", "Giáo lý viên phụ trách\n(ký, ghi rõ họ tên)"), el("span", "Ban điều hành\n(ký, ghi rõ họ tên)"));
    page.append(table, el("p", "Ghi chú: ✓ có mặt · X vắng · ô trống: chưa diễn ra hoặc không có buổi.", "report-note"), sign);
    return page;
  });

  $("report-area").replaceChildren(...pages);
  document.body.classList.add("printing-report");
  const done = () => { document.body.classList.remove("printing-report"); $("report-area").replaceChildren(); };
  window.addEventListener("afterprint", done, { once: true });
  setTimeout(() => window.print(), 200);
});

$("export-stats").addEventListener("click", () => {
  downloadCsv(`thong-ke-${$("month").value}.csv`, [
    ["Mã", "Tên thánh", "Họ và tên", "Lớp", "Số buổi đi", "Số buổi vắng", "Số buổi có mặt một phần", "Số lượt điểm danh có mặt", "Chuyên cần (%)"],
    ...stats.map(({ s, went, absent, partial, activities, rate }) => [s.code, s.saint_name, s.full_name, s.class_name, went, absent, partial, activities, rate ?? ""]),
  ]);
});

$("backup").addEventListener("click", async () => {
  await loadStudents();
  const rows = await fetchAll(() => db.from("attendance").select("mass_id, student_id, scanned_at, scanned_by, note"));
  const byStudent = new Map(students.map((s) => [s.id, s]));
  const byMass = new Map(masses.map((m) => [m.id, m]));
  downloadCsv(`sao-luu-diem-danh-${today()}.csv`, [
    ["Ngày lễ", "Buổi", "Loại", "Mã", "Họ và tên", "Giờ quét", "Người quét", "Ghi chú"],
    ...rows.map((r) => {
      const s = byStudent.get(r.student_id), m = byMass.get(r.mass_id);
      return [m ? showDate(m.mass_date) : "", m?.title, m ? KIND_TAG[kindOf(m)] : "", s?.code, s ? fullName(s) : "",
        new Date(r.scanned_at).toLocaleString("vi-VN"), r.scanned_by, r.note];
    }),
  ]);
});

// ===== Tài khoản (chỉ Admin) =====
async function loadAccounts() {
  const accounts = await run(db.rpc("list_accounts"));
  const { data } = await db.auth.getUser();
  $("account-list").replaceChildren(...accounts.map((a) => {
    const li = el("li");
    const info = el("span", a.email);
    li.append(info);
    if (a.email === data.user.email) {
      info.append(el("small", "Bạn (Admin)"));
      return li;
    }
    const select = el("select");
    select.append(new Option("Chưa cấp quyền", "none"), ...Object.entries(ROLE_NAMES).map(([v, n]) => new Option(n, v)));
    select.value = a.role || "none";
    select.addEventListener("change", async () => {
      if (!confirm(`Đổi quyền của ${a.email}?`)) return loadAccounts();
      await run(db.rpc("set_role", { p_email: a.email, p_role: select.value }));
      popup("Đã đổi quyền", "green");
    });
    li.append(select);
    return li;
  }));
}

// ===== Nhật ký thao tác (chỉ Admin) =====
const ACTIONS = { INSERT: "Thêm", UPDATE: "Sửa", DELETE: "Xóa" };
const TABLES = { students: "học sinh", masses: "buổi", attendance: "điểm danh" };
let auditCount = 0;

async function loadAudit(more = false) {
  if (!more) { auditCount = 0; $("audit-list").replaceChildren(); }
  const rows = await run(db.from("audit_log").select("*").order("id", { ascending: false }).range(auditCount, auditCount + 49));
  auditCount += rows.length;
  $("audit-list").append(...rows.map((r) => {
    const li = el("li");
    const info = el("span", `${ACTIONS[r.action] || r.action} ${TABLES[r.table_name] || r.table_name} ${r.row_id}`);
    info.append(el("small", `${new Date(r.at).toLocaleString("vi-VN")} · ${r.email || "(không rõ)"}`));
    // Dữ liệu kỹ thuật (JSON) gập lại, mở ra khi cần kiểm tra; không cắt bớt nên vẫn truy xuất đủ
    let pretty = "";
    try { pretty = JSON.stringify(r.detail, null, 2); } catch { pretty = String(r.detail); }
    if (pretty && pretty !== "null") {
      const box = el("details", "");
      box.className = "tech";
      box.append(el("summary", "Chi tiết kỹ thuật"), el("pre", pretty));
      info.append(box);
    }
    li.append(info, el("span", new Date(r.at).toLocaleString("vi-VN"), "tcell"), el("span", r.email || "(không rõ)", "tcell"));
    return li;
  }));
  $("audit-more").hidden = rows.length < 50;
}
$("audit-more").addEventListener("click", () => loadAudit(true));

// ===== Sao lưu đầy đủ và phục hồi =====
const yes = (v) => (v ? "Có" : "Không");

const BACKUP_PARTS = {
  full: "sao-luu-day-du", students: "sao-luu-hoc-sinh", attendance: "sao-luu-diem-danh", grades: "sao-luu-diem-giao-ly",
};
const BACKUP_VERSION = "3";   // 3: thêm CauHinh, phiên bản schema, dấu HOAN_TAT, không cắt lịch sử (vẫn đọc được bản 2)
// SCHEMA_LEVEL = số thứ tự migration (nang_cap_N.sql) MỚI NHẤT mà mã nguồn này được viết cho. Đây là mức mã nguồn "kỳ vọng",
// KHÔNG chứng minh database đã chạy tới đó (muốn biết thật phải hỏi database, xem nang_cap_12.sql đề xuất). Khi thêm migration mới: tăng số này.
const SCHEMA_LEVEL = 11;
const SCHEMA_VERSION = "nang_cap_" + SCHEMA_LEVEL;
const schemaLevelOf = (text) => { const m = /^nang_cap_(\d+)$/.exec(clean(text)); return m ? Number(m[1]) : null; }; // "nang_cap" gốc không có số = 1

// Bảng có thể chưa tồn tại (chưa chạy migration): CHỈ lỗi "bảng không tồn tại" mới coi là rỗng; lỗi mạng/quyền/truy vấn phải làm hủy sao lưu
async function optionalRows(table) {
  const { data, error } = await db.from(table).select("*");
  if (!error) return data;
  if (error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST200") return [];
  throw new Error(`Không đọc được bảng ${table}: ${error.message}`);
}

// Đối chiếu số dòng đã tải với số dòng database báo (chống thiếu dòng do lỗi giữa chừng)
async function assertCount(table, got) {
  const { count, error } = await db.from(table).select("*", { count: "exact", head: true });
  if (error) throw new Error(`Không đếm được bảng ${table}: ${error.message}`);
  if (count !== got) throw new Error(`Bảng ${table}: database có ${count} dòng nhưng chỉ tải được ${got}. Hãy thử lại`);
}

// Phần điểm giáo lý của bản sao lưu: danh sách bảng + từng ô điểm (theo mã HS, số cột 1-36)
async function gradeBackupSheets() {
  const sheets = await fetchAll(() => db.from("grade_sheets").select("*").order("school_year").order("class_name"), true);
  const detail = [];
  for (const sheet of sheets) {
    const rows = await fetchGradeRows(sheet);
    rows.sort((x, y) => x.s.code.localeCompare(y.s.code));
    rows.forEach((row) => [...row.cur.entries()].sort((p, q) => p[0] - q[0]).forEach(([col, value]) =>
      detail.push([sheet.school_year, sheet.class_name, row.s.code, col, gradeLabel(col), value])));
  }
  return { sheets, detail };
}

// Tạo file sao lưu. Lỗi ở BẤT KỲ bước nào thì hủy cả việc, KHÔNG tạo file thiếu (trước đây lỗi lịch sử/nhật ký bị nuốt).
async function exportBackup(part, quiet = false) {
  if (typeof XLSX === "undefined") throw new Error("Chưa tải được thư viện Excel, hãy kiểm tra mạng rồi tải lại trang");
  await loadHolidays();
  if (!holidaysReady()) throw new Error("Chưa tải được danh sách ngày nghỉ");
  const want = (...names) => part === "full" || names.includes(part);
  await loadStudents();
  await loadMasses(massId());
  const book = XLSX.utils.book_new();
  const counts = [];
  const add = (name, rows) => { XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name); counts.push([name, rows.length - 1]); };
  await assertCount("students", students.length);
  const byS = new Map(students.map((s) => [s.id, s]));
  const byM = new Map(masses.map((m) => [m.id, m]));
  add("HocSinh", [["Mã", "Tên thánh", "Họ và tên", "Ngày sinh", "Giới tính", "Lớp", "Đang sinh hoạt", "Ngày vào", "Ngày nghỉ", "Khu", "Ngày sinh (ghi chú)", "Thẻ QR"],
    ...students.map((s) => [s.code, s.saint_name, s.full_name, s.birth_date ?? "", s.gender, s.class_name, yes(s.active), s.start_date ?? "", s.end_date ?? "", s.area ?? "", s.birth_text ?? "", s.qr_enabled === false ? "Tắt" : "Bật"])]);
  if (want("attendance")) {
    const att = await fetchAll(() => db.from("attendance").select("mass_id, student_id, scanned_at, scanned_by, note"));
    await assertCount("attendance", att.length);
    await assertCount("masses", masses.length);
    add("Buoi", [["Ngày", "Tên buổi", "Loại", "Kết thúc lúc"],
      ...masses.map((m) => [m.mass_date, m.title, kindOf(m), m.closed_at ?? ""])]);
    add("DiemDanh", [["Mã HS", "Ngày", "Tên buổi", "Giờ quét", "Người quét", "Ghi chú"],
      ...att.filter((r) => byS.has(r.student_id) && byM.has(r.mass_id)).map((r) =>
        [byS.get(r.student_id).code, byM.get(r.mass_id).mass_date, byM.get(r.mass_id).title, r.scanned_at, r.scanned_by, r.note])]);
  }
  if (want("attendance")) {
    add("NgayNghi", [["Từ ngày", "Đến ngày", "Tên kỳ nghỉ", "Lý do", "Đang áp dụng", "Người tạo"],
      ...holidays.map((h) => [h.start_date, h.end_date, h.title, h.reason ?? "", yes(h.active), h.created_email ?? ""])]);
  }
  if (want("grades") && (role === "admin" || role === "editor")) {
    const { sheets, detail } = await gradeBackupSheets();
    add("BangDiem", [["Năm học", "Lớp", "Đã khóa lúc"], ...sheets.map((x) => [x.school_year, x.class_name, x.locked_at ?? ""])]);
    add("DiemChiTiet", [["Năm học", "Lớp", "Mã HS", "Cột", "Tên cột", "Điểm"], ...detail]);
    if (role === "admin") {
      const hist = await fetchAll(() => db.from("grade_history").select("*").order("id", { ascending: false }), true); // lấy đủ, không cắt
      add("LichSuDiem", [["Lúc", "Email", "Loại", "Bảng", "Mã HS", "Cột", "Giá trị cũ", "Giá trị mới", "Ghi chú"],
        ...hist.map((h) => [h.at, h.email, h.kind, h.sheet_id, byS.get(h.student_id)?.code ?? "", h.col ?? "", h.old_value ?? "", h.new_value ?? "", h.note ?? ""])]);
    }
  }
  if (part === "full" && role === "admin") { // chỉ Admin: danh sách tài khoản (không có mật khẩu, vì mật khẩu không bao giờ lấy ra được) và nhật ký
    const accounts = await run(db.rpc("list_accounts"));
    add("TaiKhoan", [["Email", "Quyền"], ...accounts.map((a) => [a.email, a.role ?? ""])]);
    const log = await fetchAll(() => db.from("audit_log").select("*").order("id", { ascending: false }), true); // lấy đủ, không cắt
    add("NhatKy", [["Lúc", "Email", "Thao tác", "Bảng", "Mã dòng", "Chi tiết"],
      ...log.map((r) => [r.at, r.email, r.action, r.table_name, r.row_id, JSON.stringify(r.detail)])]);
  }
  if (part === "full") { // cấu hình hệ thống (chỉ để lưu giữ; phục hồi KHÔNG tự đặt lại cấu hình, Admin tự bật lại nếu cần)
    const settings = await optionalRows("app_settings"); // chỉ bảng chưa tạo mới được coi là rỗng; mọi lỗi khác hủy sao lưu
    add("CauHinh", [["Khóa", "Giá trị"], ...settings.map((x) => [x.key, x.value])]);
  }
  // Sheet kiểm tra toàn vẹn: số dòng từng sheet, phiên bản, và dấu HOAN_TAT ở dòng cuối (file dang dở sẽ không có dấu này)
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["Mục", "Giá trị"], ["Ứng dụng", "Điểm danh Giáo xứ Hòa Giang"], ["Phiên bản sao lưu", BACKUP_VERSION],
    ["Phiên bản schema", SCHEMA_VERSION], ["Loại sao lưu", part], ["Xuất lúc", new Date().toISOString()],
    ["Danh sách sheet", counts.map(([n]) => n).join(", ")], ...counts.map(([n, c]) => ["Số dòng " + n, c]),
    ["Trạng thái", "HOAN_TAT"]]), "ThongTin");
  XLSX.writeFile(book, `${BACKUP_PARTS[part]}-${today()}.xlsx`);
  popup(quiet ? "Đã tự tạo file sao lưu hiện tại (trước khi phục hồi)." : "Đã tạo file sao lưu. Hãy cất ở nơi an toàn trên máy cá nhân, file có tên thiếu nhi, không gửi vào nhóm chat hay đưa lên GitHub.", "green");
}

$("backup-full").addEventListener("click", async () => {
  try { await exportBackup($("backup-part").value); }
  catch (error) { popup("Sao lưu bị hủy, KHÔNG tạo file: " + error.message, "red"); }
});

// Phục hồi điểm giáo lý (chỉ Admin): thêm ô còn thiếu, ô đã có điểm khác thì GIỮ NGUYÊN, bảng đã khóa thì bỏ qua
async function restoreGrades(rows) {
  if (!rows.length) return "";
  if (role !== "admin") return "\n- Điểm giáo lý: bỏ qua (chỉ Admin được phục hồi điểm)";
  const groups = new Map();
  let invalid = 0;
  for (const [year, cls, code, col, , value] of rows) {
    const c = Number(col), v = Number(value);
    if (!/^\d{4}-\d{4}$/.test(clean(year)) || !clean(cls) || !clean(code) || !Number.isInteger(c) || c < 1 || c > GRADE_COLS || !(v >= 0 && v <= 10)) { invalid++; continue; }
    const key = clean(year) + "|" + clean(cls);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ code: clean(code).toUpperCase(), c, v });
  }
  let added = 0, kept = 0, missingStudent = 0, locked = 0, created = 0;
  for (const [key, list] of groups) {
    const [year, cls] = key.split("|");
    let sheets = await fetchAll(() => db.from("grade_sheets").select("*"), true);
    let sheet = sheets.find((x) => x.school_year === year && x.class_name === cls);
    if (!sheet) { await run(db.rpc("create_grade_sheet", { p_year: year, p_class: cls })); created++; sheets = await fetchAll(() => db.from("grade_sheets").select("*"), true); sheet = sheets.find((x) => x.school_year === year && x.class_name === cls); }
    if (sheet.locked_at) { locked += list.length; continue; }
    const rowsNow = await fetchGradeRows(sheet);
    const byCode = new Map(rowsNow.map((r) => [r.s.code, r]));
    const insert = [];
    for (const { code, c, v } of list) {
      const row = byCode.get(code);
      if (!row) { missingStudent++; continue; }
      if (row.cur.has(c)) { if (row.cur.get(c) !== v) kept++; continue; }
      insert.push({ record_id: row.rec.id, col: c, value: v });
      row.cur.set(c, v);
    }
    for (let i = 0; i < insert.length; i += 200) await run(db.from("grade_scores").insert(insert.slice(i, i + 200)));
    added += insert.length;
  }
  return `\n- Điểm giáo lý thêm: ${added} ô (tạo ${created} bảng mới)` +
    (kept ? `\n- Điểm đang có khác file, giữ nguyên: ${kept} ô` : "") +
    (locked ? `\n- Bảng đã khóa, bỏ qua: ${locked} ô` : "") +
    (missingStudent ? `\n- Không thấy học sinh trong bảng điểm (hãy bấm "Thêm HS mới"): ${missingStudent} ô` : "") +
    (invalid ? `\n- Dòng điểm không hợp lệ, bỏ qua: ${invalid}` : "");
}

// Phục hồi: chỉ THÊM phần còn thiếu, so theo mã học sinh và theo (ngày + tên buổi); không xóa, không ghi đè
$("restore-file").addEventListener("change", async (e) => {
  const input = e.target;
  const file = input.files[0];
  if (!file) return;
  input.disabled = true;
  try {
    const book = XLSX.read(await file.arrayBuffer(), { raw: true });
    const read = (name) => (book.Sheets[name] ? XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, blankrows: false, raw: true }).slice(1) : null);
    const sheet = (name) => read(name) ?? []; // sao lưu theo nhóm có thể thiếu một số sheet
    if (!read("HocSinh") && !read("DiemChiTiet")) throw new Error('File không phải file sao lưu của web (không có sheet "HocSinh"). Hãy chọn đúng file.');
    // Kiểm tra toàn vẹn: số dòng thực tế phải khớp số dòng ghi lúc sao lưu
    const info = read("ThongTin");
    let integrity = "KHÔNG CÓ thông tin kiểm tra (file sao lưu cũ), hãy tự kiểm tra file";
    if (info) {
      const bad = [];
      const field = (k) => clean((info.find((r) => clean(r[0]) === k) || [])[1]);
      const ver = Number(field("Phiên bản sao lưu"));
      const fileLevel = schemaLevelOf(field("Phiên bản schema"));
      if (fileLevel !== null && fileLevel > SCHEMA_LEVEL) throw new Error(`File sao lưu theo schema nang_cap_${fileLevel} mới hơn web này (nang_cap_${SCHEMA_LEVEL}). Hãy cập nhật web trước.`);
      if (ver > Number(BACKUP_VERSION)) throw new Error(`File sao lưu phiên bản ${ver} mới hơn web này (${BACKUP_VERSION}). Hãy cập nhật web trước.`);
      if (ver >= 3 && field("Trạng thái") !== "HOAN_TAT") throw new Error("File sao lưu chưa hoàn tất hoặc bị cắt (thiếu dấu HOAN_TAT), KHÔNG phục hồi");
      info.forEach(([k, v]) => {
        const m = /^Số dòng (\w+)$/.exec(clean(k));
        if (m && read(m[1]) && read(m[1]).length !== Number(v)) bad.push(`${m[1]}: file ghi ${v} dòng, thực tế ${read(m[1]).length}`);
        if (m && !read(m[1])) bad.push(`${m[1]}: thiếu sheet`);
      });
      if (bad.length) throw new Error("File sao lưu bị thiếu hoặc bị sửa, KHÔNG phục hồi: " + bad.join("; "));
      integrity = "Đã kiểm tra: số dòng các sheet khớp với lúc sao lưu";
    }
    const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(clean(v)) ? clean(v) : null);
    // Kiểm tra cấu trúc (tiêu đề cột) trước khi đụng tới database
    const head = (name) => (book.Sheets[name] ? (XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, blankrows: false, raw: true })[0] || []).map(clean) : null);
    const expect = { HocSinh: ["Mã", "Tên thánh", "Họ và tên"], Buoi: ["Ngày", "Tên buổi", "Loại"], DiemDanh: ["Mã HS", "Ngày", "Tên buổi"], NgayNghi: ["Từ ngày", "Đến ngày", "Tên kỳ nghỉ"] };
    for (const [name, cols] of Object.entries(expect)) {
      const h = head(name);
      if (h && cols.some((c, i) => h[i] !== c)) throw new Error(`Sheet ${name} sai cấu trúc cột (cần: ${cols.join(", ")}), KHÔNG phục hồi`);
    }
    await loadStudents();
    await loadHolidays();
    if (!holidaysReady()) throw new Error("Chưa tải được danh sách ngày nghỉ, chưa phục hồi được");
    await loadMasses(massId());

    const haveCode = new Set(students.map((s) => s.code));
    const newStudents = [];
    for (const [code, saint, name, birth, gender, cls, active, start, end, area, btext, qr] of sheet("HocSinh")) {
      const c = clean(code).toUpperCase();
      if (!c || !clean(name) || haveCode.has(c)) continue;
      haveCode.add(c);
      newStudents.push({ code: c, saint_name: clean(saint), full_name: clean(name), birth_date: date(birth), gender: ["Nam", "Nữ"].includes(clean(gender)) ? clean(gender) : "",
        class_name: clean(cls), active: clean(active) !== "Không", start_date: date(start), end_date: date(end),
        area: clean(area), birth_text: clean(btext), qr_enabled: clean(qr) !== "Tắt" });
    }
    const mKey = (d, t) => d + "|" + same(t);
    const haveMass = new Set(masses.map((m) => mKey(m.mass_date, m.title)));
    const newMasses = [];
    for (const [d, title, kind, closed] of sheet("Buoi")) {
      if (!date(d) || !clean(title) || haveMass.has(mKey(date(d), title))) continue;
      haveMass.add(mKey(date(d), title));
      newMasses.push({ mass_date: date(d), title: clean(title), kind: KIND_WORDS[plain(clean(kind))] || "Lễ", closed_at: clean(closed) || null });
    }
    const attRows = sheet("DiemDanh");
    const gradeRows = sheet("DiemChiTiet");
    if (!confirm(`Sẽ thêm: ${newStudents.length} học sinh, ${newMasses.length} buổi. File có ${attRows.length} lượt điểm danh và ${gradeRows.length} ô điểm giáo lý (cái đã có sẽ được bỏ qua).\n${integrity}.\nKhông xóa hay ghi đè gì.\nTrước khi phục hồi, web sẽ TỰ tải một file sao lưu hiện tại để bạn quay lại được. Tiếp tục?`)) return;
    await exportBackup("full", true); // lỗi ở đây thì dừng, chưa phục hồi gì

    // Phục hồi cốt lõi trong MỘT giao dịch: lỗi giữa chừng thì không thêm gì cả (không bị nửa vời)
    const attPayload = [];
    let skipped = 0;
    for (const [code, d, title, at, by, note] of attRows) {
      if (!clean(code) || !date(d) || !clean(title)) { skipped++; continue; }
      attPayload.push({ code: clean(code).toUpperCase(), mass_date: date(d), title: clean(title), scanned_at: clean(at) || null, scanned_by: clean(by), note: clean(note) });
    }
    const core = await run(db.rpc("restore_core", { p_students: newStudents, p_masses: newMasses, p_attendance: attPayload }));
    const add = { length: core.attendance };
    // Ngày nghỉ: chỉ thêm kỳ chưa có (so theo từ ngày + đến ngày + tên)
    let holidayAdded = 0, holidaySkipped = 0;
    const haveHol = new Set(holidays.map((h) => [h.start_date, h.end_date, same(h.title)].join("|")));
    for (const [from, to, title, reason, active] of sheet("NgayNghi")) {
      if (!date(from) || !date(to) || !clean(title) || haveHol.has([date(from), date(to), same(title)].join("|"))) continue;
      const { error } = await db.from("holidays").insert({ start_date: date(from), end_date: date(to), title: clean(title), reason: clean(reason), active: clean(active) !== "Không" });
      if (error) holidaySkipped++; else { holidayAdded++; haveHol.add([date(from), date(to), same(title)].join("|")); }
    }
    await db.rpc("fix_student_sequence"); // để mã HS mới tiếp nối sau mã lớn nhất
    await loadStudents();
    await loadHolidays();
    await loadMasses(massId());
    const gradeReport = await restoreGrades(gradeRows);
    const report = `BÁO CÁO PHỤC HỒI\n- Học sinh thêm: ${core.students}\n- Buổi thêm: ${core.masses}\n- Lượt điểm danh thêm: ${core.attendance}` +
      (skipped ? ` (bỏ qua ${skipped} dòng thiếu thông tin)` : "") + `\n- Kỳ nghỉ thêm: ${holidayAdded}` + (holidaySkipped ? ` (bỏ qua ${holidaySkipped} kỳ trùng/không hợp lệ)` : "") + gradeReport + `\n- ${integrity}`;
    alert(report);
    popup(`Đã phục hồi xong: +${core.students} học sinh, +${core.masses} buổi, +${core.attendance} lượt điểm danh`, "green");
  } catch (error) {
    popup("Không phục hồi được: " + error.message, "red");
  } finally {
    input.value = "";
    input.disabled = false;
  }
});

// ===== Xóa học sinh (Admin) =====
$("detail-delete").addEventListener("click", async () => {
  const s = current;
  if (!s) return;
  const { count } = await db.from("attendance").select("*", { count: "exact", head: true }).eq("student_id", s.id);
  const typed = prompt(
    `XÓA HẲN ${fullName(s)} (${s.code})?\nSẽ xóa luôn ${count ?? "?"} lượt điểm danh của em. Không hoàn tác được.\n` +
    `Nếu em chỉ nghỉ sinh hoạt thì hãy bấm "Ngưng sinh hoạt" thay vì xóa.\nGõ đúng mã ${s.code} để xác nhận:`);
  if (typed === null) return;
  if (typed.trim().toUpperCase() !== s.code) return popup("Mã không khớp, chưa xóa gì cả", "orange");
  const result = await run(db.rpc("delete_student", { p_id: s.id }));
  $("detail").close();
  await loadStudents();
  renderAttendance();
  popup(`Đã xóa ${result.code} (cùng ${result.attendance_deleted} lượt điểm danh)`, "green");
});

// ===== Quản lý điểm giáo lý =====
// Bảng điểm = (năm học, lớp). 36 cột điểm: 1-30 Bài, 31-34 KTTX, 35 GK, 36 CK.
// Ô chưa nhập = không có dòng trong database (khác điểm 0). Điểm trung bình = trung bình cộng các ô đã nhập.
const GRADE_COLS = 36;
const GRADE_ORG = ["GIÁO XỨ HÒA GIANG", "XỨ ĐOÀN PHÊ-RÔ ĐOÀN CÔNG QUÝ"];
const gradeLabel = (c) => (c <= 30 ? `Bài ${c}` : c <= 34 ? `KTTX ${c - 30}` : c === 35 ? "GK" : "CK");
const gradeYearDefault = () => schoolYear().replaceAll(" ", "");
const fmtScore = (v) => String(Number(v));

let gSheets = [];       // các bảng điểm
let gSheet = null;      // bảng đang mở
let gRows = [];         // các dòng đang hiện: { rec, s, sbd, server: Map, cur: Map, inputs: [], tr, ... }
let gPending = 0;       // số lần lưu đang chạy
const gFailed = new Map(); // ô lưu thất bại, chờ thử lại
const gBad = new Set();    // ô đang nhập sai, chưa lưu
let gConflict = false;     // có ô bị người khác sửa trước
const gChains = new Map(); // mỗi ô lưu tuần tự để không bị lộn thứ tự

const gradeDec = () => Number($("grade-dec").value) || 2;
const gradeLocked = () => Boolean(gSheet?.locked_at);

// Trung bình cộng các ô đã nhập (ô trống bỏ qua, điểm 0 vẫn tính). Làm tròn chỉ khi hiển thị.
function gradeStat(cur) {
  const n = cur.size;
  let cents = 0;
  cur.forEach((v) => { cents += Math.round(v * 100); });
  return { n, cents };
}
function fmtAvg({ n, cents }, dec = gradeDec()) {
  if (!n) return "";
  const step = dec === 1 ? 10 : 1;
  return ((Math.round(cents / n / step) * step) / 100).toFixed(dec);
}
function gradeStatus(n) {
  if (n === 0) return "Chưa có điểm";
  return n < GRADE_COLS ? "Chưa hoàn thành" : "Đã đủ điểm";
}

function parseScore(text) {
  const t = String(text).trim().replace(",", ".");
  if (t === "") return { value: null };
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t)) return { error: "Điểm chỉ gồm số từ 0 đến 10, tối đa 2 chữ số lẻ" };
  const v = Number(t);
  if (v > 10) return { error: "Điểm không được lớn hơn 10" };
  return { value: v };
}

async function loadGradeSheets(pick) {
  gSheets = await fetchAll(() => db.from("grade_sheets").select("*").order("school_year", { ascending: false }).order("class_name"), true);
  const select = $("grade-sheet");
  const before = Number(select.value);
  select.replaceChildren(...gSheets.map((s) => {
    const o = el("option", `${s.school_year} · ${s.class_name}${s.locked_at ? " (đã khóa)" : ""}`);
    o.value = s.id;
    return o;
  }));
  if (!gSheets.length) select.append(new Option("Chưa có bảng điểm nào", ""));
  const want = pick ?? before;
  if (gSheets.some((s) => s.id === want)) select.value = want;
  await loadGrade();
}

async function fetchGradeRows(sheet) {
  const recs = await fetchAll(() => db.from("grade_records").select("id, student_id, sbd").eq("sheet_id", sheet.id).order("id"), true);
  const scores = [];
  for (let i = 0; i < recs.length; i += 150) {
    const ids = recs.slice(i, i + 150).map((r) => r.id);
    scores.push(...await fetchAll(() => db.from("grade_scores").select("record_id, col, value").in("record_id", ids).order("record_id").order("col"), true));
  }
  const byStudent = new Map(students.map((s) => [s.id, s]));
  const map = new Map(recs.map((r) => [r.id, { rec: r, s: byStudent.get(r.student_id), sbd: r.sbd, server: new Map(), cur: new Map(), inputs: [] }]));
  scores.forEach((x) => {
    const row = map.get(x.record_id);
    if (row) { row.server.set(x.col, Number(x.value)); row.cur.set(x.col, Number(x.value)); }
  });
  return [...map.values()].filter((r) => r.s);
}

function sortGradeRows(rows, how) {
  return rows.sort(how === "name" ? (a, b) => byName(a.s, b.s) : (a, b) => a.s.code.localeCompare(b.s.code, "vi", { numeric: true }));
}

async function loadGrade() {
  gFailed.clear(); gBad.clear(); gConflict = false;
  gSheet = gSheets.find((s) => s.id === Number($("grade-sheet").value)) || null;
  $("grade-table").replaceChildren();
  if (!gSheet) { gRows = []; showGradeInfo(); showSave(); return; }
  const mine = gSheet;
  const rows = await fetchGradeRows(mine);
  if (gSheet !== mine) return; // đã đổi sang bảng khác trong lúc chờ
  gRows = sortGradeRows(rows, $("grade-sort").value);
  renderGrade();
}

function showGradeInfo() {
  const locked = gradeLocked();
  $("grade-lock").textContent = locked ? "Mở khóa bảng điểm" : "Khóa bảng điểm";
  $("grade-sync").disabled = locked;
  $("grade-history").disabled = !gSheet;
  ["grade-export", "grade-export-all", "grade-template", "grade-lock"].forEach((id) => { $(id).disabled = !gSheet; });
  if (!gSheet) { $("grade-info").textContent = "Chọn hoặc tạo một bảng điểm."; return; }
  const full = gRows.filter((r) => r.cur.size === GRADE_COLS).length;
  $("grade-info").textContent = `Năm học ${gSheet.school_year} · Lớp ${gSheet.class_name} · ${gRows.length} em · ` +
    `${full} em đủ điểm, ${gRows.length - full} em chưa hoàn thành` +
    (locked ? ` · ĐÃ KHÓA ${new Date(gSheet.locked_at).toLocaleDateString("vi-VN")}` : "");
}

function showSave() {
  const box = $("grade-save");
  const bad = gBad.size;
  let text = "Đã lưu ✓", state = "ok";
  if (gConflict) { text = "Có ô vừa được người khác sửa. Hãy tải lại bảng điểm."; state = "bad"; }
  else if (gFailed.size) { text = `Lưu thất bại ${gFailed.size} ô. Điểm vẫn còn trên màn hình, bấm "Thử lưu lại".`; state = "bad"; }
  else if (gPending) { text = "Đang lưu…"; state = "busy"; }
  else if (bad) { text = `${bad} ô nhập sai, chưa được lưu`; state = "bad"; }
  box.textContent = text;
  box.className = "save-state " + state;
  $("grade-retry").hidden = !gFailed.size;
  $("grade-reload").hidden = !gConflict;
}

function updateGradeRow(row) {
  const stat = gradeStat(row.cur);
  row.avgTd.textContent = fmtAvg(stat);
  row.avgTd.classList.toggle("temp", stat.n > 0 && stat.n < GRADE_COLS);
  row.missTd.textContent = `${stat.n}/${GRADE_COLS}`;
  row.stTd.textContent = gradeStatus(stat.n);
  row.stTd.className = "st " + (stat.n === GRADE_COLS ? "full" : stat.n ? "part" : "none");
  row.tr.dataset.state = stat.n === GRADE_COLS ? "complete" : "incomplete";
}

function renderGrade() {
  const table = $("grade-table");
  const admin = role === "admin";
  const locked = gradeLocked();

  const head1 = el("tr"), head2 = el("tr");
  const th = (text, cls, attrs = {}) => { const n = el("th", text, cls); Object.assign(n, attrs); return n; };
  head1.append(th("STT", "g-stt", { rowSpan: 2 }), th("SBD (Mã HS)", "g-sbd", { rowSpan: 2 }), th("Tên thánh – Họ và tên", "g-name", { rowSpan: 2 }),
    th("BÀI HỌC", "grp-a", { colSpan: 30 }), th("KIỂM TRA THƯỜNG XUYÊN", "grp-b", { colSpan: 4 }), th("ĐỊNH KỲ", "grp-c", { colSpan: 2 }),
    th("Điểm TB", "grp-d", { rowSpan: 2 }), th("Đã có điểm", "grp-d", { rowSpan: 2 }), th("Trạng thái", "grp-d", { rowSpan: 2 }));
  for (let c = 1; c <= GRADE_COLS; c++) head2.append(th(gradeLabel(c).replace("Bài ", ""), c <= 30 ? "grp-a" : c <= 34 ? "grp-b" : "grp-c"));
  head2.firstChild.title = "Bài 1";
  const thead = el("thead");
  thead.append(head1, head2);

  const body = el("tbody");
  gRows.forEach((row, r) => {
    const tr = el("tr");
    row.tr = tr;
    row.inputs = [];
    tr.append(el("td", String(r + 1), "g-stt"));

    const sbdTd = el("td", row.s.code, "g-sbd");
    tr.append(sbdTd);

    const nameTd = el("td", "", "g-name");
    nameTd.append(el("span", fullName(row.s)), el("small", row.s.code));
    nameTd.classList.add("g-click");
    nameTd.title = "Chạm để nhập điểm từng em";
    nameTd.addEventListener("click", () => openGradeStudent(r));
    tr.append(nameTd);

    for (let c = 1; c <= GRADE_COLS; c++) {
      const td = el("td", "", "g-cell");
      const input = el("input", "", "g");
      input.inputMode = "decimal";
      input.autocomplete = "off";
      input.dataset.r = r;
      input.dataset.c = c;
      input.setAttribute("aria-label", `${gradeLabel(c)} của ${fullName(row.s)}`);
      if (row.cur.has(c)) input.value = fmtScore(row.cur.get(c));
      if (locked) input.disabled = true;
      row.inputs[c] = input;
      td.append(input);
      tr.append(td);
    }
    row.avgTd = el("td", "", "g-avg");
    row.missTd = el("td", "", "g-miss");
    row.stTd = el("td");
    tr.append(row.avgTd, row.missTd, row.stTd);
    updateGradeRow(row);
    body.append(tr);
  });
  table.replaceChildren(thead, body);
  applyGradeFilter();
  showGradeInfo();
  showSave();
}

function applyGradeFilter() {
  const key = plain($("grade-search").value.trim());
  const show = $("grade-show").value;
  gRows.forEach((row) => {
    const okText = !key || plain(`${row.s.code} ${fullName(row.s)}`).includes(key);
    const okState = !show || row.tr.dataset.state === show;
    row.tr.hidden = !(okText && okState);
  });
}

// ---- Lưu tự động từng ô: chỉ gửi khi người dùng nhập xong ô (rời ô hoặc Enter), không gửi sau mỗi phím ----
const gKey = (row, c) => row.rec.id + ":" + c;

function saveGradeCell(row, c, value) {
  const key = gKey(row, c);
  gPending++;
  showSave();
  const run_ = (gChains.get(key) || Promise.resolve()).then(() => doSaveGrade(row, c, value, key)).catch(() => {}).finally(() => { gPending--; showSave(); });
  gChains.set(key, run_);
  return run_;
}

async function doSaveGrade(row, c, value, key) {
  const input = row.inputs[c];
  const old = row.server.get(c);
  let query;
  const t = () => db.from("grade_scores");
  if (value === null && old === undefined) { gFailed.delete(key); return; }
  if (value === null) query = t().delete().eq("record_id", row.rec.id).eq("col", c).eq("value", old).select();
  else if (old === undefined) query = t().insert({ record_id: row.rec.id, col: c, value }).select();
  else if (value === old) { gFailed.delete(key); return; }
  else query = t().update({ value }).eq("record_id", row.rec.id).eq("col", c).eq("value", old).select();

  let result;
  try { result = await query; } catch (e) { result = { error: { message: String(e) } }; }
  const { data, error } = result;
  if ((error && error.code === "23505") || (!error && !data?.length)) {
    // người khác đã đổi ô này trước: không ghi đè
    gConflict = true;
    gFailed.delete(key);
    input.classList.add("conflict");
    popup("Ô này vừa được người khác thay đổi. Điểm của bạn chưa được lưu, hãy tải lại bảng điểm.", "orange");
    return;
  }
  if (error) {
    gFailed.set(key, { row, c, value });
    input.classList.add("failed");
    popup(/khóa/.test(error.message) ? error.message : "Chưa lưu được: " + error.message, "red");
    return;
  }
  if (value === null) row.server.delete(c); else row.server.set(c, value);
  gFailed.delete(key);
  input.classList.remove("failed", "conflict");
}

function commitGradeCell(input) {
  const row = gRows[Number(input.dataset.r)];
  const c = Number(input.dataset.c);
  const key = gKey(row, c);
  const parsed = parseScore(input.value);
  if (parsed.error) {
    input.classList.add("bad");
    input.title = parsed.error;
    gBad.add(key);
    popup(parsed.error, "orange");
    showSave();
    return;
  }
  if (parsed.value === null && role !== "admin" && (row.cur.has(c) || row.server.has(c))) {
    // Quyết định quản lý 14/12/2026: Editor được thêm/sửa điểm nhưng KHÔNG được xóa điểm (database cũng chặn, nang_cap_10).
    const keep = row.cur.has(c) ? row.cur.get(c) : row.server.get(c);
    input.value = fmtScore(keep);
    input.classList.remove("bad");
    input.title = "";
    gBad.delete(key);
    popup("Chỉ Admin được xóa điểm. Bạn có thể sửa sang điểm khác.", "orange");
    return;
  }
  input.classList.remove("bad");
  input.title = "";
  gBad.delete(key);
  input.value = parsed.value === null ? "" : fmtScore(parsed.value);
  if (parsed.value === null) row.cur.delete(c); else row.cur.set(c, parsed.value);
  updateGradeRow(row);
  showGradeInfo();
  saveGradeCell(row, c, parsed.value);
}

const visibleGradeRows = () => gRows.map((row, r) => [row, r]).filter(([row]) => !row.tr.hidden).map(([, r]) => r);

function moveGradeFocus(input, step) {
  const rows = visibleGradeRows();
  const at = rows.indexOf(Number(input.dataset.r));
  const next = rows[at + step];
  if (next === undefined) return;
  const target = gRows[next].inputs[Number(input.dataset.c)];
  if (target) { target.focus(); target.select(); }
}

const gridEl = $("grade-table");
gridEl.addEventListener("change", (e) => { if (e.target.matches("input.g")) commitGradeCell(e.target); });
gridEl.addEventListener("focusin", (e) => { if (e.target.matches("input.g")) e.target.select(); });
gridEl.addEventListener("keydown", (e) => {
  const input = e.target;
  if (!input.matches("input.g")) return;
  if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); moveGradeFocus(input, 1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); moveGradeFocus(input, -1); }
  else if (e.key === "ArrowRight" && input.selectionStart === input.value.length) {
    e.preventDefault(); const n = gRows[Number(input.dataset.r)].inputs[Number(input.dataset.c) + 1]; if (n) { n.focus(); n.select(); }
  } else if (e.key === "ArrowLeft" && input.selectionEnd === 0) {
    e.preventDefault(); const n = gRows[Number(input.dataset.r)].inputs[Number(input.dataset.c) - 1]; if (n) { n.focus(); n.select(); }
  } else if (e.key === "Escape") {
    const row = gRows[Number(input.dataset.r)];
    input.value = row.cur.has(Number(input.dataset.c)) ? fmtScore(row.cur.get(Number(input.dataset.c))) : "";
    input.classList.remove("bad");
    gBad.delete(gKey(row, Number(input.dataset.c)));
    showSave();
  }
});

// Dán một vùng từ Excel: điền theo thứ tự các dòng đang hiện, kiểm tra hết rồi mới ghi
gridEl.addEventListener("paste", async (e) => {
  const input = e.target;
  if (!input.matches("input.g")) return;
  const text = (e.clipboardData || window.clipboardData).getData("text");
  if (!/[\t\n]/.test(text.replace(/\n$/, ""))) return; // một giá trị: để trình duyệt tự dán
  e.preventDefault();
  const grid = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((line) => line.split("\t"));
  const rows = visibleGradeRows();
  const r0 = rows.indexOf(Number(input.dataset.r));
  const c0 = Number(input.dataset.c);
  if (r0 + grid.length > rows.length) return popup(`Vùng dán có ${grid.length} dòng nhưng chỉ còn ${rows.length - r0} dòng từ ô này`, "red");
  if (c0 + Math.max(...grid.map((g) => g.length)) - 1 > GRADE_COLS) return popup("Vùng dán rộng quá, vượt khỏi cột CK", "red");
  const plan = [];
  for (let i = 0; i < grid.length; i++) {
    for (let j = 0; j < grid[i].length; j++) {
      const parsed = parseScore(grid[i][j]);
      if (parsed.error) return popup(`Dòng ${i + 1}, cột ${j + 1} của vùng dán sai: "${grid[i][j]}". ${parsed.error}. Chưa dán gì cả.`, "red");
      if (parsed.value === null) continue; // ô trống trong vùng dán: bỏ qua, không xóa điểm đang có
      plan.push({ row: gRows[rows[r0 + i]], c: c0 + j, value: parsed.value });
    }
  }
  if (!plan.length) return;
  const over = plan.filter((p) => p.row.cur.has(p.c) && p.row.cur.get(p.c) !== p.value).length;
  if (!confirm(`Dán ${plan.length} ô điểm?${over ? `\nCó ${over} ô đã có điểm khác sẽ bị ghi đè.` : ""}`)) return;
  await applyGradePlan(plan);
});

async function applyGradePlan(plan) {
  const queue = [...plan];
  const worker = async () => {
    while (queue.length) {
      const { row, c, value } = queue.shift();
      const input = row.inputs[c];
      input.value = fmtScore(value);
      input.classList.remove("bad");
      gBad.delete(gKey(row, c));
      row.cur.set(c, value);
      updateGradeRow(row);
      await saveGradeCell(row, c, value);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  showGradeInfo();
}

$("grade-retry").addEventListener("click", () => {
  const items = [...gFailed.values()];
  items.forEach(({ row, c, value }) => saveGradeCell(row, c, value));
});
$("grade-reload").addEventListener("click", async () => { await loadGrade(); popup("Đã tải lại bảng điểm", "green"); });
window.addEventListener("beforeunload", (e) => {
  if (gPending || gFailed.size) { e.preventDefault(); e.returnValue = ""; }
});

$("grade-sheet").addEventListener("change", loadGrade);
$("grade-search").addEventListener("input", applyGradeFilter);
$("grade-show").addEventListener("change", applyGradeFilter);
$("grade-dec").addEventListener("change", () => { gRows.forEach(updateGradeRow); });
$("grade-sort").addEventListener("change", () => { gRows = sortGradeRows(gRows, $("grade-sort").value); renderGrade(); });

// ---- Nhập từng em (dễ dùng trên điện thoại): 36 ô to, mỗi ô ghi nhãn ----
let gsAt = -1;
function openGradeStudent(r) {
  gsAt = r;
  const row = gRows[r];
  $("gs-title").textContent = fullName(row.s);
  $("gs-sub").textContent = `${row.s.code} · Lớp ${gSheet.class_name} · ${gSheet.school_year}`;
  const box = $("gs-fields");
  const groups = [["Bài học", 1, 30], ["Kiểm tra thường xuyên", 31, 34], ["Định kỳ", 35, 36]];
  box.replaceChildren();
  groups.forEach(([name, from, to]) => {
    box.append(el("h4", name));
    const grid = el("div", "", "gs-grid");
    for (let c = from; c <= to; c++) {
      const label = el("label", gradeLabel(c).replace("Bài ", "B"));
      const input = el("input");
      input.inputMode = "decimal";
      input.autocomplete = "off";
      input.dataset.c = c;
      input.enterKeyHint = "next";
      input.disabled = gradeLocked();
      if (row.cur.has(c)) input.value = fmtScore(row.cur.get(c));
      input.addEventListener("focus", () => input.select());
      input.addEventListener("change", () => {
        const gridInput = row.inputs[c];
        gridInput.value = input.value;
        commitGradeCell(gridInput);
        input.classList.toggle("bad", gridInput.classList.contains("bad"));
        if (!gridInput.classList.contains("bad")) input.value = gridInput.value;
        showGsState();
      });
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        const next = box.querySelector(`input[data-c="${c + 1}"]`);
        if (next) next.focus(); else input.blur();
      });
      label.append(input);
      grid.append(label);
    }
    box.append(grid);
  });
  showGsState();
  $("gs-prev").disabled = !visibleGradeRows().length || visibleGradeRows()[0] === r;
  $("gs-next").disabled = visibleGradeRows().at(-1) === r;
  if (!$("grade-student-dialog").open) $("grade-student-dialog").showModal();
}
function showGsState() {
  const row = gRows[gsAt];
  if (!row) return;
  const stat = gradeStat(row.cur);
  $("gs-avg").textContent = stat.n ? `Điểm TB ${stat.n < GRADE_COLS ? "(tạm tính)" : ""}: ${fmtAvg(stat)} · đã có ${stat.n}/${GRADE_COLS} ô điểm` : "Chưa có điểm";
  $("gs-save").textContent = $("grade-save").textContent;
  $("gs-save").className = $("grade-save").className;
}
function gsClearBad() {
  const row = gRows[gsAt];
  if (!row) return;
  for (let c = 1; c <= GRADE_COLS; c++) {
    const gi = row.inputs[c];
    if (gi.classList.contains("bad")) {
      gi.classList.remove("bad");
      gBad.delete(gKey(row, c));
      gi.value = row.cur.has(c) ? fmtScore(row.cur.get(c)) : "";
    }
  }
  showSave();
}
const gsStep = (d) => {
  gsClearBad();
  const rows = visibleGradeRows();
  const next = rows[rows.indexOf(gsAt) + d];
  if (next !== undefined) openGradeStudent(next);
};
$("gs-prev").addEventListener("click", () => gsStep(-1));
$("gs-next").addEventListener("click", () => gsStep(1));
$("gs-close").addEventListener("click", () => { gsClearBad(); $("grade-student-dialog").close(); });
$("grade-save").addEventListener("transitionend", showGsState);
new MutationObserver(showGsState).observe($("grade-save"), { childList: true, characterData: true, subtree: true, attributes: true });

// ---- Admin: tạo bảng, SBD, thêm em, khóa, lịch sử ----
$("grade-create").addEventListener("click", async () => {
  const year = $("grade-year").value.trim();
  const name = $("grade-class").value;
  if (!/^\d{4}-\d{4}$/.test(year) || Number(year.slice(5)) !== Number(year.slice(0, 4)) + 1) return popup("Năm học cần dạng 2026-2027", "orange");
  if (!name) return popup("Hãy chọn lớp", "orange");
  if (gSheets.some((s) => s.school_year === year && s.class_name === name)) return popup("Bảng điểm này đã có rồi", "orange");
  const id = await run(db.rpc("create_grade_sheet", { p_year: year, p_class: name }));
  $("grade-new").open = false;
  await loadGradeSheets(id);
  popup("Đã tạo bảng điểm", "green");
});

$("grade-sync").addEventListener("click", async () => {
  const n = await run(db.rpc("sync_grade_sheet", { p_sheet: gSheet.id }));
  await loadGrade();
  popup(n ? `Đã thêm ${n} em mới vào bảng điểm` : "Không có em mới nào cần thêm", n ? "green" : "orange");
});

$("grade-lock").addEventListener("click", async () => {
  if (gPending || gFailed.size) return popup("Đang có điểm chưa lưu xong, hãy đợi hoặc thử lưu lại", "orange");
  if (!gradeLocked()) {
    if (!confirm("Khóa bảng điểm? Sau đó không ai sửa được điểm cho đến khi Admin mở khóa (có ghi lý do).")) return;
    await run(db.rpc("set_grade_lock", { p_sheet: gSheet.id, p_lock: true, p_reason: "" }));
  } else {
    const reason = prompt("Lý do mở khóa bảng điểm (bắt buộc, sẽ ghi vào lịch sử):");
    if (reason === null) return;
    if (!reason.trim()) return popup("Cần ghi lý do mở khóa", "orange");
    await run(db.rpc("set_grade_lock", { p_sheet: gSheet.id, p_lock: false, p_reason: reason.trim() }));
  }
  await loadGradeSheets(gSheet.id);
});

const HISTORY_KIND = { create: "Tạo bảng", score: "Điểm", sbd: "SBD", lock: "Khóa", unlock: "Mở khóa" };
$("grade-history").addEventListener("click", async () => {
  const rows = await run(db.from("grade_history").select("*").eq("sheet_id", gSheet.id).order("id", { ascending: false }).limit(200));
  const byId = new Map(students.map((s) => [s.id, s]));
  $("grade-history-list").replaceChildren(...rows.map((h) => {
    const li = el("li");
    const who = h.student_id ? byId.get(h.student_id) : null;
    const what = h.kind === "score" ? `${who ? fullName(who) : "?"} · ${gradeLabel(h.col)}: ${h.old_value === null ? "(trống)" : fmtScore(h.old_value)} → ${h.new_value === null ? "(xóa)" : fmtScore(h.new_value)}`
      : h.kind === "sbd" ? `${who ? fullName(who) : "?"} · SBD: ${h.old_value || "(trống)"} → ${h.new_value || "(trống)"}`
      : h.note || HISTORY_KIND[h.kind];
    const info = el("span", `${HISTORY_KIND[h.kind] || h.kind}: ${what}`);
    info.append(el("small", `${new Date(h.at).toLocaleString("vi-VN")} · ${h.email || "(không rõ)"}`));
    li.append(info);
    return li;
  }));
  if (!rows.length) $("grade-history-list").append(el("li", "Chưa có thay đổi nào"));
  $("grade-history-dialog").showModal();
});
$("grade-history-close").addEventListener("click", () => $("grade-history-dialog").close());

// ---- Xuất Excel (XLSX có công thức) ----
const gradeSlug = (text) => plain(text).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").toUpperCase();
const colLetter = (n) => { let s = ""; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

function writeGradeSheet(book, sheet, rows, status, blank, used) {
  const first = 4, last = first + GRADE_COLS - 1;           // cột điểm D..AM
  const avgCol = last + 1, missCol = last + 2, stCol = last + 3;
  const total = stCol;
  let name = sheet.class_name.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "Lop";
  while (used.has(name.toLowerCase())) name = name.slice(0, 28) + "_" + used.size;
  used.add(name.toLowerCase());
  const ws = book.addWorksheet(name, {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 2, fitToHeight: 0, printTitlesRow: "6:7", printTitlesColumn: "A:C" },
  });
  const line = { style: "thin", color: { argb: "FF000000" } };
  const border = { top: line, left: line, bottom: line, right: line };
  const fill = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
  const font = (bold = false, size = 11) => ({ name: "Times New Roman", size, bold });
  const mid = { horizontal: "center", vertical: "middle", wrapText: true };

  ws.getColumn(1).width = 6; ws.getColumn(2).width = 11; ws.getColumn(3).width = 32;
  for (let c = first; c <= last; c++) ws.getColumn(c).width = 6.5;
  ws.getColumn(avgCol).width = 10; ws.getColumn(missCol).width = 11; ws.getColumn(stCol).width = 17;

  const title = (r, text, size, bold = true) => {
    ws.mergeCells(r, 1, r, total);
    const cell = ws.getCell(r, 1);
    cell.value = text; cell.font = font(bold, size); cell.alignment = mid;
  };
  title(1, GRADE_ORG[0], 13); title(2, GRADE_ORG[1], 12); title(3, "BẢNG ĐIỂM GIÁO LÝ", 16);
  title(4, `Năm học: ${sheet.school_year}      Lớp: ${sheet.class_name}      Ngày xuất: ${showDate(today())}`, 11, false);

  // hai hàng tiêu đề
  const label = (r1, c1, r2, c2, text, color) => {
    if (r1 !== r2 || c1 !== c2) ws.mergeCells(r1, c1, r2, c2);
    const cell = ws.getCell(r1, c1);
    cell.value = text;
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
      const x = ws.getCell(r, c);
      x.font = font(true); x.alignment = mid; x.border = border; x.fill = fill(color);
    }
  };
  label(6, 1, 7, 1, "STT", "FFE5E7EB"); label(6, 2, 7, 2, "Mã HS", "FFE5E7EB");
  label(6, 3, 7, 3, "Tên thánh – Họ và tên", "FFE5E7EB");
  label(6, first, 6, first + 29, "BÀI HỌC", "FFDCEBFA");
  label(6, first + 30, 6, first + 33, "KIỂM TRA THƯỜNG XUYÊN", "FFDDF3E4");
  label(6, first + 34, 6, last, "ĐỊNH KỲ", "FFFCE9CC");
  for (let c = 1; c <= GRADE_COLS; c++) label(7, first + c - 1, 7, first + c - 1, gradeLabel(c), c <= 30 ? "FFDCEBFA" : c <= 34 ? "FFDDF3E4" : "FFFCE9CC");
  label(6, avgCol, 7, avgCol, "Điểm trung bình", "FFE5E7EB"); label(6, missCol, 7, missCol, "Đã có điểm", "FFE5E7EB"); label(6, stCol, 7, stCol, "Trạng thái", "FFE5E7EB");
  ws.getRow(7).height = 30;

  const shown = rows.filter((r) => !status || (status === "complete") === (r.server.size === GRADE_COLS));
  const dec = gradeDec();
  shown.forEach((row, i) => {
    const r = 8 + i;
    const range = `${colLetter(first)}${r}:${colLetter(last)}${r}`;
    const stat = gradeStat(row.server);
    const cells = [i + 1, row.s.code, fullName(row.s)];
    cells.forEach((v, k) => { ws.getCell(r, k + 1).value = v; });
    for (let c = 1; c <= GRADE_COLS; c++) {
      const v = blank ? undefined : row.server.get(c);
      if (v !== undefined) ws.getCell(r, first + c - 1).value = v;
    }
    const n = blank ? 0 : stat.n;
    ws.getCell(r, avgCol).value = { formula: `IF(COUNT(${range})=0,"",AVERAGE(${range}))`, result: n ? (blank ? "" : stat.cents / n / 100) : "" };
    ws.getCell(r, missCol).value = { formula: `COUNT(${range})&"/${GRADE_COLS}"`, result: `${n}/${GRADE_COLS}` };
    ws.getCell(r, stCol).value = { formula: `IF(COUNT(${range})=0,"Chưa có điểm",IF(COUNT(${range})=${GRADE_COLS},"Đã đủ điểm","Chưa hoàn thành"))`, result: gradeStatus(n) };
    for (let c = 1; c <= total; c++) {
      const cell = ws.getCell(r, c);
      cell.border = border; cell.font = font(c === 3 || c === avgCol);
      cell.alignment = c === 3 ? { vertical: "middle", horizontal: "left", indent: 1 } : mid;
    }
    ws.getCell(r, avgCol).numFmt = dec === 1 ? "0.0" : "0.00";
    for (let c = first; c <= last; c++) ws.getCell(r, c).numFmt = "General";
  });
  ws.views = [{ state: "frozen", xSplit: 3, ySplit: 7 }];
  ws.autoFilter = { from: { row: 7, column: 1 }, to: { row: 7 + Math.max(shown.length, 1), column: total } };
}

async function exportGrades(all, blank = false) {
  if (typeof ExcelJS === "undefined") return popup("Chưa tải được thư viện Excel, hãy kiểm tra mạng rồi tải lại trang", "red");
  if (!gSheet) return;
  if (gPending || gFailed.size || gBad.size) return popup("Còn điểm chưa lưu xong, hãy đợi hoặc sửa ô sai rồi xuất lại", "orange");
  const targets = all ? gSheets.filter((s) => s.school_year === gSheet.school_year) : [gSheet];
  const status = blank ? "" : $("grade-export-filter").value;
  const book = new ExcelJS.Workbook();
  const used = new Set();
  for (const sheet of targets) {
    const rows = sheet.id === gSheet.id ? gRows : await fetchGradeRows(sheet);
    writeGradeSheet(book, sheet, sortGradeRows([...rows], "code"), status, blank, used);
  }
  const buffer = await book.xlsx.writeBuffer();
  const part = all ? "TOAN_BO" : "LOP_" + gradeSlug(gSheet.class_name);
  const link = el("a");
  link.href = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  link.download = `${blank ? "MAU_NHAP_DIEM" : "BANG_DIEM_GIAO_LY"}_${part}_${gSheet.school_year}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
$("grade-export").addEventListener("click", () => exportGrades(false));
$("grade-export-all").addEventListener("click", () => exportGrades(true));
$("grade-template").addEventListener("click", () => exportGrades(false, true));

// ---- Nhập điểm từ Excel: xem trước, chỉ ghi khi xác nhận, ô trống không xóa điểm đang có ----
$("grade-import-file").addEventListener("change", async (e) => {
  const input = e.target;
  const file = input.files[0];
  if (!file) return;
  $("grade-import-errors").replaceChildren();
  input.disabled = true;
  try {
    if (typeof XLSX === "undefined") throw new Error("Chưa tải được thư viện Excel");
    if (!gSheet) throw new Error("Hãy chọn bảng điểm trước");
    if (gradeLocked()) throw new Error("Bảng điểm đã khóa, Admin cần mở khóa trước");
    if (gPending || gFailed.size) throw new Error("Còn điểm chưa lưu xong, hãy đợi rồi nhập lại");
    const book = XLSX.read(await file.arrayBuffer(), { raw: true });
    const data = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, blankrows: false, raw: true });
    const headAt = data.findIndex((row) => row.some((v) => same(v) === same("Mã HS")));
    if (headAt === -1) throw new Error('Không thấy cột "Mã HS". Hãy dùng file xuất từ web hoặc "Tải file mẫu nhập điểm".');
    const head = data[headAt].map(same);
    const codeCol = head.indexOf(same("Mã HS"));
    // cột điểm: dòng tiêu đề dưới cùng ghi "1".."30","KTTX 1".."CK" (hoặc "Bài 1")
    const named = data[headAt + 1] ? data[headAt + 1].map(same) : [];
    const scoreCols = [];
    for (let c = 1; c <= GRADE_COLS; c++) {
      const want = [same(gradeLabel(c)), same(gradeLabel(c).replace("Bài ", ""))];
      let at = head.findIndex((h, i) => want.includes(h) && i > codeCol);
      if (at === -1) at = named.findIndex((h, i) => want.includes(h) && i > codeCol);
      scoreCols[c] = at;
    }
    const missingCols = scoreCols.map((v, c) => (v === -1 ? gradeLabel(c) : null)).filter(Boolean);
    if (missingCols.length) throw new Error("Thiếu cột điểm: " + missingCols.slice(0, 5).join(", ") + (missingCols.length > 5 ? "…" : ""));
    const dataStart = named.some((h) => scoreCols.slice(1).includes(named.indexOf(h)) && h) && scoreCols.every((c, i) => i === 0 || c >= 0) && !head.includes(same("Bài 1")) ? headAt + 2 : headAt + 1;

    const byCode = new Map(gRows.map((r) => [r.s.code.toUpperCase(), r]));
    const errors = [], plan = [], seen = new Set();
    let same_ = 0;
    data.slice(dataStart).forEach((line, i) => {
      const code = clean(line[codeCol]).toUpperCase();
      if (!code) return;
      const at = `Dòng ${dataStart + i + 1} (${code})`;
      const row = byCode.get(code);
      if (!row) { errors.push(`${at}: không có trong bảng điểm này`); return; }
      if (seen.has(code)) { errors.push(`${at}: mã bị trùng trong file`); return; }
      seen.add(code);
      for (let c = 1; c <= GRADE_COLS; c++) {
        const raw = line[scoreCols[c]];
        if (raw === undefined || clean(raw) === "") continue;
        const parsed = parseScore(typeof raw === "number" ? String(raw) : raw);
        if (parsed.error) { errors.push(`${at}, ${gradeLabel(c)}: "${raw}" sai. ${parsed.error}`); continue; }
        if (row.cur.get(c) === parsed.value) same_++;
        else plan.push({ row, c, value: parsed.value });
      }
    });
    if (errors.length) {
      $("grade-import-errors").replaceChildren(...errors.slice(0, 50).map((t) => el("li", t)));
      return popup(`File có ${errors.length} lỗi nên chưa nhập gì cả. Sửa file rồi chọn lại.`, "red");
    }
    const over = plan.filter((p) => p.row.cur.has(p.c)).length;
    if (!plan.length) return popup("Không có gì thay đổi so với bảng điểm hiện tại", "orange");
    if (!confirm(`Nhập từ file:\n- ${plan.length - over} ô điểm mới\n- ${over} ô đã có điểm sẽ bị ghi đè\n- ${same_} ô giống hệt, bỏ qua\nÔ trống trong file không xóa điểm. Tiếp tục?`)) return;

    await applyGradePlan(plan);
    await loadGrade();
    popup(`Đã nhập ${plan.length} ô điểm`, "green");
  } catch (error) {
    popup("Không nhập được: " + error.message, "red");
  } finally {
    input.value = "";
    input.disabled = false;
  }
});

async function openGrades() {
  await loadStudents();
  const classes = [...new Set(students.filter((s) => s.active && s.class_name).map((s) => s.class_name))].sort((a, b) => a.localeCompare(b, "vi"));
  $("grade-class").replaceChildren(...classes.map((c) => { const o = el("option", c); o.value = c; return o; }));
  if (!$("grade-year").value) $("grade-year").value = gradeYearDefault();
  await loadGradeSheets();
}

// ===== Đổi mật khẩu =====
$("password-btn").addEventListener("click", () => $("password-dialog").showModal());
$("password-close").addEventListener("click", () => $("password-dialog").close());
$("password-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  // dùng alert vì bảng thông báo nổi bị hộp thoại che mất
  if ($("pass1").value !== $("pass2").value) return alert("Hai lần nhập không giống nhau");
  const { error } = await db.auth.updateUser({ password: $("pass1").value });
  if (error) return alert("Chưa đổi được: " + error.message);
  e.target.reset();
  $("password-dialog").close();
  popup("Đã đổi mật khẩu", "green");
});

// ===== Quản lý ngày nghỉ =====
// Ngày nghỉ toàn bộ: không điểm danh, không tạo buổi, không tính vắng, không vào mẫu số chuyên cần.
// Lịch sử điểm danh đã có KHÔNG bao giờ bị tự xóa.
let holidayEditing = null;
let holidaySetting = false; // Admin cho phép Editor quản lý ngày nghỉ
const canHoliday = () => role === "admin" || (role === "editor" && holidaySetting);

async function loadHolidaySetting() {
  const rows = await run(db.from("app_settings").select("*").eq("key", "editors_manage_holidays")).catch(() => []);
  holidaySetting = rows[0]?.value === "true";
}

function holidayRange(h) {
  return h.start_date === h.end_date ? showDate(h.start_date) : `${showDate(h.start_date)} → ${showDate(h.end_date)}`;
}

async function openHolidays() {
  await loadHolidaySetting();
  await loadHolidays();
  const years = [...new Set([new Date().getFullYear(), ...holidays.flatMap((h) => [+h.start_date.slice(0, 4), +h.end_date.slice(0, 4)])])].sort();
  const keep = $("holiday-year").value || String(new Date().getFullYear());
  $("holiday-year").replaceChildren(...years.map((y) => new Option(y, y)));
  $("holiday-year").value = years.includes(+keep) ? keep : String(new Date().getFullYear());
  $("holiday-form").hidden = !canHoliday();
  $("holiday-setting-box").hidden = role !== "admin";
  $("holiday-setting").checked = holidaySetting;
  $("holiday-readonly").hidden = canHoliday();
  renderHolidays();
}

function renderHolidays() {
  const q = plain($("holiday-search").value);
  const st = $("holiday-filter").value;
  const year = $("holiday-year").value;
  const list = holidays.filter((h) =>
    (!q || plain(h.title + " " + (h.reason ?? "")).includes(q)) &&
    (st === "all" || (st === "on") === h.active) &&
    h.start_date.slice(0, 4) <= year && h.end_date.slice(0, 4) >= year);
  $("holiday-list").replaceChildren(...list.map((h) => {
    const li = el("li");
    const info = el("span", h.title);
    info.append(el("small", `${holidayRange(h)} · ${h.reason || "không ghi lý do"} · tạo bởi ${h.created_email || "?"} lúc ${new Date(h.created_at).toLocaleString("vi-VN")}`));
    const tag = el("b", h.active ? "Đang áp dụng" : "Đã tắt", h.active ? "tag absent" : "tag");
    li.append(info, tag);
    if (canHoliday()) {
      const edit = el("button", "Sửa", "ghost");
      edit.onclick = () => startHolidayEdit(h);
      li.append(edit);
    }
    return li;
  }));
  if (!list.length) $("holiday-list").append(el("li", "Chưa có ngày nghỉ nào trong bộ lọc này."));
  renderHolidayCalendar(+year);
}

function renderHolidayCalendar(year) {
  const names = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
  const box = $("holiday-calendar");
  box.replaceChildren();
  for (let month = 0; month < 12; month++) {
    const wrap = el("div", "", "cal-month");
    wrap.append(el("h4", `Tháng ${month + 1}`));
    const grid = el("div", "", "cal-grid");
    names.forEach((n) => grid.append(el("span", n, "cal-head")));
    const first = (new Date(year, month, 1).getDay() + 6) % 7;
    for (let i = 0; i < first; i++) grid.append(el("span", ""));
    const days = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= days; d++) {
      const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const h = holidayOn(iso);
      const cell = el("span", String(d), h ? "cal-day cal-off" : "cal-day");
      if (h) cell.title = h.title;
      grid.append(cell);
    }
    wrap.append(grid);
    box.append(wrap);
  }
}

function startHolidayEdit(h) {
  holidayEditing = h;
  $("holiday-start").value = h.start_date;
  $("holiday-end").value = h.end_date;
  $("holiday-title").value = h.title;
  $("holiday-reason").value = h.reason ?? "";
  $("holiday-active").checked = h.active;
  $("holiday-save").textContent = "Lưu thay đổi";
  $("holiday-delete").hidden = false;
  $("holiday-cancel").hidden = false;
  $("holiday-form").scrollIntoView({ behavior: "smooth" });
}

function resetHolidayForm() {
  holidayEditing = null;
  ["holiday-start", "holiday-end", "holiday-title", "holiday-reason"].forEach((id) => ($(id).value = ""));
  $("holiday-active").checked = true;
  $("holiday-save").textContent = "Thêm ngày nghỉ";
  $("holiday-delete").hidden = true;
  $("holiday-cancel").hidden = true;
}

["holiday-search", "holiday-filter", "holiday-year"].forEach((id) => $(id).addEventListener("input", renderHolidays));
$("holiday-cancel").addEventListener("click", resetHolidayForm);
$("holiday-setting").addEventListener("change", async (e) => {
  try {
    await run(db.rpc("set_app_setting", { p_key: "editors_manage_holidays", p_value: String(e.target.checked) }));
    holidaySetting = e.target.checked;
    popup(holidaySetting ? "Đã cho phép Editor quản lý ngày nghỉ" : "Đã thu hồi quyền quản lý ngày nghỉ của Editor", "green");
  } catch { e.target.checked = holidaySetting; }
});

$("holiday-save").addEventListener("click", async () => {
  const start = $("holiday-start").value, end = $("holiday-end").value || start;
  const title = clean($("holiday-title").value);
  if (!start) return popup("Chọn ngày bắt đầu", "orange");
  if (end < start) return popup("Ngày kết thúc phải sau hoặc bằng ngày bắt đầu", "orange");
  if (!title) return popup("Nhập tên kỳ nghỉ (ví dụ: Nghỉ Tết)", "orange");
  const active = $("holiday-active").checked;
  // Cảnh báo: buổi đã có trong khoảng ngày này, và buổi nào đã có điểm danh
  let note = "";
  if (active) {
    const inRange = masses.filter((m) => m.mass_date >= start && m.mass_date <= end);
    if (inRange.length) {
      const lines = [];
      for (const m of inRange) {
        const { count } = await db.from("attendance").select("*", { count: "exact", head: true }).eq("mass_id", m.id);
        lines.push(`- ${showDate(m.mass_date)} · ${m.title}: ${count ?? "?"} lượt điểm danh`);
      }
      note = `\nCó ${inRange.length} buổi đã tạo trong khoảng này:\n${lines.join("\n")}\nCác buổi này sẽ KHÔNG tính vào thống kê/vắng. Điểm danh đã có được GIỮ NGUYÊN (không tự xóa).`;
    }
  }
  if (!confirm(`${holidayEditing ? "Lưu thay đổi" : "Thêm"} ngày nghỉ "${title}" (${start === end ? showDate(start) : showDate(start) + " → " + showDate(end)})?${note}`)) return;
  const row = { start_date: start, end_date: end, title, reason: clean($("holiday-reason").value), active };
  await run(holidayEditing ? db.from("holidays").update(row).eq("id", holidayEditing.id) : db.from("holidays").insert(row));
  popup("Đã lưu ngày nghỉ", "green");
  resetHolidayForm();
  await loadHolidays();
  await loadMasses(massId());
  renderHolidays();
});

$("holiday-delete").addEventListener("click", async () => {
  const h = holidayEditing;
  if (!h || !confirm(`Xóa kỳ nghỉ "${h.title}"?\nCác buổi trong khoảng này sẽ được tính lại như bình thường. Điểm danh không bị ảnh hưởng.`)) return;
  await run(db.from("holidays").delete().eq("id", h.id));
  popup("Đã xóa kỳ nghỉ", "green");
  resetHolidayForm();
  await loadHolidays();
  await loadMasses(massId());
  renderHolidays();
});

// ===== 6. Chuyển tab =====
let navPop = false, navFirst = true; // navPop: đang quay lại bằng nút Back của trình duyệt
document.querySelectorAll("[data-tab]").forEach((button) => {
  button.addEventListener("click", async () => {
    const tab = button.dataset.tab;
    document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b === button));
    document.querySelectorAll("[data-go]").forEach((b) => b.classList.toggle("active", b.dataset.go === tab));
    $("page-title").textContent = button.querySelector("span").textContent;
    $("crumb").textContent = (button.closest(".nav-group")?.querySelector(".nav-title")?.textContent || "") + " ›";
    document.querySelectorAll("#sidebar [data-tab]").forEach((b) => (b === button ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
    if (!navPop && location.hash !== "#" + tab) history[navFirst ? "replaceState" : "pushState"]({ tab }, "", "#" + tab);
    navFirst = false;
    openMenu(false);
    document.body.classList.toggle("on-dash", tab === "dashboard");
    ["dashboard", "scan", "list", "students", "grades", "stats", "holidays", "accounts"].forEach((name) => ($("tab-" + name).hidden = name !== tab));
    $("mass-box").hidden = tab !== "scan" && tab !== "list";
    if (tab !== "scan") await stopCamera();
    if (tab === "dashboard") await loadDashboard();
    if (tab === "list") { await loadStudents(); await loadAttendance(); }
    if (tab === "accounts") { await loadAccounts(); await loadAudit().catch(() => {}); }
    if (tab === "stats") { await loadMasses(massId()); await loadStats(); }
    if (tab === "grades") await openGrades();
    if (tab === "holidays") await openHolidays();
  });
});

// ===== 6b. Tổng quan (v16): chỉ ĐỌC dữ liệu có sẵn, không ghi gì vào database =====
let dashRun = 0;
const SVGNS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(SVGNS, tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (text !== undefined) node.textContent = text;
  return node;
}
const emptyBox = (text) => el("p", text, "empty");
const shortDay = (iso) => iso.slice(8, 10) + "/" + iso.slice(5, 7);

// Biểu đồ cột: items = [{ label, value, total }]; cột đậm = có mặt, nền nhạt = số em phải tham dự
function drawBars(box, items) {
  if (!items.length) return box.replaceChildren(emptyBox("Chưa có dữ liệu để vẽ."));
  const W = 360, H = 170, top = 18, bottom = 30, gap = 8;
  const bw = Math.min(40, (W - gap * (items.length + 1)) / items.length);
  const max = Math.max(1, ...items.map((i) => Math.max(i.value, i.total || 0)));
  const sv = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Biểu đồ cột" });
  const x0 = (W - items.length * bw - (items.length - 1) * gap) / 2;
  items.forEach((it, i) => {
    const x = x0 + i * (bw + gap);
    const h = (n) => ((H - top - bottom) * n) / max;
    if (it.total) sv.append(svgEl("rect", { x, y: H - bottom - h(it.total), width: bw, height: h(it.total), rx: 5, fill: "#e1e7f2" }));
    sv.append(svgEl("rect", { x, y: H - bottom - h(it.value), width: bw, height: Math.max(h(it.value), it.value ? 2 : 0), rx: 5, fill: "#1f3a68" }));
    if (items.length <= 16) sv.append(svgEl("text", { x: x + bw / 2, y: H - bottom - h(Math.max(it.value, it.total || 0)) - 5, "text-anchor": "middle", "font-weight": "600" }, String(it.value)));
    if (i % Math.ceil(items.length / 8) === 0) sv.append(svgEl("text", { x: x + bw / 2, y: H - 12, "text-anchor": "middle" }, it.label));
  });
  sv.append(svgEl("line", { x1: 0, x2: W, y1: H - bottom, y2: H - bottom, stroke: "#d3d9e5" }));
  box.replaceChildren(sv);
}

function drawDonut(box, present, absent, rateText) {
  const total = present + absent;
  if (!total) return box.replaceChildren(emptyBox("Chưa có buổi nào đã diễn ra."));
  const pct = (present / total) * 100;
  const sv = svgEl("svg", { viewBox: "0 0 40 40", role: "img", "aria-label": `Có mặt ${present}, vắng ${absent}` });
  sv.append(svgEl("circle", { cx: 20, cy: 20, r: 15.9155, fill: "none", stroke: "#e1e7f2", "stroke-width": 6 }));
  sv.append(svgEl("circle", { cx: 20, cy: 20, r: 15.9155, fill: "none", stroke: "#1e7d4f", "stroke-width": 6, "stroke-dasharray": `${pct} ${100 - pct}`, "stroke-dashoffset": 25 }));
  const mid = svgEl("text", { x: 20, y: 22, "text-anchor": "middle", "font-size": 7, "font-weight": "700", fill: "#1f3a68" }, rateText);
  mid.style.fill = "#1f3a68"; mid.style.fontSize = "7px";
  sv.append(mid);
  const legend = el("div", "", "legend");
  [["#1e7d4f", `Có mặt: ${present}`], ["#e1e7f2", `Vắng: ${absent}`]].forEach(([color, text]) => {
    const row = el("span", text);
    const dot = document.createElement("i"); dot.style.background = color;
    row.prepend(dot);
    legend.append(row);
  });
  box.replaceChildren(sv, legend);
}

function drawHBars(box, items) {
  if (!items.length) return box.replaceChildren(emptyBox("Chưa có dữ liệu."));
  box.replaceChildren(...items.map((it) => {
    const row = el("div", "", "hbar");
    const track = el("div", "", "track"), fill = el("div", "", "fill");
    fill.style.width = it.pct + "%";
    track.append(fill);
    row.append(el("span", it.label), track, el("b", it.pct + "%"));
    return row;
  }));
}

function statCard(label, value, note) {
  const box = el("div", "", "stat");
  box.append(el("small", label), el("b", String(value)));
  if (note) box.append(el("em", note));
  return box;
}

async function loadDashboard(silent = false) {
  try {
    await loadDashboardInner(silent);
    $("dash-updated").textContent = "Cập nhật lúc " + new Date().toLocaleTimeString("vi-VN");
  } catch (error) {
    const box = el("div", "", "empty error-box");
    box.append(el("p", navigator.onLine === false
      ? "Mất kết nối mạng. Kiểm tra Wi-Fi hoặc 4G rồi bấm Thử lại."
      : "Chưa tải được số liệu từ máy chủ. Bấm Thử lại. Nếu vẫn lỗi, đợi vài phút hoặc báo Admin."));
    const retry = el("button", "Thử lại");
    retry.type = "button";
    retry.addEventListener("click", () => loadDashboard());
    box.append(retry);
    $("dash-stats").replaceChildren(box);
  }
}

// Rút gọn danh sách: chỉ hiện `limit` dòng đầu, còn lại bấm "Xem thêm"
function fillList(ul, items, limit, empty) {
  if (!items.length) return ul.replaceChildren(empty);
  const lis = items.map((li, i) => { if (i >= limit) li.hidden = true; return li; });
  if (items.length > limit) {
    const more = el("li", "", "more-row"), btn = el("button", `Xem thêm (${items.length - limit})`, "ghost");
    btn.type = "button";
    btn.addEventListener("click", () => { lis.forEach((li) => (li.hidden = false)); more.remove(); });
    more.append(btn);
    lis.push(more);
  }
  ul.replaceChildren(...lis);
}
const weekdayDate = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("vi-VN", { weekday: "long", day: "numeric", month: "numeric", year: "numeric" });

// Trạng thái rỗng gọn: biểu tượng đơn giản + câu ngắn + gợi ý bước tiếp theo (không dùng hình minh họa lớn)
const EMPTY_ICONS = {
  scan: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M4 12h16",
  chart: "M4 20V10M10 20V4M16 20v-8M22 20H2",
  check: "M5 12l4 4 10-10",
  calendar: "M4 6h16v14H4zM4 10h16M9 3v4M15 3v4",
  log: "M6 4h12v16H6zM9 9h6M9 13h6",
};
function emptyState(icon, text, hint, tag = "li") {
  const box = el(tag, "", "empty-state");
  const sv = svgEl("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
  sv.append(svgEl("path", { d: EMPTY_ICONS[icon] }));
  const body = el("span");
  body.append(el("b", text));
  if (hint) body.append(el("small", hint));
  box.append(sv, body);
  return box;
}

// Biểu đồ xu hướng: đường = tỷ lệ có mặt (%) của từng buổi. Navy = Thánh lễ, xanh ngọc = Giáo lý.
// Chấm đặc = buổi đã kết thúc; chấm rỗng = buổi chưa kết thúc (tỷ lệ tạm tính). Mỗi chấm có chú thích, bấm hoặc Enter để chọn buổi.
const KIND_COLOR = { "Lễ": "#1f3a68", "Học": "#12a073" };
function drawTrend(box, items, onPick, selId) {
  const W = 520, H = 230, top = 20, bottom = 34, left = 40, right = 14;
  const n = items.length, slot = (W - left - right) / n;
  const sv = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Xu hướng tỷ lệ có mặt theo từng buổi" });
  const defs = svgEl("defs");
  Object.entries(KIND_COLOR).forEach(([k, c]) => {
    const g = svgEl("linearGradient", { id: "tg-" + (k === "Lễ" ? "tl" : "gl"), x1: "0", y1: "0", x2: "0", y2: "1" });
    g.append(svgEl("stop", { offset: "0%", "stop-color": c, "stop-opacity": "0.12" }), svgEl("stop", { offset: "100%", "stop-color": c, "stop-opacity": "0" }));
    defs.append(g);
  });
  sv.append(defs);
  const y = (pct) => H - bottom - ((H - top - bottom) * pct) / 100;
  const x = (i) => left + (i + 0.5) * slot;
  [0, 25, 50, 75, 100].forEach((v) => {
    sv.append(svgEl("line", { x1: left, x2: W - right, y1: y(v), y2: y(v), stroke: v ? "#e4e8f0" : "#cdd5e3", "stroke-dasharray": v ? "3 4" : "" }), svgEl("text", { x: left - 8, y: y(v) + 4, "text-anchor": "end" }, v + "%"));
  });
  const pts = items.map((it, i) => ({ it, i, pct: it.total ? Math.round((it.value / it.total) * 100) : null }));
  ["Lễ", "Học"].forEach((k) => {
    const mine = pts.filter((p) => p.it.kind === k && p.pct !== null);
    if (mine.length >= 2) {
      const d = mine.map((p, j) => `${j ? "L" : "M"}${x(p.i)},${y(p.pct)}`).join(" ");
      sv.append(svgEl("path", { d: `${d} L${x(mine[mine.length - 1].i)},${y(0)} L${x(mine[0].i)},${y(0)} Z`, fill: `url(#tg-${k === "Lễ" ? "tl" : "gl"})` }));
      sv.append(svgEl("path", { d, fill: "none", stroke: KIND_COLOR[k], "stroke-width": 2.5, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    }
  });
  const step = Math.ceil(n / 8);
  pts.forEach(({ it, i, pct }) => {
    const g = svgEl("g", { tabindex: "0", role: "button", "aria-label": it.tip, style: "cursor:pointer" });
    g.append(svgEl("title", {}, it.tip));
    g.append(svgEl("rect", { x: x(i) - slot / 2, y: top, width: slot, height: H - top - bottom, fill: "transparent" }));
    if (pct !== null) {
      const color = KIND_COLOR[it.kind] || KIND_COLOR["Lễ"];
      if (it.id === selId) g.append(svgEl("circle", { cx: x(i), cy: y(pct), r: 9, fill: "none", stroke: color, "stroke-opacity": 0.35, "stroke-width": 3 }));
      g.append(svgEl("circle", { cx: x(i), cy: y(pct), r: 5, fill: it.closed ? color : "white", stroke: color, "stroke-width": 2.5 }));
      if (n <= 10) g.append(svgEl("text", { x: x(i), y: it.kind === "Học" ? y(pct) + 20 : y(pct) - 11, "text-anchor": "middle", "font-weight": "600", fill: color, class: "pt-label" }, pct + "%")); // Giáo lý ghi % dưới chấm để không đè nhãn Thánh lễ
    }
    if (i % step === 0 || i === n - 1 && step === 1) g.append(svgEl("text", { x: x(i), y: H - 12, "text-anchor": "middle" }, it.label));
    g.addEventListener("click", () => onPick(it.id));
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(it.id); } });
    sv.append(g);
  });
  box.replaceChildren(sv);
  const legend = $("dash-legend");
  const mk = (color, text, hollow) => { const sp = el("span", text), dot = document.createElement("i"); dot.style.background = hollow ? "white" : color; dot.style.border = "2px solid " + color; sp.prepend(dot); return sp; };
  legend.replaceChildren(mk(KIND_COLOR["Lễ"], "Thánh lễ"), mk(KIND_COLOR["Học"], "Giáo lý"), mk("#68748a", "Chấm rỗng: buổi chưa kết thúc", true));
}

// ----- Lịch buổi sinh hoạt (dữ liệu buổi thật; bấm ngày để chọn buổi) -----
let calMonth = "", calTouched = false, calDay = "";
const monthShift = (ym, d) => { const t = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + d, 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}`; };
function renderCal() {
  if (!calMonth) calMonth = today().slice(0, 7);
  const y = Number(calMonth.slice(0, 4)), m = Number(calMonth.slice(5, 7));
  $("cal-title").textContent = `Tháng ${m}/${y}`;
  const selected = masses.find((x) => x.id === massId());
  const first = new Date(y, m - 1, 1), lead = (first.getDay() + 6) % 7; // tuần bắt đầu từ Thứ Hai
  const cells = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((d) => el("span", d, "mcal-wd"));
  const now = today();
  for (let i = 0; i < 42; i++) {
    const d = new Date(y, m - 1, 1 - lead + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const day = masses.filter((x) => x.mass_date === iso);
    const hol = typeof holidayOn === "function" ? holidayOn(iso) : null;
    const b = el("button", "", "mcal-day" + (iso.slice(0, 7) !== calMonth ? " out" : "") + (iso === now ? " today" : "") + (selected && selected.mass_date === iso ? " sel" : "") + (hol ? " hol" : "") + (day.length ? " has" : ""));
    b.type = "button";
    b.append(el("b", String(d.getDate())));
    if (day.length) {
      const dots = el("span", "", "dots");
      day.slice(0, 3).forEach((x) => { const dot = document.createElement("i"); dot.className = kindOf(x) === "Lễ" ? "d-l" : "d-h"; dots.append(dot); });
      b.append(dots);
    }
    b.setAttribute("aria-label", `${showDate(iso)}${day.length ? ": " + day.map((x) => `${x.title} (${kindOf(x) === "Lễ" ? "Thánh lễ" : "Giáo lý"})`).join(", ") : ": không có buổi"}${hol ? " · ngày nghỉ" : ""}`);
    b.disabled = !day.length;
    if (day.length) b.addEventListener("click", () => {
      calDay = iso;
      if (day.length === 1) { pickMassFromDashboard(day[0].id); return; }
      renderCalList(day);
    });
    cells.push(b);
  }
  $("dash-cal").replaceChildren(...cells);
  const day = calDay ? masses.filter((x) => x.mass_date === calDay) : [];
  if (day.length > 1 && calDay.slice(0, 7) === calMonth) renderCalList(day); else $("cal-list").replaceChildren();
}
function renderCalList(day) {
  const rows = day.map((x) => {
    const b = el("button", "", "ghost small");
    b.type = "button";
    b.append(el("b", x.title), document.createTextNode(` · ${kindOf(x) === "Lễ" ? "Thánh lễ" : "Giáo lý"}`));
    b.addEventListener("click", () => pickMassFromDashboard(x.id));
    return b;
  });
  $("cal-list").replaceChildren(el("small", `Ngày ${showDate(day[0].mass_date)} có ${day.length} buổi, chọn một buổi:`, "muted"), ...rows);
}
$("cal-prev").addEventListener("click", () => { calMonth = monthShift(calMonth || today().slice(0, 7), -1); calTouched = true; renderCal(); });
$("cal-next").addEventListener("click", () => { calMonth = monthShift(calMonth || today().slice(0, 7), 1); calTouched = true; renderCal(); });
$("cal-today").addEventListener("click", () => { calMonth = today().slice(0, 7); calTouched = true; renderCal(); });
$("quick-add-student").addEventListener("click", () => { document.querySelector('#sidebar [data-tab="students"]').click(); setTimeout(() => $("add-student-btn").click(), 60); });

async function pickMassFromDashboard(id) {
  $("mass-select").value = String(id);
  $("mass-select").dispatchEvent(new Event("change"));
  await loadDashboard();
}

async function loadDashboardInner(silent) {
  const mine = ++dashRun;
  const hour = new Date().getHours();
  $("dash-hello").textContent = (hour < 11 ? "Chào buổi sáng" : hour < 18 ? "Chào buổi chiều" : "Chào buổi tối") + ", " + ROLE_NAMES[role];
  $("dash-sub").textContent = "Giáo xứ Hòa Giang";
  if (!silent) $("dash-stats").replaceChildren(...[0, 1, 2, 3].map(() => el("div", "", "stat skel")));
  if (!(await ensureHolidays())) {
    $("dash-stats").replaceChildren(emptyState("calendar", "Chưa tải được ngày nghỉ", "Chưa tính số liệu để tránh sai. Bấm Thử lại ở thanh cảnh báo phía trên.", "div"));
    return;
  }
  await loadStudents();
  const now = today();
  const active = students.filter((s) => s.active);
  const scope = $("class-filter").value; // Tổng quan không có bộ chọn riêng: dùng buổi và lớp đang chọn ở trang Quét thẻ / Có mặt-Vắng
  const sel = masses.find((m) => m.id === massId());

  const real = masses.filter(countable);
  const started = real.filter((m) => m.mass_date <= now);
  const startedDays = groupDays(started); // một ngày = một buổi sinh hoạt (mới → cũ)
  const period = $("dash-period").value;
  const daysAgo = (n) => { const d = new Date(now); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
  const yearStart = (now.slice(5, 7) >= "09" ? now.slice(0, 4) : String(Number(now.slice(0, 4)) - 1)) + "-09-01"; // năm học bắt đầu từ 1/9
  const recentDays = (period[0] === "n" ? startedDays.slice(0, Number(period.slice(1)))
    : period === "y" ? startedDays.filter((d) => d.date >= yearStart)
    : startedDays.filter((d) => d.date >= daysAgo(Number(period.slice(1))))).slice(0, 60);
  const recentMasses = recentDays.flatMap((d) => d.masses);
  // Ngày của lượt đang chọn, và ngày đã hoàn tất ngay trước đó để so sánh
  const selDay = sel ? groupDays(masses.filter((m) => m.mass_date === sel.mass_date))[0] : null;
  const prevDay = sel ? groupDays(real.filter((m) => m.mass_date < sel.mass_date)).find((d) => d.closed) || null : null;
  const ids = [...new Set([...recentMasses, ...(selDay ? selDay.masses : []), ...(prevDay ? prevDay.masses : [])].map((m) => m.id))];
  const rows = ids.length ? await fetchAll(() => db.from("attendance").select("student_id, mass_id, scanned_at, scanned_by").in("mass_id", ids)) : [];
  if (mine !== dashRun) return;

  const byMass = new Map(ids.map((id) => [id, new Set()]));
  rows.forEach((r) => byMass.get(r.mass_id)?.add(r.student_id));
  const wentKeys = new Set(rows.map((r) => r.mass_id + ":" + r.student_id));
  // Một LƯỢT điểm danh (dùng cho biểu đồ xu hướng và phần chi tiết từng lượt)
  const build = (m, onlyClass) => {
    const eligible = active.filter((s) => isEligible(s, m) && (!onlyClass || s.class_name === onlyClass));
    const went = eligible.filter((s) => byMass.get(m.id).has(s.id));
    return { m, eligible, went, eligSet: new Set(eligible.map((s) => s.id)), wentSet: new Set(went.map((s) => s.id)) };
  };
  // Một NGÀY = một buổi sinh hoạt: went = có mặt ít nhất 1 lượt; full = có mặt đủ mọi lượt; attended = số em tính là đã dự buổi
  const buildDay = (day, onlyClass) => {
    const eligible = active.filter((s) => isEligible(s, { mass_date: day.date }) && (!onlyClass || s.class_name === onlyClass));
    const res = eligible.map((s) => ({ s, r: dayResult(s, day, wentKeys) }));
    const went = res.filter((x) => x.r.present > 0).map((x) => x.s);
    const full = res.filter((x) => x.r.present === x.r.total).map((x) => x.s);
    return {
      day, eligible, went, full, partial: went.length - full.length, attended: PARTIAL_COUNTS_AS_ATTENDED ? went : full,
      eligSet: new Set(eligible.map((s) => s.id)), wentSet: new Set(went.map((s) => s.id)),
    };
  };
  const perDay = recentDays.map((d) => buildDay(d, ""));
  const done = perDay.filter((p) => p.day.closed);
  const perMass = recentMasses.map((m) => build(m, "")).sort((a, b) => a.m.mass_date.localeCompare(b.m.mass_date) || a.m.id - b.m.id).slice(-60);
  const pctOf = (n, d) => (d ? Math.round((n / d) * 100) : 0);

  // ----- Buổi đang chọn: 3 giai đoạn (chưa bắt đầu / đang điểm danh / đã hoàn thành) -----
  const info = $("dash-mass-info");
  let cur = null, phase = "";
  if (!sel) {
    info.replaceChildren(emptyState("scan", "Chưa có buổi sinh hoạt nào", "Hãy tạo buổi ở mục Quét thẻ để bắt đầu điểm danh.", "div"));
    $("dash-stats").replaceChildren();
  } else {
    cur = buildDay(selDay, scope);
    const closed = selDay.closed; // ngày hoàn tất khi mọi lượt trong ngày đã kết thúc
    const multi = selDay.masses.length > 1;
    phase = closed ? "done" : sel.mass_date > now || cur.went.length === 0 ? "notstarted" : "ongoing";
    const PHASE = { done: ["Đã hoàn thành điểm danh", "done"], ongoing: ["Đang điểm danh", "ongoing"], notstarted: [sel.mass_date > now ? "Chưa diễn ra" : "Chưa bắt đầu điểm danh", "notstarted"] }[phase];
    const hol = holidayOn(sel.mass_date);
    const top = el("div", "", "mi-top");
    const left = el("div", "", "mi-left");
    left.append(el("span", PHASE[0], "phase " + PHASE[1]), el("h3", sel.title), el("p", `${weekdayDate(sel.mass_date)} · ${kindOf(sel) === "Lễ" ? "Thánh lễ" : "Giáo lý"} · Phạm vi: ${scope || "tất cả các lớp"}`, "muted"));
    const change = el("button", "Đổi buổi hoặc lớp", "ghost");
    change.type = "button";
    change.addEventListener("click", () => document.querySelector('#sidebar [data-tab="list"]').click());
    top.append(left, change);
    const count = el("div", "", "mi-count");
    const meter = el("div", "", "meter"), fill = el("div", "");
    fill.style.width = pctOf(cur.went.length, cur.eligible.length) + "%";
    meter.append(fill);
    count.append(el("span", multi ? "Có mặt trong ngày" : "Đã điểm danh"), el("b", `${cur.went.length} / ${cur.eligible.length}`), meter);
    info.replaceChildren(top, count);
    if (multi) { // các lượt điểm danh trong ngày vẫn hiện riêng
      const acts = el("p", "", "mi-acts");
      acts.append("Từng lượt điểm danh: ");
      selDay.masses.forEach((m, i) => {
        const b = build(m, scope);
        if (i) acts.append(" · ");
        acts.append(el("span", `${actLabel(selDay, m)} ${b.went.length}/${b.eligible.length}${isClosed(m) ? "" : " (chưa kết thúc)"}`, m.id === sel.id ? "cur" : ""));
      });
      info.append(acts);
    }
    if (hol) info.append(el("p", `Ngày nghỉ "${hol.title}": buổi này không tính vào thống kê.`, "muted"));

    const rate = pctOf(cur.attended.length, cur.eligible.length);
    const absent = cur.eligible.length - cur.went.length; // vắng cả buổi = không có mặt lượt nào trong ngày
    const prev = prevDay && phase === "done" ? buildDay(prevDay, scope) : null;
    const prevRate = prev && prev.eligible.length ? pctOf(prev.attended.length, prev.eligible.length) : null;
    const prevLabel = prevDay ? showDate(prevDay.date).slice(0, 5) : "";
    const ICON = {
      users: "M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M8.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
      ok: "M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M8.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M17 11l2 2 4-4",
      no: "M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M8.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M18 8l5 5M23 8l-5 5",
      wait: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 6v6l4 2",
      pie: "M21.2 15.9A10 10 0 1 1 8 2.8M22 12A10 10 0 0 0 12 2v10z",
    };
    const iconTile = (name, color) => { const i = el("i", "", "stat-ico " + color), sv = svgEl("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }); sv.append(svgEl("path", { d: ICON[name] })); i.append(sv); return i; };
    // diff > 0 là tăng; badIfUp: tăng là xấu (ví dụ số em vắng)
    const delta = (diff, unit, badIfUp) => {
      if (diff === null) return null;
      const good = diff === 0 ? null : (diff > 0) !== !!badIfUp;
      const d = el("span", diff === 0 ? `= bằng buổi trước (${prevLabel})` : `${diff > 0 ? "▲" : "▼"} ${Math.abs(diff)}${unit} so với buổi trước (${prevLabel})`, "delta " + (good === null ? "" : good ? "up" : "down"));
      return d;
    };
    const card = (label, value, note, tab, filter, tone, ico, icoColor, dl) => {
      const b = el("button", "", "stat " + (tone || ""));
      b.type = "button";
      b.append(iconTile(ico, icoColor), el("small", label), el("b", String(value)), el("em", note));
      if (dl) b.append(dl);
      b.addEventListener("click", () => {
        document.querySelector(`#sidebar [data-tab="${tab}"]`).click();
        if (filter) setTimeout(() => document.querySelector(`[data-filter="${filter}"]`)?.click(), 80);
      });
      return b;
    };
    const rateTone = phase === "done" && cur.eligible.length ? (rate >= 80 ? "good" : rate >= 60 ? "warn" : "bad") : "";
    const rateCard = el("div", "", "stat " + rateTone);
    rateCard.append(iconTile("pie", rateTone === "bad" ? "red" : rateTone === "warn" ? "orange" : "violet"), el("small", phase === "done" ? "Tỷ lệ chuyên cần" : "Tỷ lệ tạm tính"), el("b", phase === "notstarted" || !cur.eligible.length ? "—" : rate + "%"));
    const rmeter = el("div", "", "meter"), rfill = el("div", "");
    rfill.style.width = (phase === "notstarted" ? 0 : rate) + "%";
    rmeter.append(rfill);
    rateCard.append(rmeter, el("em", phase === "done" ? `${cur.attended.length} trên ${cur.eligible.length} em` : phase === "ongoing" ? "Buổi chưa kết thúc, chưa phải kết quả cuối" : "Chưa bắt đầu điểm danh"));
    const rd = delta(prevRate === null ? null : rate - prevRate, " điểm %");
    if (rd) rateCard.append(rd);
    const prevAbsent = prev ? prev.eligible.length - prev.went.length : null;
    $("dash-stats").replaceChildren(
      card("Tổng số học sinh", cur.eligible.length, scope ? `Lớp ${scope}` : `${active.length} em đang sinh hoạt`, "students", "", "", "users", "blue"),
      card("Có mặt", cur.went.length, multi && cur.went.length ? (phase === "done" ? `Đủ ${cur.full.length} · một phần ${cur.partial}` : "Đã quét ít nhất 1 lượt trong ngày") : cur.went.length ? "Bấm để xem danh sách" : "Chưa có lượt quét nào", "list", "present", cur.went.length ? "good" : "", "ok", "green", delta(prev ? cur.went.length - prev.went.length : null, " em")),
      card(phase === "done" ? (multi ? "Vắng cả buổi" : "Vắng mặt") : "Chưa quét", absent, phase === "done" ? (multi ? "Vắng mọi lượt. Bấm để xem từng lượt" : "Bấm để xem danh sách") : "Chưa tính là vắng khi buổi chưa kết thúc", "list", "absent", phase === "done" && absent ? "bad" : "", phase === "done" ? "no" : "wait", phase === "done" && absent ? "red" : "slate", phase === "done" ? delta(prevAbsent === null ? null : absent - prevAbsent, " em", true) : null),
      rateCard,
    );
  }

  // ----- Lớp cần chú ý: tách rõ "buổi đang chọn" (chưa / đang / đã điểm danh) và chuyên cần các buổi đã kết thúc -----
  const classNames = [...new Set(active.map((s) => s.class_name).filter(Boolean))];
  const classRows = classNames.map((name) => {
    let e = 0, w = 0;
    done.forEach((p) => { e += p.eligible.filter((s) => s.class_name === name).length; w += p.attended.filter((s) => s.class_name === name).length; });
    const ce = cur ? cur.eligible.filter((s) => s.class_name === name).length : 0;
    const cw = cur ? cur.went.filter((s) => s.class_name === name).length : 0;
    return { name, e, w, pct: pctOf(w, e), ce, cw };
  }).sort((a, b) => (a.e ? 0 : 1) - (b.e ? 0 : 1) || a.pct - b.pct || a.name.localeCompare(b.name, "vi", { numeric: true }));
  $("dash-class-note").textContent = done.length ? `Chuyên cần trong ${done.length} buổi đã kết thúc. Lớp thấp nhất ở trên.` : "Chưa có buổi nào kết thúc trong khoảng thời gian này.";
  const goClass = (name) => { $("class-filter").value = name; $("class-filter").dispatchEvent(new Event("change")); document.querySelector('#sidebar [data-tab="list"]').click(); };
  fillList($("dash-class"), classRows.map((r) => {
    const li = el("li", "", "class-row " + (!r.e ? "" : r.pct < 60 ? "low" : r.pct < 80 ? "mid" : "ok"));
    const head = el("div", "", "cr-head");
    head.append(el("b", r.name));
    if (r.e) head.append(el("span", `${r.pct}%`, "pct"), el("small", `${r.w}/${r.e} em-buổi`, "muted"), ...(r.pct < 60 ? [el("span", "Cần chú ý", "tag absent")] : []));
    else head.append(el("span", "Chưa có buổi hoàn thành", "tag"));
    li.append(head);
    if (r.e) { const m = el("div", "", "meter"), f = el("div", ""); f.style.width = r.pct + "%"; m.append(f); li.append(m); }
    if (cur) {
      const state = phase === "done" ? "đã hoàn thành" : r.cw === 0 ? "chưa điểm danh" : "đang điểm danh";
      li.append(el("small", `Buổi đang chọn: ${r.cw}/${r.ce} em · ${state}`, "muted"));
    }
    const view = el("button", "Xem lớp", "ghost small");
    view.type = "button";
    view.addEventListener("click", () => goClass(r.name));
    head.append(view);
    return li;
  }), 4, emptyState("chart", "Chưa có lớp nào đang sinh hoạt", "Thêm học sinh ở mục Học sinh."));
  if (done.length) {
    const worst = classRows.find((r) => r.e);
    if (worst && worst.pct < 60 && sel) info.append(el("p", `Lớp cần chú ý: ${worst.name} (${worst.pct}%)`, "attn"));
  }

  // ----- Lịch buổi sinh hoạt: mặc định hiện tháng của buổi đang chọn -----
  if (!calTouched) calMonth = (sel ? sel.mass_date : now).slice(0, 7);
  renderCal();

  // ----- Xu hướng -----
  const chrono = perMass; // từng LƯỢT điểm danh, cũ → mới
  const hasData = chrono.length >= 2 && chrono.some((p) => p.went.length > 0);
  if (!hasData) {
    $("dash-trend").replaceChildren(emptyState("chart", chrono.length < 2 ? "Chưa đủ buổi để vẽ xu hướng" : "Chưa có lượt điểm danh nào trong các buổi này", chrono.length < 2 ? "Cần ít nhất 2 buổi trong khoảng thời gian đã chọn." : "Biểu đồ sẽ hiện khi có dữ liệu điểm danh.", "div"));
    $("dash-trend-note").textContent = "";
    $("dash-legend").replaceChildren();
  } else {
    drawTrend($("dash-trend"), chrono.map((p) => ({
      id: p.m.id, kind: kindOf(p.m), value: p.went.length, total: p.eligible.length, closed: isClosed(p.m),
      label: shortDay(p.m.mass_date),
      tip: `${showDate(p.m.mass_date)} · ${kindOf(p.m) === "Lễ" ? "Thánh lễ" : "Giáo lý"} · ${p.m.title}: ${p.went.length}/${p.eligible.length} em (${pctOf(p.went.length, p.eligible.length)}%)${isClosed(p.m) ? "" : " · chưa kết thúc"}`,
    })), pickMassFromDashboard, sel ? sel.id : null);
    $("dash-trend-note").textContent = "Mỗi chấm là tỷ lệ có mặt của một lượt điểm danh (Thánh lễ hoặc Giáo lý). Rê chuột để xem chi tiết, bấm vào chấm để chọn lượt đó.";
  }

  // ----- Số buổi theo tháng (nằm trong mục thu gọn) -----
  const months = {};
  new Set(real.map((m) => m.mass_date)).forEach((d) => { const k = d.slice(0, 7); months[k] = (months[k] || 0) + 1; }); // một ngày = một buổi
  const mk = Object.keys(months).sort().slice(-6);
  if (mk.length < 2) $("dash-month").replaceChildren(emptyState("calendar", "Chưa đủ dữ liệu", "Cần buổi sinh hoạt ở ít nhất 2 tháng.", "div"));
  else drawBars($("dash-month"), mk.map((k) => ({ label: k.slice(5) + "/" + k.slice(2, 4), value: months[k] })));

  // ----- Học sinh cần quan tâm: vắng liên tiếp từ 3 buổi đã kết thúc (tiêu chí cố định của hệ thống) -----
  const care = active.map((s) => {
    let streak = 0;
    for (const p of done) {
      if (!p.eligSet.has(s.id)) continue;
      if (p.wentSet.has(s.id)) break;
      streak++;
    }
    return { s, streak };
  }).filter((x) => x.streak >= 3).sort((a, b) => b.streak - a.streak).slice(0, 30);
  $("dash-care-note").textContent = done.length < 3 ? "Cần ít nhất 3 buổi đã kết thúc để xét." : `Vắng liên tiếp từ 3 buổi trở lên · ${care.length} em`;
  fillList($("dash-care"), care.map(({ s, streak }) => {
    const li = el("li", "", "care-row");
    const open = el("button", "", "link-row");
    open.type = "button";
    const who = el("span", fullName(s));
    who.append(el("small", `${s.class_name} · ${s.code}`));
    open.append(who, el("b", `Vắng ${streak} buổi liên tiếp`, "tag absent"));
    open.title = "Mở hồ sơ học sinh";
    open.addEventListener("click", () => openDetail(s));
    li.append(open);
    return li;
  }), 4, done.length < 3
    ? emptyState("check", "Chưa đủ dữ liệu để xét", "Cần ít nhất 3 buổi đã kết thúc.")
    : emptyState("check", "Không có em nào vắng liên tiếp", "Từ 3 buổi trở lên: chưa có trường hợp nào."));

  // ----- Lượt quét gần đây của buổi đang chọn -----
  const byId = new Map(students.map((s) => [s.id, s]));
  const scans = sel ? rows.filter((r) => r.mass_id === sel.id).sort((a, b) => b.scanned_at.localeCompare(a.scanned_at)).slice(0, 20) : [];
  $("dash-scans-note").textContent = sel ? "Của buổi đang chọn." : "";
  fillList($("dash-scans"), scans.map((r) => {
    const nm = byId.has(r.student_id) ? fullName(byId.get(r.student_id)) : "(không rõ)";
    const li = el("li", "", "scan-row"), who = el("span", nm);
    who.append(el("small", `${byId.get(r.student_id)?.class_name || ""} · ${r.scanned_by || ""}`));
    li.append(el("span", (nm.trim().split(/\s+/).pop() || "?").charAt(0).toUpperCase(), "avatar"), who, el("b", new Date(r.scanned_at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }), "time"));
    return li;
  }), 4, emptyState("scan", "Chưa có lượt quét nào", sel ? "Mở Quét thẻ để bắt đầu điểm danh buổi này." : "Hãy chọn hoặc tạo buổi trước."));

  // ----- Buổi sắp tới (chỉ buổi sau hôm nay, xếp theo ngày) -----
  const soon = masses.filter((m) => m.mass_date > now).sort((a, b) => a.mass_date.localeCompare(b.mass_date) || a.id - b.id).slice(0, 12);
  fillList($("dash-upcoming"), soon.map((m) => {
    const li = el("li", "", "up-row"), hol = holidayOn(m.mass_date);
    const box = el("span", "", "datebox");
    box.append(el("b", m.mass_date.slice(8, 10)), el("small", "T" + Number(m.mass_date.slice(5, 7))));
    const who = el("span", "", "up-title");
    who.append(el("b", m.title), el("small", weekdayDate(m.mass_date) + (hol ? " · ngày nghỉ toàn bộ" : "")));
    li.append(box, who, el("span", kindOf(m) === "Lễ" ? "Thánh lễ" : "Giáo lý", "tag kind-" + kindOf(m)));
    return li;
  }), 4, emptyState("calendar", "Chưa có buổi nào sắp tới", "Tạo buổi hoặc nhập lịch năm ở mục Quản lý buổi sinh hoạt."));

  // ----- Thao tác quản trị gần đây (chỉ Admin đọc được audit_log) -----
  if (role === "admin") {
    const audit = await db.from("audit_log").select("*").order("id", { ascending: false }).limit(10);
    if (mine !== dashRun) return;
    const items = !audit.error ? audit.data.map((r) => {
      const li = el("li", "", "audit-row");
      const who = el("span", "", "audit-main");
      who.append(el("b", `${TABLES[r.table_name] || r.table_name} ${r.row_id}`), el("small", `${(r.email || "(không rõ)").split("@")[0]}`));
      const when = new Date(r.at);
      li.append(el("span", ACTIONS[r.action] || r.action, "tag act-" + r.action), who, el("small", when.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" }) + " " + when.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }), "muted"));
      return li;
    }) : [];
    fillList($("dash-audit"), items, 4, emptyState("log", audit.error ? "Chưa đọc được nhật ký" : "Chưa có thao tác nào", audit.error ? "Thử Làm mới sau ít phút." : "Các thay đổi dữ liệu sẽ hiện ở đây."));
    const full = el("li", "", "more-row"), fb = el("button", "Mở nhật ký đầy đủ", "ghost");
    fb.type = "button";
    fb.addEventListener("click", () => document.querySelector('#sidebar [data-tab="accounts"]').click());
    full.append(fb);
    $("dash-audit").append(full);
  }
}

$("dash-period").addEventListener("change", () => { try { localStorage.setItem("dashPeriod", $("dash-period").value); } catch { /* bỏ qua */ } loadDashboard(); });
$("dash-refresh").addEventListener("click", () => loadDashboard());
try { const p = localStorage.getItem("dashPeriod"); if (p && [...$("dash-period").options].some((o) => o.value === p)) $("dash-period").value = p; } catch { /* bỏ qua */ }
// Tự làm mới số liệu mỗi 2 phút khi đang xem Tổng quan (không hiện khung chờ)
setInterval(() => { if (role && !$("tab-dashboard").hidden && !document.hidden && navigator.onLine !== false) loadDashboard(true); }, 120000);

// Nút Back/Forward của trình duyệt đổi tab
window.addEventListener("popstate", () => {
  const b = document.querySelector(`#sidebar [data-tab="${(location.hash || "#dashboard").slice(1)}"]`);
  if (!b || getComputedStyle(b).display === "none") return;
  navPop = true; b.click(); navPop = false;
});

// Phím tắt (không hoạt động khi đang gõ chữ): Alt+1 Tổng quan, Alt+2 Quét, Alt+3 Có mặt/Vắng, Alt+4 Học sinh, / tìm học sinh
const SHORTCUTS = { 1: "dashboard", 2: "scan", 3: "list", 4: "students" };
Object.entries(SHORTCUTS).forEach(([n, tab]) => { const b = document.querySelector(`#sidebar [data-tab="${tab}"]`); b.title += ` (Alt+${n})`; });
document.addEventListener("keydown", (e) => {
  if (!role || e.ctrlKey || e.metaKey || document.querySelector("dialog[open]")) return;
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (e.altKey && SHORTCUTS[e.key]) {
    const b = document.querySelector(`#sidebar [data-tab="${SHORTCUTS[e.key]}"]`);
    if (getComputedStyle(b).display !== "none") { e.preventDefault(); b.click(); }
  } else if (e.key === "/" && !typing && !e.altKey) {
    e.preventDefault();
    document.querySelector('#sidebar [data-tab="students"]').click();
    setTimeout(() => $("search").focus(), 50);
  }
});

// Âm báo
$("sound-on").checked = soundOn;
$("sound-on").addEventListener("change", () => {
  soundOn = $("sound-on").checked;
  try { localStorage.setItem("soundOn", soundOn ? "1" : "0"); } catch { /* bỏ qua */ }
});
renderRecent();

// ===== Thanh bên (v16) =====
const SB_KEY = "sidebarCollapsed";
function setSidebar(collapsed) {
  document.body.classList.toggle("sb-collapsed", collapsed);
  try { localStorage.setItem(SB_KEY, collapsed ? "1" : "0"); } catch { /* bỏ qua */ }
}
const openMenu = (open) => { document.body.classList.toggle("sb-open", open); $("sb-overlay").hidden = !open; };
$("sb-toggle").addEventListener("click", () => setSidebar(!document.body.classList.contains("sb-collapsed")));
$("menu-btn").addEventListener("click", () => openMenu(true));
$("bottom-menu").addEventListener("click", () => openMenu(true));
$("sb-overlay").addEventListener("click", () => openMenu(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") openMenu(false); });
document.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => {
  document.querySelector(`#sidebar [data-tab="${b.dataset.go}"]`).click();
  if (b.classList.contains("link-btn")) setTimeout(() => { $("mass-manage").open = true; $("mass-manage").scrollIntoView({ block: "start" }); }, 80); // mở khu vực quản lý buổi
}));

// ===== 7. Khởi động =====
$("mass-date").value = today();
try { $("scanner-name").value = localStorage.getItem(NAME_KEY) || ""; } catch { /* bỏ qua */ }
try { $("streak-n").value = localStorage.getItem("streakN") || 3; } catch { /* bỏ qua */ }
$("month").value = today().slice(0, 7);
$("birth").max = today(); // không cho chọn ngày sinh trong tương lai
if (!SUPABASE_URL.startsWith("https://")) {
  $("login-view").hidden = false;
  popup("Chưa điền thông tin Supabase trong config.js", "orange");
} else {
  db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  showScreen();
}
