# Bộ test tự động

Tất cả đều chạy trên **dữ liệu giả và Supabase giả lập**, không đụng Supabase thật, không dùng dữ liệu học sinh thật.
Kết quả đạt ở đây nghĩa là "logic và giao diện chạy đúng trong giả lập", KHÔNG phải "đã thử trên hệ thống thật".

## 1. Test logic (nhanh, chỉ cần Node 18 trở lên)
Chạy ở thư mục gốc của dự án (PowerShell hoặc VS Code terminal):

    node --test tests/attendance-core.test.js tests/grade-logic.test.js

- `attendance-core.test.js`: thuật toán chuyên cần (một ngày = một buổi, đủ/một phần/vắng, ngày nghỉ, ngày vào/ngày nghỉ của em, chuỗi vắng liên tiếp).
- `grade-logic.test.js`: kiểm tra điểm nhập, trung bình cộng các ô đã nhập, làm tròn, trạng thái bảng điểm.
Kết quả mong đợi: `# fail 0`.

## 2. Test giao diện (chậm hơn, cần Python + Playwright + Chromium)
Cài một lần:

    cd tests
    npm install
    pip install playwright
    playwright install chromium
    cd ..

Chạy từng bộ (ở thư mục gốc):

    python tests/e2e/e2e_buoi_theo_ngay.py
    python tests/e2e/e2e_giao_dien_khong_tran_ngang.py
    python tests/e2e/e2e_quan_tri_va_phan_quyen.py
    python tests/e2e/e2e_khung_chat_ai.py

Kết quả mong đợi: dòng `FAILS: []`.

Ghi chú trung thực:
- Bộ test giao diện đã được chạy trên Linux. Chưa xác minh trên Windows.
- Các bộ kiểm tra nhập Excel, nhập điểm danh từ Excel và sao lưu chưa đưa vào đây vì cần file Excel mẫu; cần tạo file mẫu hoàn toàn giả trước khi đưa lên kho công khai.
- Thư viện đọc Excel trong test là `xlsx` 0.18.5, còn trang web thật dùng 0.20.3 (bản này không có trên npm).
- Ảnh chụp màn hình do test tạo nằm ở thư mục tạm của hệ điều hành, không nằm trong dự án.
