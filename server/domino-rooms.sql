-- One private row per two-player table. Keep hands, draws and seat digests off the public API.
create table ransom_site.domino_rooms (
  code text primary key check (code ~ '^[1-9][0-9]{5}$'),
  revision uuid not null default gen_random_uuid(),
  state jsonb not null check (octet_length(state::text) < 8192),
  expires_at timestamptz not null default now() + interval '15 minutes'
);
create index domino_expiry on ransom_site.domino_rooms (expires_at);
create table ransom_site.domino_limits (
  bucket text primary key, requests integer not null, expires_at timestamptz not null
);
alter table ransom_site.domino_rooms enable row level security;
alter table ransom_site.domino_limits enable row level security;
revoke all on ransom_site.domino_rooms, ransom_site.domino_limits from public, anon, authenticated;
grant select,insert,update,delete on ransom_site.domino_rooms, ransom_site.domino_limits to service_role;

-- Every write must match the revision read by the rules engine, including competing joins.
create function public.ransom_domino_sync(p_op text,p_code text,p_revision uuid,p_state jsonb,p_bucket text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  rev uuid;
  room jsonb;
  hits integer;
begin
  if p_bucket is not null then
    insert into ransom_site.domino_limits as lim (bucket,requests,expires_at)
      values (p_bucket,1,now()+interval '1 minute')
      on conflict (bucket) do update set
        requests=case when lim.expires_at<=now() then 1 else lim.requests+1 end,
        expires_at=case when lim.expires_at<=now() then now()+interval '1 minute' else lim.expires_at end
      returning requests into hits;
    if hits>(case when p_op='create' then 15 else 30 end) then
      return '{"limited":true}'::jsonb;
    end if;
  end if;
  if p_op='read' then
    select revision,state into rev,room from ransom_site.domino_rooms
      where code=p_code and expires_at>now();
    return jsonb_build_object('revision',rev,'state',room);
  elsif p_op='create' then
    insert into ransom_site.domino_rooms(code,state) values (p_code,p_state)
      on conflict do nothing returning revision into rev;
  elsif p_op='save' then
    update ransom_site.domino_rooms set state=p_state,revision=gen_random_uuid(),expires_at=now()+interval '15 minutes'
      where code=p_code and revision=p_revision and expires_at>now() returning revision into rev;
  elsif p_op='leave' then
    delete from ransom_site.domino_rooms where code=p_code and revision=p_revision returning revision into rev;
  end if;
  return jsonb_build_object('ok',rev is not null);
end $$;
revoke all on function public.ransom_domino_sync(text,text,uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.ransom_domino_sync(text,text,uuid,jsonb,text) to service_role;
select cron.schedule('ransom-domino-cleanup','*/10 * * * *',$$
  delete from ransom_site.domino_rooms where expires_at<=now();
  delete from ransom_site.domino_limits where expires_at<=now();
$$);
