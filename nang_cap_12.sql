-- nang_cap_12.sql  (ĐỀ XUẤT – CHƯA CHẠY Ở ĐÂU. Admin tự chạy trong Supabase > SQL Editor sau khi đọc kỹ.)
-- Gồm 2 việc độc lập:
--  (A) Ghi nhận phiên bản schema ngay trong database (bảng schema_migrations + hàm schema_level()),
--      để web biết schema THẬT đã chạy tới đâu thay vì tin vào một chuỗi trong mã nguồn.
--  (B) guard_holiday_attendance(): thêm kiểm tra students.start_date.
--
-- !!! QUYẾT ĐỊNH NGHIỆP VỤ CẦN ADMIN DUYỆT TRƯỚC KHI CHẠY (B) !!!
--  students.start_date mặc định là NGÀY TẠO DÒNG. Nghĩa là các em vừa nhập từ Excel hôm nay có start_date = hôm nay.
--  Sau khi chạy (B), điểm danh một buổi CŨ hơn start_date cho em đó sẽ bị chặn, TRỪ khi người điểm danh ghi lý do vào ô Ghi chú
--  (giống cách xử lý thẻ QR bị vô hiệu hóa). Nếu muốn cho các em vừa nhập được điểm danh bù các buổi trước, hãy sửa "Ngày vào sinh hoạt"
--  của các em đó trước, hoặc bỏ phần (B).
-- Không đụng dữ liệu hiện có. Chạy lại nhiều lần không hỏng (create or replace / if not exists).

-- (A) ---------------------------------------------------------------------------------------------------------------
create table if not exists public.schema_migrations (
  name text primary key,
  applied_at timestamptz not null default now(),
  note text not null default ''
);
alter table public.schema_migrations enable row level security;
revoke all on public.schema_migrations from anon, authenticated;
grant select on public.schema_migrations to authenticated;
drop policy if exists schema_migrations_read on public.schema_migrations;
create policy schema_migrations_read on public.schema_migrations for select to authenticated using (true);

-- Mức schema = số lớn nhất N trong các dòng 'nang_cap_N'. Chỉ ĐỌC; không ai ghi được qua API (không có policy ghi).
create or replace function public.schema_level() returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(max((regexp_replace(name, '^nang_cap_', ''))::int), 0)
  from public.schema_migrations where name ~ '^nang_cap_[0-9]+$'
$$;
revoke all on function public.schema_level() from public, anon;
grant execute on function public.schema_level() to authenticated;

insert into public.schema_migrations (name, note) values ('nang_cap_12', 'schema_migrations + start_date guard')
on conflict (name) do nothing;
-- Các migration 2..11: CHỈ ghi vào đây sau khi bạn đã tự kiểm tra thật sự đã chạy (ví dụ kiểm tra hàm/bảng/trigger tương ứng), ví dụ:
--   insert into public.schema_migrations (name, note) values ('nang_cap_7', 'đã kiểm tra thủ công') on conflict do nothing;

-- (B) ---------------------------------------------------------------------------------------------------------------
create or replace function guard_holiday_attendance() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d date; s record; vn date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' then return new; end if;  -- chỉ restore_core đặt giá trị này
  select mass_date into d from public.masses where id = new.mass_id;
  select active, end_date, qr_enabled, start_date, full_name into s from public.students where id = new.student_id;
  if d is null or s is null then return new; end if;  -- khóa ngoại sẽ báo lỗi
  if d > vn then raise exception 'Buổi % chưa diễn ra, chưa điểm danh được', to_char(d, 'DD/MM/YYYY'); end if;
  if public.is_holiday(d) then raise exception 'Ngày % là ngày nghỉ toàn bộ, không điểm danh', to_char(d, 'DD/MM/YYYY'); end if;
  if not s.active and not (s.end_date is not null and d <= s.end_date) then
    raise exception '% đã ngưng sinh hoạt, không điểm danh', s.full_name;
  end if;
  if not s.qr_enabled and btrim(coalesce(new.note, '')) = '' then
    raise exception 'Thẻ QR của % đã bị vô hiệu hóa. Hãy điểm danh tay và ghi lý do', s.full_name;
  end if;
  if s.start_date is not null and d < s.start_date and btrim(coalesce(new.note, '')) = '' then
    raise exception '% vào sinh hoạt từ ngày %, chưa điểm danh buổi ngày % được. Hãy sửa ngày vào, hoặc ghi lý do vào Ghi chú', s.full_name, to_char(s.start_date, 'DD/MM/YYYY'), to_char(d, 'DD/MM/YYYY');
  end if;
  return new;
end $$;
revoke all on function guard_holiday_attendance() from public, anon, authenticated;

notify pgrst, 'reload schema';

-- KIỂM TRA SAU KHI CHẠY (mỗi câu một lần):
--   select public.schema_level();                                   -- phải >= 12
--   select pg_get_functiondef('public.guard_holiday_attendance()'::regprocedure);   -- phải có đoạn "start_date"
--   -- thử qua API: điểm danh buổi cũ hơn ngày vào của một em, KHÔNG ghi chú → phải báo lỗi; có ghi chú → được.
