// Lấy thẻ <p> để hiện kết quả
const result = document.getElementById("result");

// Hàm này tự chạy mỗi khi camera đọc được mã QR
function onScanSuccess(text) {
    result.textContent = "Đã quét: " + text;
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