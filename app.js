// Lấy các thẻ HTML cần thay đổi
const result = document.getElementById("result");
const list = document.getElementById("list");
const count = document.getElementById("count");

// Tự tạo bảng thông báo nổi bằng JS, không phụ thuộc vào index.html
const popup = document.createElement("div");
popup.style.cssText =
    "position:fixed; top:10px; left:10px; right:10px; z-index:9999; display:none;" +
    "padding:20px; border-radius:10px; color:white; font-size:22px; text-align:center;";
document.body.appendChild(popup);

// Danh sách học sinh THỬ (dữ liệu giả), sau này lấy từ database
const students = {
    HS0001: "Học sinh A",
    HS0002: "Học sinh B",
    HS0003: "Học sinh C",
    HS0004: "Học sinh D",
    HS0005: "Học sinh E",
    HS0006: "Học sinh F",
    HS0007: "Học sinh G",
    HS0008: "Học sinh H",
    HS0009: "Học sinh I",
    HS0010: "Học sinh J",
};

// Hiện bảng thông báo trong 2 giây
let popupTimer;
function showPopup(message, color) {
    popup.textContent = message;
    popup.style.background = color;
    popup.style.display = "block";
    result.textContent = message;
    if (navigator.vibrate) navigator.vibrate(200); // rung, nếu máy hỗ trợ
    clearTimeout(popupTimer);
    popupTimer = setTimeout(() => (popup.style.display = "none"), 2000);
}

// Ghi nhớ các mã đã điểm danh (Set không chứa 2 giá trị giống nhau)
const scanned = new Set();

// Nhớ lần đọc gần nhất, vì camera đọc cùng một thẻ nhiều lần mỗi giây
let lastText = "";
let lastTime = 0;

// Hàm này tự chạy mỗi khi camera đọc được mã QR
function onScanSuccess(rawText) {
    // trim: bỏ khoảng trắng 2 đầu, toUpperCase: đổi thành chữ hoa
    const text = rawText.trim().toUpperCase();

    // Thẻ vẫn đang ở trước camera (chưa quá 3 giây) thì bỏ qua
    const now = Date.now();
    const sameCard = text === lastText && now - lastTime < 3000;
    lastText = text;
    lastTime = now;
    if (sameCard) return;

    // Mã lạ thì không điểm danh
    if (!Object.hasOwn(students, text)) {
        showPopup("Mã không có trong danh sách: " + text, "#c62828");
        return;
    }

    const name = students[text];

    if (scanned.has(text)) {
        showPopup(name + " đã điểm danh rồi", "#ef6c00");
        return;
    }

    scanned.add(text);

    // Tạo một dòng mới trong danh sách, kèm giờ quét
    const item = document.createElement("li");
    item.textContent = text + " - " + name + " - " + new Date().toLocaleTimeString("vi-VN");
    list.appendChild(item);

    count.textContent = scanned.size;
    showPopup("✔ Đã điểm danh: " + name, "#2e7d32");
}

// Hàm này chạy nếu không mở được camera
function onCameraError(error) {
    result.textContent = "Không mở được camera: " + error;
}

// Tạo máy quét, gắn vào khung có id="reader"
const scanner = new Html5Qrcode("reader");

// Bật camera SAU ("environment"), camera trước là "user"
scanner
    .start({ facingMode: "environment" }, { fps: 10, qrbox: 250 }, onScanSuccess)
    .catch(onCameraError);