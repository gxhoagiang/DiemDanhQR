-- ============================================================
-- NÂNG CẤP v15 (P3-01): THU HẸP QUYỀN CẤP CHO anon / authenticated
-- Chỉ THU HỒI quyền thừa. Không xóa/đổi dữ liệu, không đổi RLS/policy/hàm.
-- Lý do: Supabase mặc định cấp RỘNG quyền trên bảng/chuỗi mới cho anon và authenticated; supabase.sql chỉ thu hồi
-- của anon, nên authenticated còn TRUNCATE/TRIGGER/REFERENCES (và DML trên bảng admins). RLS vẫn chặn DML,
-- nhưng TRUNCATE không bị RLS kiểm soát. Web/API không gọi được TRUNCATE; đây là lớp phòng thủ thứ hai.
-- Chạy lại nhiều lần không hỏng.
-- ============================================================

-- 1) Mọi bảng ở schema public: bỏ TRUNCATE, TRIGGER, REFERENCES của anon và authenticated
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;

-- 2) Bảng admins chỉ được đọc qua hàm is_admin()/my_role() (security definer): không cấp quyền trực tiếp
revoke all on table admins from anon, authenticated;

-- 3) anon không có quyền gì trên bảng và chuỗi
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- 4) authenticated chỉ cần USAGE (nextval khi thêm dòng), không cần setval/đọc chuỗi
revoke select, update on all sequences in schema public from authenticated;

notify pgrst, 'reload schema';
