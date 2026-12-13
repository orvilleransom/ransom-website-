-- Private, short-lived storage for 3–4 player Secret Santa rooms.
create table ransom_site.secret_santa_rooms (
  code text primary key check (code ~ '^[1-9][0-9]{5}$'),
  revision uuid not null default gen_random_uuid(),
  state jsonb not null check (octet_length(state::text) < 16384),
  expires_at timestamptz not null default (now() + interval '20 minutes')
);
create index secret_santa_expiry on ransom_site.secret_santa_rooms(expires_at);
create table ransom_site.secret_santa_limits (
  bucket text primary key, requests integer not null, expires_at timestamptz not null
);
alter table ransom_site.secret_santa_rooms enable row level security;
alter table ransom_site.secret_santa_limits enable row level security;
revoke all on ransom_site.secret_santa_rooms, ransom_site.secret_santa_limits from public, anon, authenticated;
grant select,insert,update,delete on ransom_site.secret_santa_rooms, ransom_site.secret_santa_limits to service_role;

create function public.ransom_secret_santa_sync(p_op text,p_code text,p_revision uuid,p_state jsonb,p_bucket text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_revision uuid;
  v_state jsonb;
  v_count integer;
begin
  if p_bucket is not null then
    insert into ransom_site.secret_santa_limits as lim (bucket,requests,expires_at)
      values (p_bucket,1,now()+interval '1 minute')
      on conflict (bucket) do update set
        requests=case when lim.expires_at<=now() then 1 else lim.requests+1 end,
        expires_at=case when lim.expires_at<=now() then now()+interval '1 minute' else lim.expires_at end
      returning requests into v_count;
    if v_count>(case when p_op='create' then 20 else 45 end) then
      return '{"limited":true}'::jsonb;
    end if;
  end if;
  if p_op='read' then
    select revision,state into v_revision,v_state from ransom_site.secret_santa_rooms
      where code=p_code and expires_at>now();
    return jsonb_build_object('revision',v_revision,'state',v_state);
  elsif p_op='create' then
    delete from ransom_site.secret_santa_rooms where expires_at<=now();
    delete from ransom_site.secret_santa_limits where expires_at<=now();
    insert into ransom_site.secret_santa_rooms(code,state) values (p_code,p_state)
      on conflict do nothing returning revision into v_revision;
  elsif p_op='save' then
    update ransom_site.secret_santa_rooms set state=p_state,revision=gen_random_uuid(),expires_at=now()+interval '20 minutes'
      where code=p_code and revision=p_revision and expires_at>now() returning revision into v_revision;
  elsif p_op='empty' then
    delete from ransom_site.secret_santa_rooms where code=p_code and revision=p_revision returning revision into v_revision;
  end if;
  return jsonb_build_object('ok',v_revision is not null);
end $$;
revoke execute on function public.ransom_secret_santa_sync(text,text,uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.ransom_secret_santa_sync(text,text,uuid,jsonb,text) to service_role;
