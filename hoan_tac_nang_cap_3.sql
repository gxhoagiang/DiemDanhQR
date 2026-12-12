-- QUAY LẠI trước nâng cấp v9. Chỉ chạy khi cần.
-- Xóa: nhật ký thao tác, ngày vào/nghỉ sinh hoạt, trạng thái kết thúc buổi. Dữ liệu học sinh, buổi, điểm danh KHÔNG bị đụng.
-- Hãy tải "Sao lưu đầy đủ" trước khi chạy. Sau đó dùng lại web bản v8.
drop trigger if exists audit_students   on students;
drop trigger if exists audit_masses     on masses;
drop trigger if exists audit_attendance on attendance;
drop trigger if exists attendance_guard on attendance;
drop trigger if exists mass_guard       on masses;
drop function if exists log_change();
drop function if exists guard_closed_attendance();
drop function if exists guard_closed_mass();
drop function if exists fix_student_sequence();
drop table if exists audit_log;
alter table students drop column if exists start_date;
alter table students drop column if exists end_date;
alter table masses   drop column if exists closed_at;
alter table masses   drop column if exists closed_by;
notify pgrst, 'reload schema';
