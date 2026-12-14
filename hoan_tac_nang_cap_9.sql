-- Trả lại quyền mặc định kiểu Supabase cho bảng/hàm/sequence tạo SAU NÀY (rộng hơn; chỉ dùng khi thật cần).
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated;
alter default privileges for role postgres in schema public grant execute on functions to anon;
