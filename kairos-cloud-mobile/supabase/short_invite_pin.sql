create schema if not exists kairos_auth;
create table if not exists kairos_auth.invite_pin_key (
 singleton boolean primary key default true check(singleton),
 secret text not null
);
insert into kairos_auth.invite_pin_key(singleton,secret) values(true,replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','')) on conflict do nothing;
create table if not exists kairos_auth.invite_pin_attempts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 window_start timestamptz not null,
 attempts integer not null
);
revoke all on kairos_auth.invite_pin_key,kairos_auth.invite_pin_attempts from public,anon,authenticated;
alter table kairos_auth.invite_pin_key enable row level security;
alter table kairos_auth.invite_pin_attempts enable row level security;
create or replace function kairos_auth.pin_token(p_email text,p_pin text)
returns text language sql stable security invoker set search_path=''
as $$ select encode(sha256(convert_to(k.secret||':'||p_email||':'||p_pin,'UTF8')),'hex') from kairos_auth.invite_pin_key k where singleton $$;
revoke all on function kairos_auth.pin_token(text,text) from public,anon,authenticated;
create or replace function public.kairos_create_pin_invitation(p_org uuid,p_email text,p_role text,p_group uuid default null,p_athlete uuid default null)
returns table(invitation_id uuid,invite_token text,expires_at timestamptz)
language plpgsql security definer set search_path=''
as $$
declare addr text:=lower(btrim(coalesce(p_email,''))); pin text; hash text; created record; n integer;
begin
 if not public.kairos_is_org_admin(p_org) then raise exception 'Non autorizzato' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(addr,0));
 for n in 1..10 loop
  pin:=lpad(((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,8))::bit(32)::bigint)%100000000)::text,8,'0');
  hash:=encode(sha256(convert_to(kairos_auth.pin_token(addr,pin),'UTF8')),'hex');
  if not exists(select 1 from public.kairos_invitations i where i.token_hash=hash) then
   select * into created from public.kairos_create_invitation(p_org,addr,p_role,p_group,p_athlete);
   update public.kairos_invitations i set token_hash=hash where i.id=created.invitation_id;
   return query select created.invitation_id,pin,created.expires_at;
   return;
  end if;
 end loop;
 raise exception 'Impossibile generare il codice. Riprova.';
end;
$$;
create or replace function public.kairos_accept_pin_invitation(p_pin text)
returns table(organization_id uuid,role text)
language plpgsql security definer set search_path=''
as $$
declare u uuid:=auth.uid(); addr text; tries integer;
begin
 if u is null or p_pin is null or p_pin !~ '^[0-9]{8}$' then return; end if;
 select lower(btrim(a.email)) into addr from auth.users a where a.id=u and a.email_confirmed_at is not null and a.deleted_at is null and (a.banned_until is null or a.banned_until<=now());
 if addr is null then return; end if;
 insert into kairos_auth.invite_pin_attempts(user_id,window_start,attempts)
 values(u,now(),1) on conflict(user_id) do update set
 attempts=case when invite_pin_attempts.window_start<=now()-interval '15 minutes' then 1 else least(invite_pin_attempts.attempts+1,6) end,
 window_start=case when invite_pin_attempts.window_start<=now()-interval '15 minutes' then now() else invite_pin_attempts.window_start end
 returning attempts into tries;
 if tries>5 then return; end if;
 begin
  return query select a.organization_id,a.role from public.kairos_accept_invitation(kairos_auth.pin_token(addr,p_pin)) a;
 exception when others then
  return;
 end;
end;
$$;
revoke all on function public.kairos_create_pin_invitation(uuid,text,text,uuid,uuid),public.kairos_accept_pin_invitation(text) from public,anon;
grant execute on function public.kairos_create_pin_invitation(uuid,text,text,uuid,uuid),public.kairos_accept_pin_invitation(text) to authenticated;