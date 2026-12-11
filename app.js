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
  box.textContent = message;
  box.style.background = `var(--${color})`;
  box.style.display = "block";
  if (navigator.vibrate) navigator.vibrate(150);
  if (color === "green") beep(1000, 0.12);
  else beep(300, 0.35);
  clearTimeout(popupTimer);
  popupTimer = setTimeout(() => (box.style.display = "none"), 2500);
}

// Phát tiếng bíp: cao = thành công, trầm = có vấn đề
function beep(frequency, seconds) {
  if (!audio) return;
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
async function fetchAll(makeQuery) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const rows = await run(makeQuery().order("mass_id").order("student_id").range(from, from + 999));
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
    await loadMasses();
    if (!canEdit()) document.querySelector('[data-tab="list"]').click();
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

// ===== 3. Buổi lễ =====
async function loadMasses(selectId) {
  masses = await run(db.from("masses").select("*").order("mass_date", { ascending: false }).order("id", { ascending: false }));
  const select = $("mass-select");
  select.replaceChildren(...masses.map((m) => {
    const option = el("option", `${showDate(m.mass_date)} - ${m.title}`);
    option.value = m.id;
    return option;
  }));
  if (!masses.length) select.append(new Option("Chưa có buổi lễ, hãy tạo bên dưới", ""));
  if (selectId) select.value = selectId;
  await loadAttendance();
}

function resetMassForm() {
  editingMass = null;
  $("mass-title").value = "";
  $("mass-date").value = today();
  $("mass-save").textContent = "Tạo buổi";
  $("mass-cancel").hidden = true;
}

$("mass-cancel").addEventListener("click", resetMassForm);

$("mass-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const info = { mass_date: $("mass-date").value, title: $("mass-title").value.trim() };
  if (!info.title) return popup("Hãy nhập tên buổi lễ", "orange");
  const edited = editingMass;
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
  $("mass-save").textContent = "Lưu thay đổi";
  $("mass-cancel").hidden = false;
  $("mass-details").open = true;
});

$("mass-delete").addEventListener("click", async () => {
  const mass = masses.find((m) => m.id === massId());
  if (!mass) return popup("Chưa chọn buổi lễ", "orange");
  await loadAttendance(); // lấy số mới nhất trước khi hỏi
  if (!confirm(`Xóa buổi "${showDate(mass.mass_date)} - ${mass.title}" và ${present.size} lượt điểm danh của buổi này? Không khôi phục được.`)) return;
  // Xóa lượt điểm danh trước, vì chúng đang "trỏ" tới buổi lễ
  await run(db.from("attendance").delete().eq("mass_id", mass.id));
  await run(db.from("masses").delete().eq("id", mass.id));
  resetMassForm();
  await loadMasses();
  popup("Đã xóa buổi lễ", "green");
});

$("mass-select").addEventListener("change", loadAttendance);

// ===== 4. Điểm danh =====
async function loadAttendance() {
  const id = massId();
  const rows = id ? await run(db.from("attendance").select("student_id, scanned_at").eq("mass_id", id)) : [];
  if (id !== massId()) return; // đã đổi buổi trong lúc chờ
  present = new Map(rows.map((r) => [r.student_id, r.scanned_at]));
  renderAttendance();
}

async function markPresent(student) {
  const id = massId();
  const { error } = await db.from("attendance").insert({ mass_id: id, student_id: student.id });
  // 23505 = trùng khóa: em này đã được điểm danh (có thể bởi máy khác)
  if (error && error.code !== "23505") return popup("Chưa lưu được: " + error.message, "red");
  if (error) popup(fullName(student) + " đã điểm danh rồi", "orange");
  else popup("✔ " + fullName(student), "green");
  await loadAttendance();
}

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
  if (!student) return popup("Mã không có trong danh sách: " + code, "red");
  if (!student.active) return popup(fullName(student) + " đã ngưng sinh hoạt", "orange");
  const only = $("class-filter").value;
  if (only && student.class_name !== only)
    return popup(`${fullName(student)} thuộc ${student.class_name}, không phải ${only}`, "orange");
  await markPresent(student);
}

async function stopCamera() {
  if (!scanner) return;
  const old = scanner;
  scanner = null;
  $("camera-btn").textContent = "Bật camera";
  await old.stop().catch(() => {});
}

$("camera-btn").addEventListener("click", async () => {
  if (scanner) return stopCamera();
  audio = audio || new AudioContext(); // trình duyệt chỉ cho bật tiếng sau khi người dùng bấm
  audio.resume();
  const button = $("camera-btn");
  button.disabled = true;
  const next = new Html5Qrcode("reader");
  try {
    await next.start({ facingMode: "environment" }, { fps: 10, qrbox: 230 }, onScan);
    scanner = next;
    button.textContent = "Tắt camera";
  } catch (error) {
    popup("Không mở được camera: " + error, "red");
  }
  button.disabled = false;
});

function classList() {
  const name = $("class-filter").value;
  return students.filter((s) => (s.active || present.has(s.id)) && (!name || s.class_name === name));
}

function renderAttendance() {
  fillClasses($("class-filter"));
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
    const time = here ? " · " + new Date(present.get(s.id)).toLocaleTimeString("vi-VN") : "";
    info.append(el("small", `${s.code} · ${s.class_name}${time}`));
    const tag = el("b", here ? "Có mặt" : "Vắng", "tag " + (here ? "present" : "absent"));
    // Nút sửa tay: khi quên thẻ hoặc quét nhầm
    const button = el("button", here ? "Bỏ" : "Điểm danh", "ghost");
    button.addEventListener("click", async () => {
      if (!massId()) return popup("Hãy tạo buổi lễ trước", "orange");
      if (!here) return markPresent(s);
      if (!confirm(`Bỏ điểm danh ${fullName(s)}?`)) return;
      await run(db.from("attendance").delete().eq("mass_id", massId()).eq("student_id", s.id));
      await loadAttendance();
    });
    li.append(info, tag);
    if (canEdit()) li.append(button);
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

$("export-mass").addEventListener("click", async () => {
  const mass = masses.find((m) => m.id === massId());
  if (!mass) return popup("Chưa chọn buổi lễ", "orange");
  await loadAttendance();
  downloadCsv(`diem-danh-${mass.mass_date}.csv`, [
    ["Mã", "Tên thánh", "Họ và tên", "Lớp", "Trạng thái", "Giờ quét"],
    ...classList().map((s) => [s.code, s.saint_name, s.full_name, s.class_name,
      present.has(s.id) ? "Có mặt" : "Vắng",
      present.has(s.id) ? new Date(present.get(s.id)).toLocaleTimeString("vi-VN") : ""]),
  ]);
});

// ===== 5. Học sinh và thẻ QR =====
async function loadStudents() {
  students = await run(db.from("students").select("*").order("code"));
  fillClasses($("class-filter"));
  renderStudents();
}

function searchResult() {
  const key = $("search").value.trim().toLowerCase();
  return students.filter((s) => `${s.code} ${fullName(s)} ${s.class_name}`.toLowerCase().includes(key));
}

function renderStudents() {
  $("student-list").replaceChildren(...searchResult().map((s) => {
    const li = el("li");
    const info = el("span", fullName(s));
    info.append(el("small", `${s.code} · ${s.class_name}${s.active ? "" : " · đã ngưng"}`));
    const button = el("button", "Xem", "ghost");
    button.addEventListener("click", () => openDetail(s));
    li.append(info, button);
    return li;
  }));
}

$("search").addEventListener("input", renderStudents);

// Đưa biểu mẫu về chế độ "thêm mới"
function resetForm() {
  editing = null;
  $("student-form").reset();
  $("form-title").textContent = "Thêm học sinh";
  $("save-btn").textContent = "Thêm và tạo mã";
  $("cancel-edit").hidden = true;
}

$("cancel-edit").addEventListener("click", resetForm);

$("student-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const info = {
    saint_name: $("saint").value.trim(),
    full_name: $("name").value.trim(),
    birth_date: $("birth").value,
    gender: $("gender").value,
    class_name: $("class").value.trim(),
  };
  if (!info.full_name || !info.class_name) return popup("Hãy nhập đủ họ tên và lớp", "orange");

  // Đang sửa thì cập nhật (giữ nguyên mã), không thì thêm mới
  const query = editing
    ? db.from("students").update(info).eq("id", editing.id)
    : db.from("students").insert(info);
  const student = await run(query.select().single());
  resetForm();
  await loadStudents();
  renderAttendance();
  await openDetail(student); // hiện thẻ QR
});

$("detail-edit").addEventListener("click", () => {
  editing = current;
  $("saint").value = editing.saint_name;
  $("name").value = editing.full_name;
  $("birth").value = editing.birth_date || "";
  $("gender").value = editing.gender;
  $("class").value = editing.class_name;
  $("form-title").textContent = "Sửa " + editing.code;
  $("save-btn").textContent = "Lưu thay đổi";
  $("cancel-edit").hidden = false;
  $("detail").close();
  $("student-form").scrollIntoView();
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
  const key = (s) => `${s.full_name.toLowerCase()}|${s.birth_date}`;
  const seen = new Set(students.map(key));
  const rows = [], errors = [];
  let skipped = 0;

  $("import-text").value.split("\n").forEach((line, i) => {
    if (!line.trim()) return;
    // Excel dán ra các cột cách nhau bằng phím Tab ("\t")
    const [saint = "", name = "", birth = "", gender = "", className = ""] = line.split("\t").map((c) => c.trim());
    const date = parseDate(birth);
    const g = { nam: "Nam", "nữ": "Nữ" }[gender.normalize("NFC").toLowerCase()];
    if (!name || !date || !g || !className) {
      errors.push(`Dòng ${i + 1}: ${!name ? "thiếu họ tên" : !date ? "ngày sinh sai" : !g ? "giới tính phải là Nam hoặc Nữ" : "thiếu lớp"}`);
      return;
    }
    const row = { saint_name: saint, full_name: name, birth_date: date, gender: g, class_name: className };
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
    "Ngày sinh: " + (s.birth_date ? showDate(s.birth_date) : "(chưa có)"),
    "Giới tính: " + (s.gender || "(chưa có)"),
    "Lớp: " + (s.class_name || "(chưa có)"),
  ].join(" · ");
  $("detail-toggle").textContent = s.active ? "Ngưng sinh hoạt" : "Cho sinh hoạt lại";
  $("detail-history").replaceChildren();
  $("detail").showModal();

  const rows = await run(db.from("attendance").select("mass_id").eq("student_id", s.id));
  const masses = await run(db.from("masses").select("*").order("mass_date", { ascending: false }).order("id", { ascending: false }));
  if (current !== s) return;
  const went = new Set(rows.map((r) => r.mass_id));
  $("detail-info").textContent += ` · Đi lễ ${went.size}/${masses.length} buổi`;
  $("detail-history").replaceChildren(...masses.slice(0, 20).map((m) => {
    const li = el("li");
    const here = went.has(m.id);
    li.append(el("span", `${showDate(m.mass_date)} - ${m.title}`), el("b", here ? "Có mặt" : "Vắng", "tag " + (here ? "present" : "absent")));
    return li;
  }));
}

$("detail-close").addEventListener("click", () => $("detail").close());

$("detail-toggle").addEventListener("click", async () => {
  await run(db.from("students").update({ active: !current.active }).eq("id", current.id));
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
$("print-all").addEventListener("click", () => printCards(searchResult().filter((s) => s.active)));

// ===== Nhập học sinh từ Excel =====
const HEADERS = ["Tên thánh", "Họ và tên", "Ngày sinh", "Giới tính", "Lớp"];

// Chuẩn hóa chữ để so sánh (tiếng Việt có 2 kiểu gõ dấu nên cần normalize)
const clean = (value) => String(value ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
const same = (value) => clean(value).toLowerCase();

// Đổi ngày trong Excel (số, hoặc chữ 20/03/2015) thành 2015-03-20. Sai thì trả về null.
function toDate(value) {
  let y, m, d;
  if (typeof value === "number") {
    const parts = XLSX.SSF.parse_date_code(value);
    if (!parts) return null;
    ({ y, m, d } = parts);
  } else {
    const match = clean(value).match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (!match) return null;
    [d, m, y] = match.slice(1).map(Number);
  }
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCDate() !== d || check.getUTCMonth() !== m - 1) return null; // ví dụ 31/02
  const iso = check.toISOString().slice(0, 10);
  return y >= 1900 && iso <= today() ? iso : null;
}

// Đọc các dòng trong file, chia thành: hợp lệ, lỗi, trùng
function checkRows(rows) {
  const header = (rows[0] || []).map(same);
  const column = HEADERS.map((name) => header.indexOf(same(name)));
  const missing = HEADERS.filter((_, i) => column[i] === -1);
  if (missing.length) return { fatal: "File thiếu cột: " + missing.join(", ") };

  const key = (s) => same(s.full_name) + "|" + s.birth_date;
  const seen = new Set(students.map(key));
  const valid = [], errors = [];
  let duplicates = 0;

  rows.slice(1).forEach((row, index) => {
    const [saint, name, birth, gender, className] = column.map((i) => row[i]);
    if (![saint, name, birth, gender, className].some((v) => clean(v))) return; // dòng trống

    const student = {
      saint_name: clean(saint),
      full_name: clean(name),
      birth_date: toDate(birth),
      gender: ["Nam", "Nữ"].find((g) => same(g) === same(gender)),
      class_name: clean(className),
    };
    const wrong = [];
    if (!student.full_name) wrong.push("thiếu họ tên");
    if (!student.birth_date) wrong.push("ngày sinh sai");
    if (!student.gender) wrong.push("giới tính phải là Nam hoặc Nữ");
    if (!student.class_name) wrong.push("thiếu lớp");

    if (wrong.length) errors.push(`Dòng ${index + 2}: ${wrong.join(", ")}`);
    else if (seen.has(key(student))) duplicates++;
    else {
      seen.add(key(student));
      valid.push(student);
    }
  });
  return { valid, errors, duplicates };
}

$("template-btn").addEventListener("click", () => {
  const sheet = XLSX.utils.aoa_to_sheet([HEADERS, ["Giuse", "Học sinh mẫu (xóa dòng này)", "20/03/2015", "Nam", "Lớp mẫu"]]);
  sheet["!cols"] = [{ wch: 14 }, { wch: 32 }, { wch: 14 }, { wch: 10 }, { wch: 14 }];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Hoc sinh");
  XLSX.writeFile(book, "mau_hoc_sinh.xlsx");
});

$("excel-file").addEventListener("change", async (e) => {
  const input = e.target;
  const file = input.files[0];
  if (!file) return;
  $("import-errors").replaceChildren();
  input.disabled = true;
  try {
    // raw: true giữ nguyên chữ trong file CSV, không tự đoán ngày theo kiểu Mỹ
    const book = XLSX.read(await file.arrayBuffer(), { raw: true });
    await loadStudents(); // lấy danh sách mới nhất để so trùng
    const result = checkRows(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, blankrows: true, raw: true }));
    if (result.fatal) return popup(result.fatal, "red");

    const { valid, errors, duplicates } = result;
    $("import-errors").replaceChildren(...errors.map((text) => el("li", text)));
    if (!valid.length) return popup(`Không có em nào để thêm (lỗi ${errors.length}, trùng ${duplicates})`, "orange");
    if (!confirm(`Thêm ${valid.length} học sinh?\nBỏ qua: ${errors.length} dòng lỗi, ${duplicates} em đã có.`)) return;

    await run(db.from("students").insert(valid));
    await loadStudents();
    renderAttendance();
    popup(`Đã thêm ${valid.length} học sinh`, "green");
  } catch (error) {
    popup("Không nhập được file: " + error.message, "red");
  } finally {
    input.value = ""; // để chọn lại cùng file được
    input.disabled = false;
  }
});

// ===== Thống kê theo tháng =====
async function loadStats() {
  await loadStudents();
  fillClasses($("stats-class"));
  const month = $("month").value;
  const inMonth = masses.filter((m) => m.mass_date.startsWith(month));
  const rows = inMonth.length
    ? await fetchAll(() => db.from("attendance").select("student_id, mass_id").in("mass_id", inMonth.map((m) => m.id)))
    : [];
  if (month !== $("month").value) return; // đã đổi tháng trong lúc chờ

  const name = $("stats-class").value;
  stats = students
    .filter((s) => s.active && (!name || s.class_name === name))
    .map((s) => {
      const went = rows.filter((r) => r.student_id === s.id).length;
      return { s, went, absent: inMonth.length - went };
    })
    .sort((a, b) => b.absent - a.absent); // vắng nhiều xếp trên

  $("stats-summary").textContent = `${inMonth.length} buổi lễ trong tháng, ${stats.length} em. Vắng nhiều xếp trên.`;
  $("stats-list").replaceChildren(...stats.map(({ s, went, absent }) => {
    const li = el("li");
    const info = el("span", fullName(s));
    info.append(el("small", `${s.code} · ${s.class_name}`));
    li.append(info, el("b", `Đi ${went}`, "tag present"), el("b", `Vắng ${absent}`, "tag absent"));
    return li;
  }));
}

$("month").addEventListener("change", loadStats);
$("stats-class").addEventListener("change", loadStats);

$("export-stats").addEventListener("click", () => {
  downloadCsv(`thong-ke-${$("month").value}.csv`, [
    ["Mã", "Tên thánh", "Họ và tên", "Lớp", "Số buổi đi", "Số buổi vắng"],
    ...stats.map(({ s, went, absent }) => [s.code, s.saint_name, s.full_name, s.class_name, went, absent]),
  ]);
});

$("backup").addEventListener("click", async () => {
  await loadStudents();
  const rows = await fetchAll(() => db.from("attendance").select("mass_id, student_id, scanned_at"));
  const byStudent = new Map(students.map((s) => [s.id, s]));
  const byMass = new Map(masses.map((m) => [m.id, m]));
  downloadCsv(`sao-luu-diem-danh-${today()}.csv`, [
    ["Ngày lễ", "Buổi", "Mã", "Họ và tên", "Giờ quét"],
    ...rows.map((r) => {
      const s = byStudent.get(r.student_id), m = byMass.get(r.mass_id);
      return [m ? showDate(m.mass_date) : "", m?.title, s?.code, s ? fullName(s) : "", new Date(r.scanned_at).toLocaleString("vi-VN")];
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

// ===== 6. Chuyển tab =====
document.querySelectorAll("[data-tab]").forEach((button) => {
  button.addEventListener("click", async () => {
    const tab = button.dataset.tab;
    document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b === button));
    ["scan", "list", "students", "stats", "accounts"].forEach((name) => ($("tab-" + name).hidden = name !== tab));
    $("mass-box").hidden = tab !== "scan" && tab !== "list";
    if (tab !== "scan") await stopCamera();
    if (tab === "list") { await loadStudents(); await loadAttendance(); }
    if (tab === "accounts") await loadAccounts();
    if (tab === "stats") { await loadMasses(massId()); await loadStats(); }
  });
});

// ===== 7. Khởi động =====
$("mass-date").value = today();
$("month").value = today().slice(0, 7);
$("birth").max = today(); // không cho chọn ngày sinh trong tương lai
if (!SUPABASE_URL.startsWith("https://")) {
  $("login-view").hidden = false;
  popup("Chưa điền thông tin Supabase trong config.js", "orange");
} else {
  db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  showScreen();
}
