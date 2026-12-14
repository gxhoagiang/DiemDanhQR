-- Tra lai quyen mac dinh do duoc tren Supabase that cho bang tao sau nay (anon, authenticated).
do $$
begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'alter default privileges for role postgres in schema public grant truncate, references, trigger, maintain on tables to anon, authenticated';
  else
    execute 'alter default privileges for role postgres in schema public grant truncate, references, trigger on tables to anon, authenticated';
  end if;
end $$;
