-- hoan_tac_nang_cap_12.sql  (ĐỀ XUẤT – CHƯA CHẠY Ở ĐÂU)
-- Quay lại trước nang_cap_12.sql. KHÔNG xóa dữ liệu học sinh/điểm danh.
create or replace function guard_holiday_attendance() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d date; s record; vn date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' then return new; end if;
  select mass_date into d from public.masses where id = new.mass_id;
  select active, end_date, qr_enabled, full_name into s from public.students where id = new.student_id;
  if d is null or s is null then return new; end if;
  if d > vn then raise exception 'Buổi % chưa diễn ra, chưa điểm danh được', to_char(d, 'DD/MM/YYYY'); end if;
  if public.is_holiday(d) then raise exception 'Ngày % là ngày nghỉ toàn bộ, không điểm danh', to_char(d, 'DD/MM/YYYY'); end if;
  if not s.active and not (s.end_date is not null and d <= s.end_date) then
    raise exception '% đã ngưng sinh hoạt, không điểm danh', s.full_name;
  end if;
  if not s.qr_enabled and btrim(coalesce(new.note, '')) = '' then
    raise exception 'Thẻ QR của % đã bị vô hiệu hóa. Hãy điểm danh tay và ghi lý do', s.full_name;
  end if;
  return new;
end $$;
revoke all on function guard_holiday_attendance() from public, anon, authenticated;

drop function if exists public.schema_level();
drop table if exists public.schema_migrations;   -- chỉ chứa nhật ký phiên bản, không phải dữ liệu nghiệp vụ
notify pgrst, 'reload schema';
