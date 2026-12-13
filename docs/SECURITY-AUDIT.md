# SECURITY-AUDIT (BƯỚC 1, chỉ khảo sát; không sửa code/database)
File đã đọc: app.js (các hàm đăng nhập, điểm danh, ngày nghỉ, sao lưu), supabase.sql, phan_quyen.sql, nang_cap_3..6.sql, config.js (bản mẫu), `BAO_CAO_BAO_MAT.md` v11.
Bằng chứng kiểm thử trước đó: 79 phép tấn công trên PostgreSQL 16 cục bộ (v11) và 36 phép thử ngày nghỉ (v12). Chưa có bằng chứng từ Supabase thật.

| Hạng mục | Kết quả | Trạng thái |
|---|---|---|
| RLS bật trên mọi bảng (students, masses, attendance, admins, audit_log, grade_*, holidays, app_settings) | Có `enable row level security` trong SQL | PASS-local |
| Chặn anon / viewer / editor vượt quyền (ghi, đổi quyền, đổi mã học sinh) | 79 phép thử, 0 lỗ hổng sau nang_cap_5 | PASS-local |
| RPC: execute bị thu hồi với public/anon | Đã kiểm trong v11 và v12 | PASS-local |
| security definer có `search_path` rỗng | Có ở tất cả hàm | PASS (đọc code) |
| Khóa trong frontend | `config.js` chỉ có chỗ dán publishable key; không có `service_role` trong web/SQL/zip | PASS (đọc code). Khóa thật trên repo: BLOCKED (không truy cập repo) |
| Lịch sử commit có secret/ảnh/Excel học sinh | Không kiểm được | BLOCKED. Người quản lý chạy: `git ls-files image` và `git log --all --stat -- "*.xlsx" config.js` |
| Cho đăng ký tự do | Đã dặn tắt "Allow new users to sign up"; chưa xác nhận đã tắt | BLOCKED (cần xem Supabase Dashboard) |
| Phiên hết hạn | Không có `onAuthStateChange`; thao tác ghi báo lỗi thô | PARTIAL (lỗi T4) |
| Tài khoản bị vô hiệu hóa/xóa khi đang dùng | Token cũ có thể còn hiệu lực đến khi hết hạn; chưa kiểm | BLOCKED |
| Lộ thông tin nhạy cảm | Mật khẩu chung từng lộ trên ảnh Zalo (đã dặn đổi) | Cần xác nhận đã đổi |
| Frontend chỉ ẩn nút | Quyền thật ở RLS/trigger/RPC; kiểm trực tiếp bằng SQL | PASS-local |
| Thư viện CDN không có SRI | Rủi ro chuỗi cung ứng thấp-vừa | Chưa sửa |

Kết luận: phía database chắc theo kết quả thử cục bộ; phần còn mở là cấu hình Supabase thật, phiên đăng nhập, lịch sử Git.
