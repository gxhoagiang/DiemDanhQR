-- Nâng cấp: 3 cấp tài khoản. Chạy 1 lần trong SQL Editor, SAU supabase.sql.
-- Không xóa học sinh, buổi lễ hay lượt điểm danh. Chạy lại cũng không sao.
-- admin = toàn quyền | editor = điểm danh và sửa | viewer = chỉ xem

create table if not exists members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role    text not null check (role in ('admin', 'editor', 'viewer'))
);

-- Những ai đang là Admin thì vẫn là Admin
insert into members (user_id, role)
select user_id, 'admin' from admins
on conflict (user_id) do nothing;

alter table members enable row level security;  -- không có luật = chỉ đọc qua hàm bên dưới
revoke all on members from anon, authenticated;

-- Người đang đăng nhập thuộc cấp nào? (không có = null)
create or replace function my_role() returns text
language sql security definer set search_path = ''
as $$
  select role from public.members where user_id = auth.uid();
$$;

create or replace function is_admin() returns boolean
language sql security definer set search_path = ''
as $$
  select coalesce(public.my_role() = 'admin', false);
$$;

-- Thay luật cũ bằng luật theo cấp
drop policy if exists "admin" on students;
drop policy if exists "admin" on masses;
drop policy if exists "admin" on attendance;
drop policy if exists "read"   on students;
drop policy if exists "add"    on students;
drop policy if exists "edit"   on students;
drop policy if exists "read"   on masses;
drop policy if exists "add"    on masses;
drop policy if exists "edit"   on masses;
drop policy if exists "remove" on masses;
drop policy if exists "read"   on attendance;
drop policy if exists "add"    on attendance;
drop policy if exists "remove" on attendance;

create policy "read" on students for select to authenticated using (my_role() is not null);
create policy "add"  on students for insert to authenticated with check (my_role() in ('admin', 'editor'));
create policy "edit" on students for update to authenticated
  using (my_role() in ('admin', 'editor')) with check (my_role() in ('admin', 'editor'));

create policy "read"   on masses for select to authenticated using (my_role() is not null);
create policy "add"    on masses for insert to authenticated with check (my_role() in ('admin', 'editor'));
create policy "edit"   on masses for update to authenticated
  using (my_role() in ('admin', 'editor')) with check (my_role() in ('admin', 'editor'));
create policy "remove" on masses for delete to authenticated using (is_admin());

create policy "read"   on attendance for select to authenticated using (my_role() is not null);
create policy "add"    on attendance for insert to authenticated with check (my_role() in ('admin', 'editor'));
create policy "remove" on attendance for delete to authenticated using (my_role() in ('admin', 'editor'));

-- Chỉ Admin: xem danh sách tài khoản
create or replace function list_accounts() returns table (email text, role text)
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Chỉ Admin được xem'; end if;
  return query
    select u.email::text, m.role
    from auth.users u left join public.members m on m.user_id = u.id
    order by u.email;
end $$;

-- Chỉ Admin: đổi cấp của một tài khoản ('none' = khóa)
create or replace function set_role(p_email text, p_role text) returns void
language plpgsql security definer set search_path = ''
as $$
declare target uuid;
begin
  if not public.is_admin() then raise exception 'Chỉ Admin được đổi quyền'; end if;
  select id into target from auth.users where email = p_email;
  if target is null then raise exception 'Không có tài khoản này'; end if;
  -- không cho tự hạ quyền, để luôn còn ít nhất 1 Admin
  if target = auth.uid() then raise exception 'Không thể tự đổi quyền của mình'; end if;
  if p_role = 'none' then
    delete from public.members where user_id = target;
  else
    insert into public.members (user_id, role) values (target, p_role)
    on conflict (user_id) do update set role = excluded.role;
  end if;
end $$;

revoke execute on function list_accounts(), set_role(text, text) from public, anon;
grant execute on function list_accounts(), set_role(text, text), my_role(), is_admin() to authenticated;
