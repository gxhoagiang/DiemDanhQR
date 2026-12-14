-- hoan_tac_nang_cap_8.sql (bản 2, sửa 14/12/2026 TRƯỚC khi triển khai nang_cap_8)
-- Đưa quyền về đúng trạng thái đo được trên Supabase thật trước nang_cap_8:
-- authenticated có REFERENCES, TRIGGER, TRUNCATE trên đúng 4 bảng: admins, attendance, masses, students.
-- (Bản 1 cấp các quyền này cho MỌI bảng => rộng hơn ban đầu, đã bỏ.) KHÔNG cấp lại quyền đọc/ghi trên admins, KHÔNG cấp quyền cho anon.
grant references, trigger, truncate on table public.admins, public.attendance, public.masses, public.students to authenticated;
grant select, update on all sequences in schema public to authenticated;
notify pgrst, 'reload schema';
