-- Nâng cấp v9. Chạy MỘT lần trong Supabase > SQL Editor (chạy lại cũng không hỏng).
-- Chỉ THÊM cột, bảng, hàm. Không xóa và không sửa dữ liệu đang có.
-- Đã có file hoan_tac_nang_cap_3.sql để quay lại nếu cần.

-- 1. Ngày vào / ngày nghỉ sinh hoạt (em cũ để trống = tính từ đầu)
alter table students add column if not exists start_date date;
alter table students add column if not exists end_date   date;
alter table students alter column start_date set default ((now() at time zone 'Asia/Ho_Chi_Minh')::date);

-- 2. Kết thúc buổi: có closed_at nghĩa là đã khóa điểm danh
alter table masses add column if not exists closed_at timestamptz;
alter table masses add column if not exists closed_by uuid;

-- Buổi đã kết thúc: chỉ Admin được thêm/xóa điểm danh, sửa buổi hoặc mở lại buổi
create or replace function guard_closed_attendance() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare closed timestamptz;
begin
  select closed_at into closed from public.masses
   where id = (case when tg_op = 'DELETE' then old.mass_id else new.mass_id end);
  if closed is not null and not public.is_admin() then
    raise exception 'Buổi này đã kết thúc, chỉ Admin được sửa điểm danh';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists attendance_guard on attendance;
create trigger attendance_guard before insert or delete on attendance
  for each row execute function guard_closed_attendance();

create or replace function guard_closed_mass() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.closed_at is not null and not public.is_admin() then
    raise exception 'Buổi này đã kết thúc, chỉ Admin được sửa hoặc mở lại';
  end if;
  if old.closed_at is null and new.closed_at is not null then new.closed_by := auth.uid(); end if;
  if new.closed_at is null then new.closed_by := null; end if;
  return new;
end $$;

drop trigger if exists mass_guard on masses;
create trigger mass_guard before update on masses
  for each row execute function guard_closed_mass();

-- 3. Nhật ký thao tác: database tự ghi, web không sửa hay xóa được, chỉ Admin được đọc
create table if not exists audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  user_id    uuid,
  email      text not null default '',
  action     text not null,
  table_name text not null,
  row_id     text not null default '',
  detail     jsonb not null default '{}'
);
alter table audit_log enable row level security;
revoke all on audit_log from anon, authenticated;
grant select on audit_log to authenticated;
drop policy if exists "admin read" on audit_log;
create policy "admin read" on audit_log for select to authenticated using (is_admin());

create or replace function log_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare r jsonb; d jsonb; rid text;
begin
  if tg_op = 'DELETE' then r := to_jsonb(old); else r := to_jsonb(new); end if;
  rid := case tg_table_name when 'attendance' then (r->>'mass_id') || '/' || (r->>'student_id') else r->>'id' end;
  if tg_op = 'UPDATE' then
    -- chỉ ghi những cột thật sự thay đổi
    select coalesce(jsonb_object_agg(n.key, jsonb_build_object('từ', o.value, 'thành', n.value)), '{}'::jsonb)
      into d
      from jsonb_each(to_jsonb(new)) n join jsonb_each(to_jsonb(old)) o using (key)
     where n.value is distinct from o.value;
    if d = '{}'::jsonb then return null; end if;
  else
    d := r;
  end if;
  insert into public.audit_log (user_id, email, action, table_name, row_id, detail)
  values (auth.uid(), coalesce(auth.jwt() ->> 'email', ''), tg_op, tg_table_name, rid, d);
  return null;
end $$;

drop trigger if exists audit_students   on students;
drop trigger if exists audit_masses     on masses;
drop trigger if exists audit_attendance on attendance;
create trigger audit_students   after insert or update or delete on students   for each row execute function log_change();
create trigger audit_masses     after insert or update or delete on masses     for each row execute function log_change();
create trigger audit_attendance after insert or update or delete on attendance for each row execute function log_change();

-- 4. Sau khi phục hồi dữ liệu: cho mã HS mới tiếp nối sau mã lớn nhất (chỉ Admin)
create or replace function fix_student_sequence() returns void
language plpgsql security definer set search_path = ''
as $$
declare top int;
begin
  if not public.is_admin() then raise exception 'Chỉ Admin được dùng'; end if;
  select max(substring(code from 3)::int) into top from public.students where code ~ '^HS[0-9]+$';
  if top is null then perform setval('public.student_code_seq', 1, false);
  else perform setval('public.student_code_seq', top, true); end if;
end $$;
revoke all on function fix_student_sequence() from public, anon;
grant execute on function fix_student_sequence() to authenticated;

notify pgrst, 'reload schema';
