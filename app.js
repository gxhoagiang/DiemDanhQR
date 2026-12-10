// Lấy các thẻ HTML cần thay đổi
const result = document.getElementById("result");
const list = document.getElementById("list");
const count = document.getElementById("count");

// Ghi nhớ các mã đã điểm danh (Set không chứa 2 giá trị giống nhau)
const scanned = new Set();

// Nhớ lần đọc gần nhất, vì camera đọc cùng một thẻ nhiều lần mỗi giây
let lastText = "";
let lastTime = 0;

// Hàm này tự chạy mỗi khi camera đọc được mã QR
function onScanSuccess(text) {
    // Thẻ vẫn đang ở trước camera (chưa quá 3 giây) thì bỏ qua
    const now = Date.now();
    const sameCard = text === lastText && now - lastTime < 3000;
    lastText = text;
    lastTime = now;
    if (sameCard) return;

    // Mã đã có rồi thì báo, không thêm nữa
    if (scanned.has(text)) {
        result.textContent = text + " đã điểm danh rồi.";
        return;
    }

    scanned.add(text);

    // Tạo một dòng mới trong danh sách, kèm giờ quét
    const item = document.createElement("li");
    item.textContent = text + " - " + new Date().toLocaleTimeString("vi-VN");
    list.appendChild(item);

    count.textContent = scanned.size;
    result.textContent = "Có mặt: " + text;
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