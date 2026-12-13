# Lộ trình đề xuất (chờ xác nhận, chưa làm gì)
Thứ tự theo rủi ro. Mỗi bước: migration riêng, có hoàn tác, thử cục bộ, rồi báo cáo.

0. Triển khai v12 (đã sẵn sàng) và thử trên Supabase thật với một lớp nhỏ. Việc này mở khóa các mục "chưa kiểm chứng".
1. Điểm danh an toàn phía máy chủ (T2): RPC `mark_attendance(code, mass_id, note)` kiểm active, lớp tùy chọn, buổi/ngày, ngày nghỉ, trùng, trả về kết quả rõ; web chỉ gọi RPC.
2. Xử lý mạng/phiên (T3, T4): trạng thái "đang gửi", timeout, hàng đợi thử lại trong bộ nhớ, thông báo đăng nhập lại khi phiên hết hạn.
3. QR 2.0 (T1): cần quyết định của chủ sở hữu. Phương án A: giữ HS0001 và thêm cột `qr_enabled` để vô hiệu hóa thẻ mất. Phương án B: mã ngẫu nhiên riêng (phải in lại thẻ). Khuyến nghị A trước.
4. Sao lưu: thêm băm nội dung vào ThongTin, nhắc sao lưu định kỳ, hướng dẫn cất file.
5. Báo cáo: ô "NGHỈ" (T10), kiểm Excel thật.
6. Kiến trúc (T8, T9): tách `app.js` từng phần (ngày nghỉ, điểm, sao lưu) sang file riêng không cần build; đo hiệu năng với dữ liệu giả 500 em.
7. UI/UX: kiểm trên điện thoại thật, trạng thái loading/lỗi thống nhất.

## Đề xuất sau BƯỚC 1 của prompt "Data Safety & Security 3.0" (chờ xác nhận, bảng Change Control)
| # | File | Nội dung cần sửa | Lý do | Rủi ro |
|---|---|---|---|---|
| 1 | app.js | `loadHolidays`: lỗi tải thì đặt cờ "chưa xác định", hiện thông báo + nút Thử lại, chặn quét/thống kê cho đến khi tải được; không xóa dữ liệu | T15 | Thấp. Phải phân biệt "chưa chạy nang_cap_6.sql" (bảng không tồn tại) với lỗi mạng |
| 2 | app.js | Sao lưu: không nuốt lỗi; báo rõ nếu cắt 2000/5000 hoặc thiếu; thêm sheet CauHinh (app_settings), phiên bản schema, dấu "hoàn tất" cuối ThongTin | T16 | Thấp, đổi định dạng file (nâng BACKUP_VERSION, vẫn đọc được bản cũ) |
| 3 | app.js | Phục hồi: nhắc/bắt buộc xuất sao lưu hiện tại trước khi khôi phục; kiểm cấu trúc sheet trước khi chạy | B5 | Thấp |
| 4 | nang_cap_7.sql + hoan_tac | (tùy chọn) hàm điểm danh phía server kiểm active/buổi/ngày nghỉ cho mọi vai trò; chặn Admin vào ngày nghỉ trừ khi phục hồi | T2, T17 | Trung bình, chạm luồng quét |
| 5 | tài liệu | Cập nhật PROGRESS-LOG, DECISIONS | quy trình | Không |
Thứ tự đề xuất: 1 → 2 → 3 → (4 sau khi bạn thử v12 thật).
