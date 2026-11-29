-- Group lifecycle. No groups, results or memberships are deleted.
begin;
alter table public.kairos_groups add column if not exists archived_at timestamptz;
create or replace function public.kairos_update_group(p_group uuid,p_name text,p_archived boolean)
returns void language plpgsql security definer set search_path=''
as $$
declare org uuid; old_archived timestamptz; clean_name text:=btrim(p_name);
begin
 if auth.uid() is null then raise exception 'Non autorizzato' using errcode='42501'; end if;
 select g.organization_id,g.archived_at into org,old_archived from public.kairos_groups g where g.id=p_group for update;
 -- Owners/admins retain club-wide management; coaches only assigned groups.
 if org is null or not public.kairos_is_group_staff(p_group) then raise exception 'Non autorizzato' using errcode='42501'; end if;
 if clean_name is null or length(clean_name) not between 1 and 120 or p_archived is null then raise exception 'Dati gruppo non validi'; end if;
 update public.kairos_groups set name=clean_name,archived_at=case when p_archived then coalesce(old_archived,now()) else null end where id=p_group;
 if p_archived and old_archived is null then
  update public.kairos_invitations set revoked_at=now() where group_id=p_group and organization_id=org and accepted_at is null and revoked_at is null;
 end if;
end;
$$;
revoke all on function public.kairos_update_group(uuid,text,boolean) from public,anon;
grant execute on function public.kairos_update_group(uuid,text,boolean) to authenticated;

-- Private write guard. Serialize new writes against archive/reopen.
create or replace function kairos_auth.require_open_group(p_group uuid)
returns void language plpgsql set search_path=''
as $$
declare closed_at timestamptz;
begin
 if p_group is null then return; end if;
 select archived_at into closed_at from public.kairos_groups where id=p_group for share;
 if closed_at is not null then raise exception 'Gruppo archiviato: riaprilo prima di aggiungere o modificare dati' using errcode='55000'; end if;
end;
$$;
revoke all on function kairos_auth.require_open_group(uuid) from public,anon,authenticated;

create or replace function kairos_auth.guard_archived_group_writes()
returns trigger language plpgsql security definer set search_path=''
as $$
declare gid uuid;
begin
 if TG_TABLE_NAME='kairos_sessions' then
  if TG_OP<>'INSERT' then perform kairos_auth.require_open_group(old.group_id); end if;
  if TG_OP<>'DELETE' then perform kairos_auth.require_open_group(new.group_id); end if;
 elsif TG_TABLE_NAME='kairos_results' then
  if TG_OP<>'INSERT' then
   select s.group_id into gid from public.kairos_sessions s where s.id=old.session_id;
   perform kairos_auth.require_open_group(gid);
  end if;
  if TG_OP<>'DELETE' then
   select s.group_id into gid from public.kairos_sessions s where s.id=new.session_id;
   perform kairos_auth.require_open_group(gid);
  end if;
 elsif TG_TABLE_NAME='kairos_group_members' then
  perform kairos_auth.require_open_group(new.group_id);
 elsif TG_TABLE_NAME='kairos_group_athletes' then
  -- Existing assignments must remain compatible with kairos_save_athlete's
  -- INSERT ... ON CONFLICT DO NOTHING; only new assignments are blocked.
  if TG_OP='UPDATE' or not exists(select 1 from public.kairos_group_athletes a where a.organization_id=new.organization_id and a.group_id=new.group_id and a.athlete_id=new.athlete_id) then
   perform kairos_auth.require_open_group(new.group_id);
  end if;
 elsif TG_TABLE_NAME='kairos_invitations' then
  if TG_OP='INSERT' then perform kairos_auth.require_open_group(new.group_id);
  elsif new.accepted_at is distinct from old.accepted_at and new.accepted_at is not null then perform kairos_auth.require_open_group(new.group_id);
  end if;
 end if;
 if TG_OP='DELETE' then return old; end if;
 return new;
end;
$$;
revoke all on function kairos_auth.guard_archived_group_writes() from public,anon,authenticated;
drop trigger if exists kairos_archived_session_guard on public.kairos_sessions;
create trigger kairos_archived_session_guard before insert or update or delete on public.kairos_sessions for each row execute function kairos_auth.guard_archived_group_writes();
drop trigger if exists kairos_archived_result_guard on public.kairos_results;
create trigger kairos_archived_result_guard before insert or update or delete on public.kairos_results for each row execute function kairos_auth.guard_archived_group_writes();
drop trigger if exists kairos_archived_member_guard on public.kairos_group_members;
create trigger kairos_archived_member_guard before insert or update on public.kairos_group_members for each row execute function kairos_auth.guard_archived_group_writes();
drop trigger if exists kairos_archived_athlete_guard on public.kairos_group_athletes;
create trigger kairos_archived_athlete_guard before insert or update on public.kairos_group_athletes for each row execute function kairos_auth.guard_archived_group_writes();
drop trigger if exists kairos_archived_invite_guard on public.kairos_invitations;
create trigger kairos_archived_invite_guard before insert or update of accepted_at on public.kairos_invitations for each row execute function kairos_auth.guard_archived_group_writes();
commit;
