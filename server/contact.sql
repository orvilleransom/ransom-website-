-- Internal storage. Recipient addresses are set separately, never in the repository.
create schema ransom_site;
revoke all on schema ransom_site from public, anon, authenticated;
grant usage on schema ransom_site to service_role;
create table ransom_site.inboxes (
  recipient text primary key check (recipient in ('nathan','ransom')),
  address text unique not null check (address like '%@%')
);
create table ransom_site.messages (
  id uuid primary key,
  alias text not null check (length(alias) between 1 and 32),
  message text not null check (length(message) between 1 and 300),
  created_at timestamptz not null default now(),
  flagged_at timestamptz
);
create index ransom_recent_messages on ransom_site.messages(created_at);
create table ransom_site.limits (
  request_id uuid primary key,
  kind text not null check (kind in ('chat','email','report')),
  client_hash text not null check (length(client_hash)=64),
  created_at timestamptz not null default now()
);
create index ransom_limit_window on ransom_site.limits(kind,created_at);
alter table ransom_site.inboxes enable row level security;
alter table ransom_site.messages enable row level security;
alter table ransom_site.limits enable row level security;
revoke all on all tables in schema ransom_site from public,anon,authenticated;
grant select on ransom_site.inboxes to service_role;
grant select,insert,update,delete on ransom_site.messages to service_role;
grant select,insert,delete on ransom_site.limits to service_role;

create function public.ransom_site_feed()
returns table(id uuid, alias text, message text, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select * from (
    select m.id, m.alias, m.message, m.created_at
    from ransom_site.messages m
    where m.flagged_at is null and m.created_at > now() - interval '7 days'
    order by m.created_at desc, m.id desc limit 60
  ) recent order by created_at, id
$$;

create function public.ransom_site_write(p_kind text, p_id uuid, p_client text,
        p_alias text, p_message text, p_recipient text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  targets text[];
  max_client integer;
  max_total integer;
  time_window interval;
  last_request timestamptz;
  client_count integer;
  total_count integer;
  write_id uuid := case when p_kind='report' then gen_random_uuid() else p_id end;
begin
  if p_kind='email' then
    if p_recipient not in ('nathan','ransom','both') then return '{}'::jsonb; end if;
    select array_agg(address order by recipient) into targets
    from ransom_site.inboxes where p_recipient='both' or recipient=p_recipient;
    if coalesce(cardinality(targets),0) <> (case when p_recipient='both' then 2 else 1 end) then
      return '{}'::jsonb;
    end if;
    max_client := 3; max_total := 30; time_window := interval '1 hour';
  elsif p_kind='chat' then
    max_client := 10; max_total := 240; time_window := interval '1 minute';
  elsif p_kind='report' then
    max_client := 5; max_total := 120; time_window := interval '10 minutes';
  else
    return '{}'::jsonb;
  end if;
  perform pg_advisory_xact_lock(hashtext('ransom_site_write'));
  delete from ransom_site.limits where created_at < now() - interval '24 hours';
  delete from ransom_site.messages where created_at < now() - interval '7 days';
  if exists (select 1 from ransom_site.limits l where l.request_id=write_id and l.client_hash=p_client and l.kind=p_kind) then
    return jsonb_build_object('allowed',true,'to',targets);
  end if;
  select count(*) filter(where client_hash=p_client),count(*),max(created_at) filter(where client_hash=p_client)
  into client_count,total_count,last_request from ransom_site.limits
  where kind=p_kind and created_at > now()-time_window;
  if client_count>=max_client or total_count>=max_total or
     last_request > now() - (case when p_kind='email' then interval '30 seconds' else interval '2 seconds' end)
     or (p_kind='email' and (select count(*) from ransom_site.limits where kind='email')>=60) then
    return '{"limited":true}'::jsonb;
  end if;
  insert into ransom_site.limits(request_id,kind,client_hash) values (write_id,p_kind,p_client);
  if p_kind='chat' then
    insert into ransom_site.messages(id,alias,message) values (p_id,p_alias,p_message);
  elsif p_kind='report' then
    update ransom_site.messages set flagged_at=now() where id=p_id and flagged_at is null;
  end if;
  return jsonb_build_object('allowed',true,'to',targets);
end
$$;

revoke all on function public.ransom_site_feed() from public, anon, authenticated;
revoke all on function public.ransom_site_write(text,uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.ransom_site_feed() to service_role;
grant execute on function public.ransom_site_write(text,uuid,text,text,text,text) to service_role;
notify pgrst,'reload schema';

-- Age out inactive chat and abuse-prevention data even when nobody posts.
select cron.schedule('ransom_site_cleanup','13 4 * * *',$task$
  delete from ransom_site.limits where created_at < now() - interval '24 hours';
  delete from ransom_site.messages where created_at < now() - interval '7 days';
$task$);
