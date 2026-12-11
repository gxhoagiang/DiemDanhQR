// ===== 1. Kết nối và công cụ nhỏ =====
const $ = (id) => document.getElementById(id);

let db;                    // kết nối Supabase
let students = [];         // danh sách học sinh
let present = new Map();   // id học sinh -> giờ điểm danh (của buổi đang chọn)
let filter = "all";
let scanner = null;        // máy quét (null = camera đang tắt)
let lastText = "", lastTime = 0;
let popupTimer;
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
  clearTimeout(popupTimer);
  popupTimer = setTimeout(() => (box.style.display = "none"), 2500);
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
    ok = await run(db.rpc("is_admin"));
    if (!ok) {
      await db.auth.signOut();
      popup("Tài khoản này không phải Admin", "red");
    }
  }
  $("login-view").hidden = ok;
  $("app-view").hidden = !ok;
  if (ok) {
    await loadStudents();
    await loadMasses();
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
  const masses = await run(db.from("masses").select("*").order("mass_date", { ascending: false }).order("id", { ascending: false }));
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

$("mass-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const mass = await run(db.from("masses").insert({ mass_date: $("mass-date").value, title: $("mass-title").value.trim() }).select().single());
  $("mass-title").value = "";
  await loadMasses(mass.id);
  popup("Đã tạo buổi lễ", "green");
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

function renderAttendance() {
  const list = students.filter((s) => s.active || present.has(s.id));
  const nPresent = list.filter((s) => present.has(s.id)).length;
  $("scan-count").textContent = nPresent;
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
    li.append(info, tag, button);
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

// ===== 5. Học sinh và thẻ QR =====
async function loadStudents() {
  students = await run(db.from("students").select("*").order("code"));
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

function drawQr(box, code) {
  box.replaceChildren();
  new QRCode(box, { text: code, width: 200, height: 200 });
}

async function openDetail(s) {
  current = s;
  drawQr($("detail-qr"), s.code);
  $("detail-code").textContent = s.code;
  $("detail-name").textContent = fullName(s);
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
  $("print-area").replaceChildren(...list.map((s) => {
    const card = el("div", "", "qr-card");
    const qr = el("div");
    drawQr(qr, s.code);
    card.append(qr, el("b", s.code), el("span", fullName(s)));
    return card;
  }));
  $("detail").close();
  setTimeout(() => window.print(), 300); // đợi vẽ xong mã QR
}

$("detail-print").addEventListener("click", () => printCards([current]));
$("print-all").addEventListener("click", () => printCards(searchResult().filter((s) => s.active)));

// ===== 6. Chuyển tab =====
document.querySelectorAll("[data-tab]").forEach((button) => {
  button.addEventListener("click", async () => {
    const tab = button.dataset.tab;
    document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b === button));
    ["scan", "list", "students"].forEach((name) => ($("tab-" + name).hidden = name !== tab));
    $("mass-box").hidden = tab === "students";
    if (tab !== "scan") await stopCamera();
    if (tab === "list") { await loadStudents(); await loadAttendance(); }
  });
});

// ===== 7. Khởi động =====
$("mass-date").value = today();
$("birth").max = today(); // không cho chọn ngày sinh trong tương lai
if (!SUPABASE_URL.startsWith("https://")) {
  $("login-view").hidden = false;
  popup("Chưa điền thông tin Supabase trong config.js", "orange");
} else {
  db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  showScreen();
}
