-- Nâng cấp v10: Quản lý điểm giáo lý + Admin xóa học sinh.
-- Chạy MỘT lần trong Supabase > SQL Editor, SAU nang_cap_3.sql. Chạy lại cũng không hỏng.
-- Chỉ THÊM bảng và hàm mới. Không đụng dữ liệu học sinh, buổi, điểm danh đang có.
-- Quay lại: hoan_tac_nang_cap_4.sql (nhớ xuất Excel bảng điểm trước vì file đó xóa luôn điểm).

-- =====================================================================
-- 1. Bảng điểm = (năm học, lớp). Điểm lưu từng ô: cột 1-30 Bài, 31-34 KTTX, 35 GK, 36 CK
--    Ô chưa nhập = KHÔNG có dòng (khác với điểm 0 là một dòng có value = 0).
-- =====================================================================
create table if not exists grade_sheets (
  id          bigint generated always as identity primary key,
  school_year text not null check (school_year ~ '^[0-9]{4}-[0-9]{4}$'),
  class_name  text not null check (length(trim(class_name)) > 0),
  locked_at   timestamptz,
  locked_by   uuid,
  created_at  timestamptz not null default now(),
  unique (school_year, class_name)
);

create table if not exists grade_records (
  id         bigint generated always as identity primary key,
  sheet_id   bigint not null references grade_sheets(id) on delete restrict,
  student_id bigint not null references students(id)     on delete restrict,
  sbd        text   not null default '',
  unique (sheet_id, student_id)
);
-- SBD không trùng trong cùng một bảng điểm (SBD trống thì không tính)
create unique index if not exists grade_records_sbd_uq on grade_records (sheet_id, sbd) where sbd <> '';

create table if not exists grade_scores (
  record_id  bigint   not null references grade_records(id) on delete restrict,
  col        smallint not null check (col between 1 and 36),
  value      numeric(4, 2) not null check (value >= 0 and value <= 10),
  updated_at timestamptz  not null default now(),
  primary key (record_id, col)
);

create table if not exists grade_history (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  user_id    uuid,
  email      text not null default '',
  kind       text not null check (kind in ('create', 'score', 'sbd', 'lock', 'unlock')),
  sheet_id   bigint,
  record_id  bigint,
  student_id bigint,
  col        smallint,
  old_value  text,
  new_value  text,
  note       text not null default ''
);
create index if not exists grade_history_sheet on grade_history (sheet_id, id desc);

-- =====================================================================
-- 2. Phân quyền (kiểm tra ở database, không chỉ ẩn nút)
--    Admin và "Được sửa": xem và nhập điểm. "Chỉ xem": không thấy điểm.
--    Tạo bảng, đánh SBD, khóa: chỉ Admin, qua các hàm bên dưới.
-- =====================================================================
alter table grade_sheets  enable row level security;
alter table grade_records enable row level security;
alter table grade_scores  enable row level security;
alter table grade_history enable row level security;

revoke all on grade_sheets, grade_records, grade_scores, grade_history from public, anon, authenticated;
grant select                         on grade_sheets  to authenticated;
grant select, update                 on grade_records to authenticated;
grant select, insert, update, delete on grade_scores  to authenticated;
grant select                         on grade_history to authenticated;

drop policy if exists "sheets read"  on grade_sheets;
drop policy if exists "records read" on grade_records;
drop policy if exists "records sbd"  on grade_records;
drop policy if exists "scores read"  on grade_scores;
drop policy if exists "scores write" on grade_scores;
drop policy if exists "scores edit"  on grade_scores;
drop policy if exists "scores del"   on grade_scores;
drop policy if exists "history read" on grade_history;

create policy "sheets read"  on grade_sheets  for select to authenticated using (public.my_role() in ('admin', 'editor'));
create policy "records read" on grade_records for select to authenticated using (public.my_role() in ('admin', 'editor'));
create policy "records sbd"  on grade_records for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "scores read"  on grade_scores  for select to authenticated using (public.my_role() in ('admin', 'editor'));
create policy "scores write" on grade_scores  for insert to authenticated with check (public.my_role() in ('admin', 'editor'));
create policy "scores edit"  on grade_scores  for update to authenticated using (public.my_role() in ('admin', 'editor')) with check (public.my_role() in ('admin', 'editor'));
create policy "scores del"   on grade_scores  for delete to authenticated using (public.my_role() in ('admin', 'editor'));
create policy "history read" on grade_history for select to authenticated using (public.is_admin());

-- =====================================================================
-- 3. Khóa bảng điểm + ghi lịch sử (database tự làm, web không tắt được)
-- =====================================================================
create or replace function guard_grade_score() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare locked timestamptz; rec bigint;
begin
  rec := case when tg_op = 'DELETE' then old.record_id else new.record_id end;
  select s.locked_at into locked
    from public.grade_records r join public.grade_sheets s on s.id = r.sheet_id
   where r.id = rec;
  if locked is not null then
    raise exception 'Bảng điểm đã khóa. Admin cần mở khóa trước khi sửa điểm.';
  end if;
  if tg_op = 'UPDATE' then
    if new.record_id <> old.record_id or new.col <> old.col then
      raise exception 'Không được đổi học sinh hoặc cột của một ô điểm.';
    end if;
    new.updated_at := now();
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists grade_scores_guard on grade_scores;
create trigger grade_scores_guard before insert or update or delete on grade_scores
  for each row execute function guard_grade_score();

create or replace function log_grade_score() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare r public.grade_records;
begin
  select * into r from public.grade_records
   where id = (case when tg_op = 'DELETE' then old.record_id else new.record_id end);
  if tg_op = 'UPDATE' and new.value is not distinct from old.value then return null; end if;
  insert into public.grade_history (user_id, email, kind, sheet_id, record_id, student_id, col, old_value, new_value)
  values (auth.uid(), coalesce(auth.jwt() ->> 'email', ''), 'score', r.sheet_id, r.id, r.student_id,
          case when tg_op = 'DELETE' then old.col else new.col end,
          case when tg_op = 'INSERT' then null else old.value::text end,
          case when tg_op = 'DELETE' then null else new.value::text end);
  return null;
end $$;

drop trigger if exists grade_scores_log on grade_scores;
create trigger grade_scores_log after insert or update or delete on grade_scores
  for each row execute function log_grade_score();

-- Đổi SBD: chỉ khi bảng chưa khóa, và được ghi lịch sử
create or replace function guard_grade_record() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare locked timestamptz;
begin
  if new.sheet_id <> old.sheet_id or new.student_id <> old.student_id then
    raise exception 'Không được đổi học sinh hoặc bảng của một dòng điểm.';
  end if;
  if new.sbd is distinct from old.sbd then
    select locked_at into locked from public.grade_sheets where id = new.sheet_id;
    if locked is not null then raise exception 'Bảng điểm đã khóa, không đổi SBD được.'; end if;
    insert into public.grade_history (user_id, email, kind, sheet_id, record_id, student_id, old_value, new_value)
    values (auth.uid(), coalesce(auth.jwt() ->> 'email', ''), 'sbd', new.sheet_id, new.id, new.student_id, old.sbd, new.sbd);
  end if;
  return new;
end $$;

drop trigger if exists grade_records_guard on grade_records;
create trigger grade_records_guard before update on grade_records
  for each row execute function guard_grade_record();

-- =====================================================================
-- 4. Các hàm chỉ Admin dùng được
-- =====================================================================
-- Tạo bảng điểm cho một lớp: lấy các em đang sinh hoạt của lớp đó
create or replace function create_grade_sheet(p_year text, p_class text) returns bigint
language plpgsql security definer set search_path = ''
as $$
declare sid bigint; n int;
begin
  if not public.is_admin() then raise exception 'Chỉ Admin được tạo bảng điểm'; end if;
  insert into public.grade_sheets (school_year, class_name) values (p_year, trim(p_class)) returning id into sid;
  insert into public.grade_records (sheet_id, student_id)
    select sid, id from public.students where class_name = trim(p_class) and active;
  get diagnostics n = row_count;
  insert into public.grade_history (user_id, email, kind, sheet_id, note)
  values (auth.uid(), coalesce(auth.jwt() ->> 'email', ''), 'create', sid, 'Tạo bảng điểm ' || p_year || ' - ' || trim(p_class) || ' với ' || n || ' em');
  return sid;
end $$;

-- Thêm các em mới của lớp vào bảng đã có (không xóa em nào, không đụng điểm cũ)
create or replace function sync_grade_sheet(p_sheet bigint) returns int
language plpgsql security definer set search_path = ''
as $$
declare s public.grade_sheets; n int;
begin
  if not public.is_admin() then raise exception 'Chỉ Admin được thêm học sinh vào bảng điểm'; end if;
  select * into s from public.grade_sheets where id = p_sheet;
  if s.id is null then raise exception 'Không tìm thấy bảng điểm'; end if;
  if s.locked_at is not null then raise exception 'Bảng điểm đã khóa'; end if;
  insert into public.grade_records (sheet_id, student_id)
    select s.id, st.id from public.students st
     where st.class_name = s.class_name and st.active
       and not exists (select 1 from public.grade_records r where r.sheet_id = s.id and r.student_id = st.id);
  get diagnostics n = row_count;
  return n;
end $$;

-- Đánh SBD tự động theo thứ tự danh sách p_ids (001, 002, ...)
create or replace function number_grade_sheet(p_sheet bigint, p_ids bigint[]) returns int
language plpgsql security definer set search_path = ''
as $$
declare locked timestamptz; n int;
begin
  if not public.is_admin() then raise exception 'Chỉ Admin được đánh SBD'; end if;
  select locked_at into locked from public.grade_sheets where id = p_sheet;
  if locked is not null then raise exception 'Bảng điểm đã khóa'; end if;
  if exists (select 1 from unnest(p_ids) i where not exists
        (select 1 from public.grade_records r where r.id = i and r.sheet_id = p_sheet)) then
    raise exception 'Danh sách có dòng không thuộc bảng điểm này';
  end if;
  update public.grade_records set sbd = '' where sheet_id = p_sheet;
  update public.grade_records r set sbd = lpad(o.n::text, 3, '0')
    from unnest(p_ids) with ordinality as o(id, n) where r.id = o.id;
  get diagnostics n = row_count;
  return n;
end $$;

-- Khóa / mở khóa. Mở khóa bắt buộc có lý do, được ghi lịch sử.
create or replace function set_grade_lock(p_sheet bigint, p_lock boolean, p_reason text default '') returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Chỉ Admin được khóa hoặc mở khóa'; end if;
  if not p_lock and length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Mở khóa cần ghi lý do'; end if;
  if p_lock then
    update public.grade_sheets set locked_at = now(), locked_by = auth.uid() where id = p_sheet and locked_at is null;
  else
    update public.grade_sheets set locked_at = null, locked_by = null where id = p_sheet and locked_at is not null;
  end if;
  insert into public.grade_history (user_id, email, kind, sheet_id, note)
  values (auth.uid(), coalesce(auth.jwt() ->> 'email', ''), case when p_lock then 'lock' else 'unlock' end, p_sheet, coalesce(p_reason, ''));
end $$;

-- Xóa học sinh (Admin). Xóa luôn lượt điểm danh của em đó. Từ chối nếu em đã có điểm.
create or replace function delete_student(p_id bigint) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare scode text; n_att int; n_scores int;
begin
  if not public.is_admin() then raise exception 'Chỉ Admin được xóa học sinh'; end if;
  select code into scode from public.students where id = p_id;
  if scode is null then raise exception 'Không tìm thấy học sinh'; end if;
  select count(*) into n_scores from public.grade_scores gs
    join public.grade_records gr on gr.id = gs.record_id where gr.student_id = p_id;
  if n_scores > 0 then
    raise exception 'Em % đã có % ô điểm nên không xóa được. Hãy dùng "Ngưng sinh hoạt".', scode, n_scores;
  end if;
  delete from public.attendance where student_id = p_id;
  get diagnostics n_att = row_count;
  delete from public.grade_records where student_id = p_id;
  delete from public.students where id = p_id;
  return jsonb_build_object('code', scode, 'attendance_deleted', n_att);
end $$;

revoke all on function create_grade_sheet(text, text), sync_grade_sheet(bigint), number_grade_sheet(bigint, bigint[]),
              set_grade_lock(bigint, boolean, text), delete_student(bigint) from public, anon;
grant execute on function create_grade_sheet(text, text), sync_grade_sheet(bigint), number_grade_sheet(bigint, bigint[]),
              set_grade_lock(bigint, boolean, text), delete_student(bigint) to authenticated;

notify pgrst, 'reload schema';
