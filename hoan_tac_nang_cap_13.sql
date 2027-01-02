-- Hoàn tác nang_cap_13: chỉ xóa 2 index vừa thêm. Không ảnh hưởng dữ liệu.
drop index if exists public.attendance_student_id_idx;
drop index if exists public.grade_records_student_id_idx;
