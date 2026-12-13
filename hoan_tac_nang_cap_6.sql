-- Hoàn tác v12. Học sinh, buổi, điểm danh KHÔNG bị ảnh hưởng.
-- CẢNH BÁO: lệnh dưới xóa danh sách ngày nghỉ đã nhập (bảng holidays). Hãy sao lưu trước nếu cần.
drop trigger if exists masses_holiday_guard on masses;
drop trigger if exists attendance_holiday_guard on attendance;
drop trigger if exists audit_holidays on holidays;
drop table if exists holidays;
drop table if exists app_settings;
drop function if exists delete_mass(bigint);
drop function if exists apply_class_moves(jsonb);
drop function if exists restore_core(jsonb, jsonb, jsonb);
drop function if exists set_app_setting(text, text);
drop function if exists can_manage_holidays();
drop function if exists is_holiday(date);
drop function if exists guard_holiday();
drop function if exists guard_holiday_mass();
drop function if exists guard_holiday_attendance();
notify pgrst, 'reload schema';
