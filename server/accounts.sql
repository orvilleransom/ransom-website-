-- Apply after contact.sql. Only the site function accesses these private tables.
create table ransom_site.accounts (
  username text not null check (username ~ '^[A-Za-z0-9_]{3,24}$'),
  name_key text generated always as (lower(username)) stored primary key,
  salt uuid not null,
  verifier text not null check (verifier ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create table ransom_site.sessions (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  name_key text not null references ransom_site.accounts(name_key) on delete cascade,
  expires_at timestamptz not null default now() + interval '30 days'
);
create index ransom_sessions_by_account on ransom_site.sessions(name_key);
create index ransom_sessions_expiry on ransom_site.sessions(expires_at);
create table ransom_site.account_attempts (
  id uuid primary key default gen_random_uuid(),
  signup boolean not null,
  client_hash text not null,
  name_hash text not null,
  created_at timestamptz not null default now()
);
create index ransom_attempts_by_time on ransom_site.account_attempts(created_at);
create index ransom_attempts_by_name on ransom_site.account_attempts(name_hash, created_at);
create index ransom_attempts_by_client on ransom_site.account_attempts(client_hash, created_at);

alter table ransom_site.accounts enable row level security;
alter table ransom_site.sessions enable row level security;
alter table ransom_site.account_attempts enable row level security;
revoke all on ransom_site.accounts, ransom_site.sessions, ransom_site.account_attempts
  from public, anon, authenticated;
grant select, insert on ransom_site.accounts to service_role;
grant select, insert, delete on ransom_site.sessions, ransom_site.account_attempts to service_role;

-- Count attempts before doing expensive work. Even unknown names get a salt.
create function public.ransom_site_account_start(p_signup boolean, p_username text,
                                                p_client text, p_name_hash text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  attempt uuid;
  salt_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('ransom_site_account_start'));
  if (select count(*) from ransom_site.account_attempts
      where created_at > now() - interval '1 minute') >= 120
    or (select count(*) from ransom_site.account_attempts
        where client_hash = p_client and signup = p_signup
        and created_at > now() - (case when p_signup then interval '1 hour' else interval '15 minutes' end))
        >= (case when p_signup then 8 else 30 end)
    or (not p_signup and (select count(*) from ransom_site.account_attempts
        where not signup and name_hash = p_name_hash and created_at > now() - interval '15 minutes') >= 6)
  then return '{"limited":true}'::jsonb; end if;

  insert into ransom_site.account_attempts(signup,client_hash,name_hash)
    values (p_signup,p_client,p_name_hash) returning id into attempt;
  if not p_signup then
    select salt into salt_id from ransom_site.accounts where name_key = lower(p_username);
  end if;
  return jsonb_build_object('attempt',attempt,'salt',coalesce(salt_id,gen_random_uuid()));
end
$$;

-- Name reservation and the first session commit together. A login never creates an account.
create function public.ransom_site_account_finish(p_signup boolean, p_username text,
    p_attempt uuid, p_salt uuid, p_verifier text, p_token_hash text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  display_name text;
begin
  if p_signup then
    insert into ransom_site.accounts(username,salt,verifier)
      values (p_username,p_salt,p_verifier) on conflict (name_key) do nothing
      returning username into display_name;
  else
    select username into display_name from ransom_site.accounts
      where name_key = lower(p_username) and salt = p_salt and verifier = p_verifier;
  end if;
  if display_name is null then return '{}'::jsonb; end if;
  if not p_signup then
    delete from ransom_site.account_attempts where id = p_attempt and not signup;
  end if;
  insert into ransom_site.sessions(token_hash,name_key) values (p_token_hash,lower(display_name));
  return jsonb_build_object('username',display_name);
end
$$;

create function public.ransom_site_session(p_token_hash text, p_logout boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  display_name text;
begin
  if p_logout then
    delete from ransom_site.sessions where token_hash = p_token_hash;
  else
    select a.username into display_name from ransom_site.sessions s
      join ransom_site.accounts a using (name_key)
      where s.token_hash = p_token_hash and s.expires_at > now();
  end if;
  return jsonb_build_object('username',display_name);
end
$$;

revoke all on function public.ransom_site_account_start(boolean,text,text,text),
  public.ransom_site_account_finish(boolean,text,uuid,uuid,text,text),
  public.ransom_site_session(text,boolean) from public,anon,authenticated;
grant execute on function public.ransom_site_account_start(boolean,text,text,text),
  public.ransom_site_account_finish(boolean,text,uuid,uuid,text,text),
  public.ransom_site_session(text,boolean) to service_role;

select cron.schedule('ransom_site_account_cleanup','23 4 * * *',$task$
  delete from ransom_site.account_attempts where created_at < now() - interval '24 hours';
  delete from ransom_site.sessions where expires_at <= now();
$task$);
notify pgrst,'reload schema';
