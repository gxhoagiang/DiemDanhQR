-- ============================================================
-- NÂNG CẤP v14: ĐIỂM DANH KIỂM TRA Ở DATABASE + VÔ HIỆU HÓA THẺ QR
-- Không xóa, không đổi dữ liệu có sẵn. Chạy lại nhiều lần không hỏng.
-- Cần chạy sau nang_cap_6.sql.
-- ============================================================

-- 1) Cột bật/tắt thẻ QR (mặc định BẬT cho mọi em). Mã HS và thẻ đã in giữ nguyên.
alter table students add column if not exists qr_enabled boolean not null default true;

-- 2) Chỉ Admin được bật/tắt thẻ QR (tài khoản "Được sửa" không đổi được, kể cả gọi trực tiếp database)
create or replace function guard_student_identity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.code is distinct from old.code then
    raise exception 'Không được đổi mã học sinh (mã gắn với thẻ QR đã phát)';
  end if;
  if new.id is distinct from old.id then
    raise exception 'Không được đổi id học sinh';
  end if;
  if new.qr_enabled is distinct from old.qr_enabled and not public.is_admin() then
    raise exception 'Chỉ Admin được bật/tắt thẻ QR';
  end if;
  return new;
end $$;

-- 3) Luật điểm danh ở database (áp dụng cho MỌI vai trò, kể cả Admin; chỉ bỏ qua khi đang phục hồi dữ liệu):
--    - em đã ngưng sinh hoạt: không điểm danh (trừ buổi diễn ra trước hoặc đúng ngày ngưng)
--    - thẻ QR bị vô hiệu hóa: chỉ điểm danh tay có ghi chú
--    - buổi chưa diễn ra: không điểm danh
--    - ngày nghỉ toàn bộ: không điểm danh
create or replace function guard_holiday_attendance() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d date; s record; vn date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' then return new; end if;  -- chỉ restore_core đặt giá trị này
  select mass_date into d from public.masses where id = new.mass_id;
  select active, end_date, qr_enabled, full_name into s from public.students where id = new.student_id;
  if d is null or s is null then return new; end if;  -- khóa ngoại sẽ báo lỗi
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

-- 4) Phục hồi: đánh dấu "đang phục hồi" trong đúng giao dịch này để dữ liệu cũ (buổi nghỉ, em đã ngưng...) vào lại được
create or replace function restore_core(p_students jsonb, p_masses jsonb, p_attendance jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare a int; b int; c int;
begin
  if not public.is_admin() then raise exception 'Chỉ Admin được phục hồi dữ liệu'; end if;
  perform set_config('app.restoring', '1', true);   -- true = chỉ trong giao dịch này

  insert into public.students (code, saint_name, full_name, birth_date, gender, class_name, active, start_date, end_date, area, birth_text, qr_enabled)
  select upper(btrim(r.code)), coalesce(r.saint_name,''), r.full_name, r.birth_date, coalesce(r.gender,''), r.class_name,
         coalesce(r.active, true), r.start_date, r.end_date, coalesce(r.area,''), coalesce(r.birth_text,''), coalesce(r.qr_enabled, true)
  from jsonb_to_recordset(coalesce(p_students, '[]'::jsonb)) as r(code text, saint_name text, full_name text, birth_date date, gender text,
       class_name text, active boolean, start_date date, end_date date, area text, birth_text text, qr_enabled boolean)
  where btrim(coalesce(r.code,'')) <> '' and btrim(coalesce(r.full_name,'')) <> ''
  on conflict (code) do nothing;
  get diagnostics a = row_count;

  insert into public.masses (mass_date, title, kind, closed_at)
  select r.mass_date, btrim(r.title), coalesce(nullif(r.kind,''), 'Lễ'), r.closed_at
  from jsonb_to_recordset(coalesce(p_masses, '[]'::jsonb)) as r(mass_date date, title text, kind text, closed_at timestamptz)
  where r.mass_date is not null and btrim(coalesce(r.title,'')) <> ''
  on conflict (mass_date, title) do nothing;
  get diagnostics b = row_count;

  insert into public.attendance (mass_id, student_id, scanned_at, scanned_by, note)
  select m.id, s.id, coalesce(r.scanned_at, now()), coalesce(r.scanned_by,''), coalesce(r.note,'')
  from jsonb_to_recordset(coalesce(p_attendance, '[]'::jsonb)) as r(code text, mass_date date, title text, scanned_at timestamptz, scanned_by text, note text)
  join public.students s on s.code = upper(btrim(r.code))
  join public.masses m on m.mass_date = r.mass_date and m.title = btrim(r.title)
  on conflict (mass_id, student_id) do nothing;
  get diagnostics c = row_count;

  return jsonb_build_object('students', a, 'masses', b, 'attendance', c);
end $$;

revoke all on function guard_student_identity(), guard_holiday_attendance() from public, anon, authenticated;
revoke all on function restore_core(jsonb, jsonb, jsonb) from public, anon;
grant execute on function restore_core(jsonb, jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
