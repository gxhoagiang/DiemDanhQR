// Lấy thẻ <p> để hiện kết quả
const result = document.getElementById("result");

// Hàm này tự chạy mỗi khi camera đọc được mã QR
function onScanSuccess(text) {
    result.textContent = "Đã quét: " + text;
}

// Tạo máy quét, gắn vào khung có id="reader"
const scanner = new Html5QrcodeScanner("reader", { fps: 10, qrbox: 250 });

// Bắt đầu quét
scanner.render(onScanSuccess);