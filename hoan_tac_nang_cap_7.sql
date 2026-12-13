-- Quay lại trước nang_cap_7.sql. KHÔNG xóa dữ liệu; cột qr_enabled được giữ lại (vô hại, web cũ không dùng).
create or replace function guard_student_identity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.code is distinct from old.code then raise exception 'Không được đổi mã học sinh (mã gắn với thẻ QR đã phát)'; end if;
  if new.id is distinct from old.id then raise exception 'Không được đổi id học sinh'; end if;
  return new;
end $$;

create or replace function guard_holiday_attendance() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d date;
begin
  if not public.is_admin() then
    select mass_date into d from public.masses where id = new.mass_id;
    if d is not null and public.is_holiday(d) then
      raise exception 'Ngày % là ngày nghỉ toàn bộ, không điểm danh', to_char(d, 'DD/MM/YYYY');
    end if;
  end if;
  return new;
end $$;

create or replace function restore_core(p_students jsonb, p_masses jsonb, p_attendance jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare a int; b int; c int;
begin
  if not public.is_admin() then raise exception 'Chỉ Admin được phục hồi dữ liệu'; end if;
  insert into public.students (code, saint_name, full_name, birth_date, gender, class_name, active, start_date, end_date, area, birth_text)
  select upper(btrim(r.code)), coalesce(r.saint_name,''), r.full_name, r.birth_date, coalesce(r.gender,''), r.class_name,
         coalesce(r.active, true), r.start_date, r.end_date, coalesce(r.area,''), coalesce(r.birth_text,'')
  from jsonb_to_recordset(coalesce(p_students, '[]'::jsonb)) as r(code text, saint_name text, full_name text, birth_date date, gender text,
       class_name text, active boolean, start_date date, end_date date, area text, birth_text text)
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

notify pgrst, 'reload schema';
