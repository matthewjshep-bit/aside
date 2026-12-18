begin;
create schema if not exists aside_private;
revoke all on schema aside_private from public, anon, authenticated;

create table if not exists aside_private.people(
 id uuid primary key references auth.users on delete cascade,
 name text not null check(length(name) between 1 and 30),
 mode text not null default 'Online' check(mode in ('Online','Away','Focus','Invisible')),
 note text not null default '' check(length(note)<=90), seen timestamptz default now()
);
create table if not exists aside_private.links(
 a uuid references aside_private.people on delete cascade,
 b uuid references aside_private.people on delete cascade, primary key(a,b), check(a<b)
);
create table if not exists aside_private.invites(
 code uuid primary key default gen_random_uuid(), owner uuid unique references aside_private.people on delete cascade,
 expires timestamptz not null default now()+interval '15 minutes'
);
create table if not exists aside_private.messages(
 id uuid primary key default gen_random_uuid(), src uuid not null references aside_private.people on delete cascade,
 dst uuid not null references aside_private.people on delete cascade,
 topic text not null check(length(topic) between 1 and 40), body text not null check(length(body) between 1 and 1200),
 sent timestamptz not null default clock_timestamp()
);
create index if not exists aside_pair_time on aside_private.messages(src,dst,sent desc);
create table if not exists aside_private.stars(
 uid uuid references aside_private.people on delete cascade,
 msg uuid references aside_private.messages on delete cascade, primary key(uid,msg)
);
create table if not exists aside_private.copies(
 id uuid primary key default gen_random_uuid(), src uuid not null references aside_private.people on delete cascade,
 dst uuid not null references aside_private.people on delete cascade, title text not null check(length(title) between 1 and 40),
 blocks jsonb not null, accepted boolean not null default false, created timestamptz not null default clock_timestamp()
);
create table if not exists aside_private.replies(
 id uuid primary key default gen_random_uuid(), thread uuid not null references aside_private.copies on delete cascade,
 src uuid not null references aside_private.people on delete cascade, anchor integer not null,
 body text not null check(length(body) between 1 and 1200), sent timestamptz not null default clock_timestamp()
);
alter table aside_private.people enable row level security;
alter table aside_private.links enable row level security;
alter table aside_private.invites enable row level security;
alter table aside_private.messages enable row level security;
alter table aside_private.stars enable row level security;
alter table aside_private.copies enable row level security;
alter table aside_private.replies enable row level security;
revoke all on all tables in schema aside_private from public,anon,authenticated;

-- Only per-account invalidation events are published. No chat content travels over Realtime.
create table if not exists public.aside_events(
 recipient uuid primary key references auth.users on delete cascade,
 revision uuid not null default gen_random_uuid()
);
alter table public.aside_events enable row level security;
revoke all on public.aside_events from public,anon,authenticated;
grant select on public.aside_events to authenticated;
do $$ begin
 if not exists(select from pg_policies where schemaname='public' and tablename='aside_events' and policyname='own_events') then
  create policy own_events on public.aside_events for select to authenticated using ((select auth.uid())=recipient);
 end if;
 if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='aside_events') then
  alter publication supabase_realtime add table public.aside_events;
 end if;
end $$;

create or replace function public.aside_action(p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid(); peer uuid:=nullif(p->>'buddy','')::uuid;
 op text:=p->>'op'; body_text text:=btrim(p->>'text');
 tag text:=coalesce(nullif(btrim(p->>'topic'),''),'General');
 item uuid:=nullif(p->>'id','')::uuid; invitation uuid; pos integer;
 result jsonb; parts jsonb; connected boolean:=false; wake boolean:=false;
begin
 if me is null then raise exception 'Sign in first'; end if;
 if op='start' then
  insert into aside_private.people(id,name) values(me,btrim(p->>'name')) on conflict(id) do nothing;
 end if;
 if not exists(select from aside_private.people where id=me) then return jsonb_build_object('needsName',true); end if;
 select seen<now()-interval '65 seconds' into wake from aside_private.people where id=me;
 update aside_private.people set seen=now() where id=me and seen<now()-interval '12 seconds';
 if op='invite' then
  insert into aside_private.invites(owner) values(me) on conflict(owner) do update set code=gen_random_uuid(),expires=now()+interval '15 minutes' returning code into invitation;
 elsif op='accept' then
  delete from aside_private.invites where code=(p->>'invite')::uuid and owner<>me and expires>now() returning owner into peer;
  if not found then raise exception 'Invite unavailable'; end if;
  insert into aside_private.links values(least(me,peer),greatest(me,peer)) on conflict do nothing;
 elsif op='status' then
  update aside_private.people set mode=p->>'mode',note=coalesce(body_text,'') where id=me;
 elsif op in ('remove','send','pin','share','joinCopy','dismiss','reply') then
  perform 1 from aside_private.links where a=least(me,peer) and b=greatest(me,peer) for update;
  if not found or peer is null then raise exception 'Connect with this buddy first'; end if;
  case op
   when 'remove' then delete from aside_private.links where a=least(me,peer) and b=greatest(me,peer);
   when 'send' then insert into aside_private.messages(src,dst,topic,body) values(me,peer,tag,body_text);
   when 'pin' then
    if not exists(select from aside_private.messages where id=item and ((src=me and dst=peer) or (src=peer and dst=me))) then raise exception 'Message unavailable'; end if;
    delete from aside_private.stars where uid=me and msg=item;
    if not found then insert into aside_private.stars values(me,item); end if;
   when 'share' then
    if length(body_text)>100000 then raise exception 'Copy too long'; end if;
    parts:=body_text::jsonb;
    if jsonb_array_length(parts) not between 1 and 500 or exists(select from jsonb_array_elements(parts) v where jsonb_typeof(v)<>'string' or btrim(v#>>'{}')='') then raise exception 'Invalid copy'; end if;
    insert into aside_private.copies(src,dst,title,blocks) values(me,peer,tag,parts);
   when 'joinCopy' then
    update aside_private.copies set accepted=true where id=item and src=peer and dst=me and not accepted;
    if not found then raise exception 'Invite unavailable'; end if;
   when 'dismiss' then
    delete from aside_private.copies where id=item and src=peer and dst=me and not accepted;
    if not found then raise exception 'Invite unavailable'; end if;
   when 'reply' then
    pos:=(p->>'anchor')::integer;
    if not exists(select from aside_private.copies where id=item and accepted and ((src=me and dst=peer) or (src=peer and dst=me)) and pos>=0 and pos<jsonb_array_length(blocks)) then raise exception 'Message unavailable'; end if;
    insert into aside_private.replies(thread,src,anchor,body) values(item,me,pos,body_text);
  end case;
 elsif op is distinct from 'sync' and op is distinct from 'start' then raise exception 'Unknown operation';
 end if;
 if op not in ('sync','invite') or wake then
  insert into public.aside_events(recipient)
   select me union select peer where peer is not null and op in ('send','accept','remove','share','joinCopy','dismiss','reply')
   union select case when a=me then b else a end from aside_private.links where (a=me or b=me) and (op='status' or wake)
   on conflict(recipient) do update set revision=gen_random_uuid();
 end if;
 connected:=exists(select from aside_private.links where a=least(me,peer) and b=greatest(me,peer));
 select jsonb_build_object(
  'self',(select jsonb_build_object('name',name,'mode',mode,'note',note) from aside_private.people where id=me),
  'invite',invitation,'selected',case when connected then peer end,
  'friends',coalesce((select jsonb_agg(jsonb_build_object(
   'id',u.id,'name',u.name,
   'mode',case when u.mode='Invisible' or u.seen<now()-interval '65 seconds' then 'Offline' else u.mode end,
   'note',case when u.mode='Invisible' or u.seen<now()-interval '65 seconds' then '' else u.note end,
   'waiting',exists(select from aside_private.copies c where c.dst=me and c.src=u.id and not c.accepted)) order by u.name)
   from aside_private.people u join aside_private.links l on (l.a=me and l.b=u.id) or (l.b=me and l.a=u.id)),'[]'::jsonb),
  'messages',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'mine',m.src=me,'text',m.body,'topic',m.topic,
   'at',floor(extract(epoch from m.sent)*1000),'pin',exists(select from aside_private.stars where uid=me and msg=m.id)) order by m.sent)
   from (select * from aside_private.messages where connected and ((src=me and dst=peer) or (src=peer and dst=me)) order by sent desc limit 150) m),'[]'::jsonb),
  'copies',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'mine',c.src=me,'accepted',c.accepted,
   'blocks',case when c.accepted or c.src=me then c.blocks else '[]'::jsonb end,
   'replies',coalesce((select jsonb_agg(jsonb_build_object('mine',r.src=me,'anchor',r.anchor,'text',r.body) order by r.sent)
    from aside_private.replies r where r.thread=c.id and c.accepted),'[]'::jsonb)) order by c.created desc)
   from (select * from aside_private.copies where connected and ((src=me and dst=peer) or (src=peer and dst=me)) order by created desc limit 10) c),'[]'::jsonb)
 ) into result;
 return result;
end $$;
revoke all on function public.aside_action(jsonb) from public,anon,authenticated;
grant execute on function public.aside_action(jsonb) to authenticated;
commit;
