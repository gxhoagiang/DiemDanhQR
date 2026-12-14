-- nang_cap_10.sql  (ĐỀ XUẤT – CHƯA CHẠY TRÊN SUPABASE THẬT; chạy sau khi người quản lý duyệt)
-- Quyết định của người quản lý (14/12/2026): Editor được xem/thêm/sửa điểm, KHÔNG được xóa điểm. Admin được xóa.
-- Hiện trạng đã kiểm: policy "scores del" của nang_cap_4 cho cả Editor xóa => lỗi so với quyết định.
-- Chỉ đổi đúng 1 policy. Không đổi SELECT/INSERT/UPDATE, không đổi trigger khóa/nhật ký, không đổi RPC. Chạy lại nhiều lần không hỏng.
drop policy if exists "scores del" on public.grade_scores;
create policy "scores del" on public.grade_scores for delete to authenticated using (public.is_admin());
