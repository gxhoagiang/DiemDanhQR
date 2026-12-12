-- Nâng cấp v8. Chạy MỘT lần trong Supabase > SQL Editor (chạy lại cũng không hỏng).
-- Không xóa và không đổi dữ liệu điểm danh đã có.

-- 1. Ai là người quét, và lý do nếu điểm danh tay (quên thẻ, mất thẻ...)
alter table attendance add column if not exists scanned_by text not null default '';
alter table attendance add column if not exists note       text not null default '';

-- 2. Mỗi buổi thuộc 1 loại: 'Lễ' (cột TL) hoặc 'Học' (cột GL)
alter table masses add column if not exists kind text not null default 'Lễ';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'masses_kind_check') then
    alter table masses add constraint masses_kind_check check (kind in ('Lễ', 'Học'));
  end if;
end $$;

-- 3. Các buổi cũ có chữ "giáo lý" trong tên thì chuyển sang loại 'Học' (GL)
update masses set kind = 'Học' where kind = 'Lễ' and title ~* 'giáo lý';

-- 4. Báo cho Supabase biết bảng đã có cột mới
notify pgrst, 'reload schema';
