-- CHỈ chạy nếu bạn đã chạy supabase.sql bản cũ. Thêm 2 cột, không xóa dữ liệu.
alter table students add column if not exists birth_date date;
alter table students add column if not exists gender text not null default ''
  check (gender in ('', 'Nam', 'Nữ'));
