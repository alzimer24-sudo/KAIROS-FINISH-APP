-- Preserve existing RLS and quota trigger. Only allow editing athlete fields.
grant insert (organization_id, display_name, category, active), update (display_name, category, active)
on public.kairos_athletes to authenticated;

create or replace function public.kairos_save_athlete(p_org uuid, p_id uuid, p_name text, p_category text, p_active boolean, p_groups uuid[])
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare target uuid;
begin
 if not public.kairos_is_org_admin(p_org) then raise exception 'Non autorizzato' using errcode='42501'; end if;
 if p_name is null or length(btrim(p_name)) not between 1 and 140 or length(coalesce(p_category,''))>80 or p_active is null or p_groups is null then raise exception 'Dati atleta non validi'; end if;
 if exists(select 1 from unnest(p_groups) x(gid) where gid is null or not exists(select 1 from public.kairos_groups g where g.organization_id=p_org and g.id=x.gid)) then raise exception 'Gruppo non valido'; end if;
 if p_id is null then
   insert into public.kairos_athletes(organization_id,display_name,category,active)
   values(p_org,btrim(p_name),btrim(coalesce(p_category,'')),p_active) returning id into target;
 else
   update public.kairos_athletes set display_name=btrim(p_name),category=btrim(coalesce(p_category,'')),active=p_active
   where organization_id=p_org and id=p_id returning id into target;
   if target is null then raise exception 'Atleta non trovato'; end if;
 end if;
 delete from public.kairos_group_athletes where organization_id=p_org and athlete_id=target and not (group_id=any(p_groups));
 insert into public.kairos_group_athletes(organization_id,group_id,athlete_id)
 select distinct p_org,gid,target from unnest(p_groups) x(gid) on conflict do nothing;
 return target;
end;
$$;
revoke all on function public.kairos_save_athlete(uuid,uuid,text,text,boolean,uuid[]) from public, anon;
grant execute on function public.kairos_save_athlete(uuid,uuid,text,text,boolean,uuid[]) to authenticated;