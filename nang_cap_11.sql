-- nang_cap_11.sql (DE XUAT - CHUA CHAY)
-- Can cu: has_table_privilege tren Supabase that (14/12/2026, PostgreSQL 17.12): authenticated con quyen MAINTAIN
-- tren attendance, masses, students. Chi chay duoc tren PostgreSQL 17 tro len; ban cu hon tu bo qua. Chay lai nhieu lan khong hong.
do $$
begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'revoke maintain on all tables in schema public from anon, authenticated';
  end if;
end $$;
