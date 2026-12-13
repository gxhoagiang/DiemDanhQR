-- ============================================================
-- NÂNG CẤP v11: SIẾT BẢO MẬT (kết quả kiểm toán)
-- Không xóa, không đổi dữ liệu. Chạy lại nhiều lần không hỏng.
-- Cần chạy sau nang_cap_4.sql.
-- ============================================================

-- 1) Mã học sinh và id không bao giờ đổi (mã gắn với thẻ QR đã phát).
--    Trước đây tài khoản "Được sửa" đổi được cột code bằng gọi trực tiếp database.
create or replace function guard_student_identity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.code is distinct from old.code then
    raise exception 'Không được đổi mã học sinh (mã gắn với thẻ QR đã phát)';
  end if;
  if new.id is distinct from old.id then
    raise exception 'Không được đổi id học sinh';
  end if;
  return new;
end $$;

drop trigger if exists students_identity_guard on students;
create trigger students_identity_guard before update on students
  for each row execute function guard_student_identity();

-- 2) Người chưa đăng nhập (anon) không được gọi bất kỳ hàm nào.
--    Hàm trigger không cần ai gọi trực tiếp.
revoke all on function guard_student_identity(), guard_closed_attendance(), guard_closed_mass(),
  guard_grade_record(), guard_grade_score(), log_grade_score(), log_change() from public, anon, authenticated;
revoke all on function my_role(), is_admin() from public, anon;
grant execute on function my_role(), is_admin() to authenticated;

-- 3) Lưu đủ thông tin trong file danh sách: cột "Khu" và ngày sinh chưa đủ (vd .../10/2019).
alter table students add column if not exists area       text not null default '';
alter table students add column if not exists birth_text text not null default '';

notify pgrst, 'reload schema';
