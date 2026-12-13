-- Hoàn tác v11: chỉ bỏ khóa đổi mã học sinh. (Các lệnh thu hồi quyền anon nên giữ nguyên.)
drop trigger if exists students_identity_guard on students;
drop function if exists guard_student_identity();
-- Hai cột students.area (Khu) và students.birth_text chứa dữ liệu bạn nhập nên KHÔNG bị xóa. Nếu thật sự muốn bỏ:
--   alter table students drop column area, drop column birth_text;
notify pgrst, 'reload schema';
