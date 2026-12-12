-- QUAY LẠI trước nâng cấp v10. Chỉ chạy khi cần.
-- CẢNH BÁO: lệnh này XÓA TOÀN BỘ bảng điểm, lịch sử điểm. Hãy xuất Excel các bảng điểm trước.
-- Học sinh, buổi, điểm danh KHÔNG bị đụng.
drop function if exists create_grade_sheet(text, text);
drop function if exists sync_grade_sheet(bigint);
drop function if exists number_grade_sheet(bigint, bigint[]);
drop function if exists set_grade_lock(bigint, boolean, text);
drop function if exists delete_student(bigint);
drop table if exists grade_history;
drop table if exists grade_scores;
drop table if exists grade_records;
drop table if exists grade_sheets;
drop function if exists guard_grade_score();
drop function if exists log_grade_score();
drop function if exists guard_grade_record();
notify pgrst, 'reload schema';
