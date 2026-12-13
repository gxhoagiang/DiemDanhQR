-- ============================================================
-- NÂNG CẤP v12: NGÀY NGHỈ TOÀN BỘ + THAO TÁC NHIỀU BƯỚC CHẠY TRỌN GÓI
-- Không xóa, không đổi dữ liệu hiện có. Chạy lại nhiều lần không hỏng.
-- Cần chạy sau nang_cap_5.sql.
-- ============================================================

-- 1) Cài đặt hệ thống nhỏ (vd: cho phép tài khoản "Được sửa" quản lý ngày nghỉ)
create table if not exists app_settings (
  key   text primary key,
  value text not null default ''
);
alter table app_settings enable row level security;
revoke all on app_settings from anon, authenticated;
grant select on app_settings to authenticated;
drop policy if exists app_settings_read on app_settings;
create policy app_settings_read on app_settings for select to authenticated using (public.my_role() is not null);

create or replace function set_app_setting(p_key text, p_value text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Chỉ Admin được đổi cài đặt'; end if;
  if p_key not in ('editors_manage_holidays') then raise exception 'Cài đặt không hợp lệ'; end if;
  insert into public.app_settings(key, value) values (p_key, coalesce(p_value, ''))
    on conflict (key) do update set value = excluded.value;
end $$;

-- 2) Bảng ngày nghỉ toàn bộ (một dòng = một ngày hoặc một kỳ nghỉ nhiều ngày liên tiếp)
create table if not exists holidays (
  id          bigint generated always as identity primary key,
  start_date  date not null,
  end_date    date not null,
  title       text not null check (btrim(title) <> ''),
  reason      text not null default '',
  active      boolean not null default true,
  created_by  uuid,
  created_email text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (end_date >= start_date),
  check (end_date - start_date <= 366)
);
create index if not exists holidays_range_idx on holidays (start_date, end_date);

create or replace function can_manage_holidays() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or (
    public.my_role() = 'editor' and
    coalesce((select value from public.app_settings where key = 'editors_manage_holidays'), '') = 'true')
$$;

create or replace function is_holiday(p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.holidays where active and p_date between start_date and end_date)
$$;

alter table holidays enable row level security;
revoke all on holidays from anon, authenticated;
grant select, insert, update, delete on holidays to authenticated;
drop policy if exists holidays_read   on holidays;
drop policy if exists holidays_insert on holidays;
drop policy if exists holidays_update on holidays;
drop policy if exists holidays_delete on holidays;
create policy holidays_read   on holidays for select to authenticated using (public.my_role() is not null);
create policy holidays_insert on holidays for insert to authenticated with check (public.can_manage_holidays());
create policy holidays_update on holidays for update to authenticated using (public.can_manage_holidays()) with check (public.can_manage_holidays());
create policy holidays_delete on holidays for delete to authenticated using (public.can_manage_holidays());

-- không cho hai kỳ nghỉ đang áp dụng chồng lên nhau; ghi người tạo; cập nhật giờ sửa
create or replace function guard_holiday() returns trigger
language plpgsql security definer set search_path = '' as $$
declare clash record;
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_email := coalesce(auth.jwt() ->> 'email', '');
    new.created_at := now();
  else
    new.created_by := old.created_by; new.created_email := old.created_email; new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  new.title := btrim(new.title);
  if new.active then
    select * into clash from public.holidays h
     where h.active and h.id is distinct from new.id
       and h.start_date <= new.end_date and h.end_date >= new.start_date limit 1;
    if found then
      raise exception 'Trùng với kỳ nghỉ "%" (% đến %)', clash.title, to_char(clash.start_date, 'DD/MM/YYYY'), to_char(clash.end_date, 'DD/MM/YYYY');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists holidays_guard on holidays;
create trigger holidays_guard before insert or update on holidays for each row execute function guard_holiday();

drop trigger if exists audit_holidays on holidays;
create trigger audit_holidays after insert or update or delete on holidays for each row execute function log_change();

-- 3) Ngày nghỉ: không tạo buổi mới và không điểm danh mới (trừ Admin, vì Admin cần phục hồi dữ liệu).
--    Lịch sử điểm danh cũ KHÔNG bị xóa hay sửa.
create or replace function guard_holiday_mass() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() and public.is_holiday(new.mass_date)
     and (tg_op = 'INSERT' or new.mass_date is distinct from old.mass_date) then
    raise exception 'Ngày % là ngày nghỉ toàn bộ, không tạo buổi sinh hoạt', to_char(new.mass_date, 'DD/MM/YYYY');
  end if;
  return new;
end $$;
drop trigger if exists masses_holiday_guard on masses;
create trigger masses_holiday_guard before insert or update on masses for each row execute function guard_holiday_mass();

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
drop trigger if exists attendance_holiday_guard on attendance;
create trigger attendance_holiday_guard before insert on attendance for each row execute function guard_holiday_attendance();

-- 4) Xóa buổi + điểm danh của buổi: MỘT giao dịch (trước đây là 2 lệnh rời, lỗi giữa chừng sẽ mất điểm danh mà buổi vẫn còn)
create or replace function delete_mass(p_id bigint) returns jsonb
language plpgsql set search_path = '' as $$   -- chạy với quyền người gọi, RLS và chốt chặn vẫn áp dụng
declare n_att int; n_mass int;
begin
  delete from public.attendance where mass_id = p_id;
  get diagnostics n_att = row_count;
  delete from public.masses where id = p_id;
  get diagnostics n_mass = row_count;
  if n_mass = 0 then raise exception 'Không xóa được buổi (không có quyền hoặc buổi không tồn tại)'; end if;
  return jsonb_build_object('attendance_deleted', n_att);
end $$;

-- 5) Chuyển lớp / ngưng sinh hoạt nhiều em: tất cả hoặc không gì cả.
--    p_moves = [{"ids":[1,2], "class_name":"Lớp mới", "active":false, "end_date":"2026-12-13"}, ...]
--    khóa nào có trong phần tử thì mới được đổi; end_date "" nghĩa là xóa ngày nghỉ.
create or replace function apply_class_moves(p_moves jsonb) returns int
language plpgsql set search_path = '' as $$
declare m jsonb; ids bigint[]; n int; total int := 0;
begin
  if jsonb_typeof(p_moves) <> 'array' then raise exception 'Dữ liệu chuyển lớp không hợp lệ'; end if;
  for m in select * from jsonb_array_elements(p_moves) loop
    select array_agg(x::bigint) into ids from jsonb_array_elements_text(m->'ids') x;
    if ids is null then continue; end if;
    update public.students s set
      class_name = case when m ? 'class_name' then m->>'class_name' else s.class_name end,
      active     = case when m ? 'active'     then (m->>'active')::boolean else s.active end,
      end_date   = case when m ? 'end_date'   then nullif(m->>'end_date', '')::date else s.end_date end
    where s.id = any(ids);
    get diagnostics n = row_count;
    if n <> cardinality(ids) then
      raise exception 'Chỉ cập nhật được % / % em (không đủ quyền hoặc em không tồn tại), đã hoàn tác tất cả', n, cardinality(ids);
    end if;
    total := total + n;
  end loop;
  return total;
end $$;

-- 6) Phục hồi từ file sao lưu: học sinh + buổi + điểm danh trong MỘT giao dịch, chỉ thêm phần thiếu (Admin)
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

revoke all on function delete_mass(bigint), apply_class_moves(jsonb), restore_core(jsonb, jsonb, jsonb), set_app_setting(text, text),
  can_manage_holidays(), is_holiday(date), guard_holiday(), guard_holiday_mass(), guard_holiday_attendance() from public, anon;
grant execute on function delete_mass(bigint), apply_class_moves(jsonb), restore_core(jsonb, jsonb, jsonb), set_app_setting(text, text),
  can_manage_holidays(), is_holiday(date) to authenticated;
revoke all on function guard_holiday(), guard_holiday_mass(), guard_holiday_attendance() from authenticated;

notify pgrst, 'reload schema';
