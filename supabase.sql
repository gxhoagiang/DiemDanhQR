-- Chạy toàn bộ file này MỘT lần trong Supabase > SQL Editor

-- Bộ đếm để tự cấp mã HS0001, HS0002, ...
create sequence student_code_seq;

create table students (
  id         bigint generated always as identity primary key,
  code       text not null unique
             default 'HS' || lpad(nextval('student_code_seq')::text, 4, '0'),
  saint_name text not null default '',
  full_name  text not null check (trim(full_name) <> ''),
  class_name text not null default '',
  birth_date date,
  gender     text not null default '' check (gender in ('', 'Nam', 'Nữ')),
  active     boolean not null default true
);

create table masses (
  id        bigint generated always as identity primary key,
  mass_date date not null,
  title     text not null,
  unique (mass_date, title)
);

create table attendance (
  mass_id    bigint not null references masses(id),
  student_id bigint not null references students(id),
  scanned_at timestamptz not null default now(),
  primary key (mass_id, student_id)  -- mỗi em chỉ 1 lần mỗi buổi
);

-- Ai nằm trong bảng này mới là Admin
create table admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

-- Hàm trả lời: người đang đăng nhập có phải Admin không?
create function is_admin() returns boolean
language sql security definer set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- Khóa tất cả các bảng (Row Level Security)
alter table students   enable row level security;
alter table masses     enable row level security;
alter table attendance enable row level security;
alter table admins     enable row level security;  -- không có luật = web không đọc/sửa được

-- Chỉ Admin được đọc và ghi
create policy "admin" on students   for all to authenticated using (is_admin()) with check (is_admin());
create policy "admin" on masses     for all to authenticated using (is_admin()) with check (is_admin());
create policy "admin" on attendance for all to authenticated using (is_admin()) with check (is_admin());

-- Cho phép người đã đăng nhập "chạm" vào bảng (luật ở trên vẫn lọc)
grant select, insert, update, delete on students, masses, attendance to authenticated;
grant usage on sequence student_code_seq to authenticated;
revoke all on students, masses, attendance, admins from anon;
