-- Trả lại policy cũ (Editor cũng xóa được điểm). Chỉ dùng khi thật cần.
drop policy if exists "scores del" on public.grade_scores;
create policy "scores del" on public.grade_scores for delete to authenticated using (public.my_role() in ('admin', 'editor'));
