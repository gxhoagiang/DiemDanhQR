-- nang_cap_13.sql  (ĐỀ XUẤT – CHƯA CHẠY TRÊN SUPABASE THẬT; chỉ chạy sau khi người quản lý duyệt)
-- Lý do: Supabase Advisor (kiểm 01/01/2027, mục Performance) báo 2 khóa ngoại chưa có index:
--   attendance.student_id  và  grade_records.student_id.
-- Tác dụng: tra cứu/xóa theo học sinh (hồ sơ học sinh, Admin xóa học sinh) không phải quét cả bảng.
-- Hiện dữ liệu nhỏ (khoảng 1.000 lượt điểm danh) nên chưa chậm; đây là việc phòng xa, không gấp.
-- Chỉ THÊM index: không đổi dữ liệu, không đổi cột, policy, trigger hay hàm. Chạy lại nhiều lần không hỏng.
create index if not exists attendance_student_id_idx on public.attendance (student_id);
create index if not exists grade_records_student_id_idx on public.grade_records (student_id);
