-- Tra lai MAINTAIN cho 3 bang da do duoc tren Supabase that (chi PostgreSQL 17+).
do $$
begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'grant maintain on table public.attendance, public.masses, public.students to authenticated';
  end if;
end $$;
