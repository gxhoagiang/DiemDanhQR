-- nang_cap_9.sql  (ĐỀ XUẤT – CHƯA CHẠY Ở ĐÂU; chỉ chạy sau khi người quản lý duyệt VÀ đã xem kết quả truy vấn pg_default_acl trên Supabase thật)
-- Mục đích: nang_cap_8 chỉ sửa các bảng HIỆN CÓ. Bảng/hàm/sequence tạo SAU NÀY bởi role postgres
-- vẫn tự nhận quyền mặc định rộng của Supabase. File này thu hẹp quyền mặc định đó.
-- KHÔNG lấy mất quyền đọc/ghi thường (SELECT/INSERT/UPDATE/DELETE) của authenticated, vì RLS đã chặn, và để bảng mới không bị hỏng.
-- Chỉ ảnh hưởng bảng/hàm tạo từ sau lúc chạy. Không đụng bảng cũ. Chạy lại nhiều lần không hỏng.
alter default privileges for role postgres in schema public revoke truncate, trigger, references on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke select, update on sequences from authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
-- Hàm mới mặc định cho PUBLIC (=cả anon) quyền EXECUTE; dòng dưới (toàn cục cho role postgres) bỏ điều đó. Hàm mới muốn dùng phải GRANT rõ.
alter default privileges for role postgres revoke execute on functions from public;
