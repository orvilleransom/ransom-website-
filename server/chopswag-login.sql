-- Only the contact function can exchange an authenticated Chop Swag session
-- for an opaque site token. Legacy Ransom accounts and saves are untouched.
create table ransom_site.chop_sessions (
  token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
  session_id uuid not null unique,
  expires_at timestamptz not null default now() + interval '30 days'
);
alter table ransom_site.chop_sessions enable row level security;
revoke all on ransom_site.chop_sessions from public, anon, authenticated;

create function public.ransom_site_chop_start(p_ip_hash text,p_name_hash text,p_username text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if not public.arcade_account_rate_limit(p_ip_hash,40) then
    return '{"limited":true}'::jsonb;
  end if;
  if not public.arcade_account_rate_limit(p_name_hash,12) then return '{}'::jsonb; end if;
  select jsonb_build_object('email',login_email,'id',auth_user_id) into result
    from public.arcade_account_requests
    where username=p_username and registered and mail_sent and decision='accept';
  return coalesce(result,'{}'::jsonb);
end $$;

create function public.ransom_site_chop_session(p_token_hash text,p_logout boolean,
  p_session_id uuid default null,p_user_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare handle text;
begin
  if p_logout then
    delete from ransom_site.chop_sessions where token_hash=p_token_hash;
    return '{}'::jsonb;
  end if;
  if p_session_id is not null then
    delete from ransom_site.chop_sessions where expires_at<=now();
    insert into ransom_site.chop_sessions(token_hash,session_id)
      select p_token_hash,id from auth.sessions where id=p_session_id and user_id=p_user_id;
  end if;
  select a.username into handle from ransom_site.chop_sessions r
    join auth.sessions s on s.id=r.session_id
    join auth.users u on u.id=s.user_id
    join public.arcade_account_requests a on a.auth_user_id=u.id
    where r.token_hash=p_token_hash and r.expires_at>now()
      and (s.not_after is null or s.not_after>now())
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
      and a.registered and a.mail_sent and a.decision='accept';
  return jsonb_build_object('username',handle);
end $$;

revoke all on function public.ransom_site_chop_start(text,text,text),
  public.ransom_site_chop_session(text,boolean,uuid,uuid) from public,anon,authenticated;
grant execute on function public.ransom_site_chop_start(text,text,text),
  public.ransom_site_chop_session(text,boolean,uuid,uuid) to service_role;
