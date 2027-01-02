# Kiến trúc hệ thống (khảo sát từ mã nguồn v12, chưa deploy)
Trạng thái: do đọc code và chạy thử cục bộ. Đã đối chiếu cấu trúc database, RLS, quyền và hàm RPC trên Supabase thật ở chế độ chỉ đọc (01/01/2027); luồng giao diện chưa thử trên Supabase thật.

## Thành phần
- Giao diện tĩnh trên GitHub Pages (repo công khai): `index.html` (374 dòng), `style.css` (243), `app.js` (2449, một file, không build). Thư viện tải từ CDN: supabase-js, html5-qrcode, qrcodejs, SheetJS, ExcelJS.
- Backend: Supabase (PostgreSQL + Auth + RLS). Web chỉ có khóa publishable trong `config.js` (không đưa vào repo/zip). Không có server riêng, không có Storage.
- Phân quyền: bảng `admins` + hàm `my_role()` / `is_admin()`; vai trò admin/editor/viewer. Giao diện ẩn nút theo vai trò (CSS `need-edit`/`need-admin`), quyền thật nằm ở RLS và trigger.

## Bảng dữ liệu
students, masses, attendance, admins, audit_log, grade_sheets, grade_records, grade_scores, grade_history, app_settings (v12), holidays (v12).

## Hàm RPC (security definer, search_path rỗng)
my_role, set_role, list_accounts, delete_student, các hàm điểm (create_grade_sheet, sync_grade_sheet, number_grade_sheet, set_grade_lock), fix_student_sequence, set_app_setting, is_holiday, can_manage_holidays.
RPC security invoker (v12, vẫn chịu RLS): delete_mass, apply_class_moves, restore_core.

## Trigger
log_change (nhật ký, nhiều bảng), guard_closed_attendance / guard_closed_mass (buổi đã kết thúc), grade_scores_guard/log, holidays_guard, masses_holiday_guard, attendance_holiday_guard, chặn sửa mã học sinh (v11).

## Bố cục app.js (theo tiêu đề trong file)
1 Kết nối/công cụ (dòng 1) · 2 Đăng nhập (142) · 3 Buổi lễ (192) · 4 Điểm danh/quét (315) · 5 Học sinh + thẻ QR (480) · Nhập Excel (709) · Nhập lịch (818) · Chuyển lớp (896) · Thống kê (1029) · Báo cáo tháng (1128) · Tài khoản (1321) · Nhật ký (1346) · Sao lưu/phục hồi (1368) · Xóa học sinh (1563) · Điểm giáo lý (1580) · Đổi mật khẩu (2255) · Ngày nghỉ (2269) · Chuyển tab (2421) · Khởi động (2437).
Dữ liệu dùng chung: biến toàn cục `students`, `masses`, `holidays`, `role`. Mọi lỗi database đi qua `run()`.

## Migration SQL (chạy theo thứ tự)
supabase.sql → phan_quyen.sql → nang_cap.sql → nang_cap_2..6.sql. Mỗi file chạy lại được. Có hoan_tac_nang_cap_3..6.sql.
