-- Transactional checks for accounts.sql. Run as the database owner. No changes persist.
begin;
do $$
declare
  operation regprocedure;
  table_name regclass;
begin
  foreach table_name in array array['ransom_site.accounts'::regclass,'ransom_site.sessions'::regclass,
                                    'ransom_site.account_attempts'::regclass]
  loop
    if has_table_privilege('anon',table_name,'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('authenticated',table_name,'SELECT,INSERT,UPDATE,DELETE')
       or not (select relrowsecurity from pg_class where oid=table_name)
    then raise exception 'Account table grants on %',table_name; end if;
  end loop;
  for operation in select oid from pg_proc where proname in
    ('ransom_site_account_start','ransom_site_account_finish','ransom_site_session')
  loop
    if has_function_privilege('anon',operation,'EXECUTE')
       or has_function_privilege('authenticated',operation,'EXECUTE')
       or not has_function_privilege('service_role',operation,'EXECUTE')
    then raise exception 'Account function grants on %',operation; end if;
  end loop;
end $$;
set local role service_role;
do $$
declare
  handle text := 'Test_'||substr(gen_random_uuid()::text,1,8);
  start_data jsonb;
  first_token text := encode(extensions.gen_random_bytes(32),'hex');
  next_token text := encode(extensions.gen_random_bytes(32),'hex');
  salt_id uuid;
  result jsonb;
begin
  start_data := public.ransom_site_account_start(true,handle,handle,handle);
  salt_id := (start_data->>'salt')::uuid;
  result := public.ransom_site_account_finish(true,handle,(start_data->>'attempt')::uuid,
                                            salt_id,repeat('d',64),first_token);
  if result->>'username' is distinct from handle
     or public.ransom_site_session(first_token,false)->>'username' is distinct from handle
  then raise exception 'Auto login failed'; end if;

  result := public.ransom_site_account_finish(true,upper(handle),gen_random_uuid(),gen_random_uuid(),
                                            repeat('e',64),next_token);
  if result ? 'username' then raise exception 'Duplicate signup'; end if;
  start_data := public.ransom_site_account_start(false,lower(handle),handle,handle);
  if (start_data->>'salt')::uuid is distinct from salt_id then raise exception 'Salt mismatch'; end if;
  result := public.ransom_site_account_finish(false,lower(handle),(start_data->>'attempt')::uuid,
                                            salt_id,repeat('e',64),next_token);
  if result ? 'username' or public.ransom_site_session(next_token,false)->>'username' is not null
  then raise exception 'Wrong code accepted'; end if;
  start_data := public.ransom_site_account_start(false,lower(handle),handle,handle);
  result := public.ransom_site_account_finish(false,lower(handle),(start_data->>'attempt')::uuid,
                                            salt_id,repeat('d',64),next_token);
  if result->>'username' is distinct from handle then raise exception 'Returning login'; end if;
  perform public.ransom_site_session(first_token,true);
  if public.ransom_site_session(first_token,false)->>'username' is not null
     or public.ransom_site_session(next_token,false)->>'username' is distinct from handle
  then raise exception 'Single-device logout'; end if;
  insert into ransom_site.sessions(token_hash,name_key,expires_at) values (first_token,lower(handle),now()-interval '1 second');
  if public.ransom_site_session(first_token,false)->>'username' is not null
  then raise exception 'Expired token'; end if;
  for i in 1..5 loop
    perform public.ransom_site_account_start(false,handle,gen_random_uuid()::text,handle);
  end loop;
  if public.ransom_site_account_start(false,handle,'other',handle)->>'limited' is distinct from 'true'
  then raise exception 'Missing login limit'; end if;
end $$;
select 'Account checks passed' as result;
rollback;
