-- nang_cap_9.sql (BAN 2, DE XUAT - CHUA CHAY o dau ca)
-- Can cu: pg_default_acl tren Supabase that (14/12/2026): bang moi trong schema public (role postgres)
-- nhan Dxtm = TRUNCATE, REFERENCES, TRIGGER, MAINTAIN cho anon, authenticated, service_role.
-- File nay bo quyen mac dinh do cua anon va authenticated cho BANG TAO SAU NAY. Khong dung bang hien co. Chay lai nhieu lan khong hong.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
