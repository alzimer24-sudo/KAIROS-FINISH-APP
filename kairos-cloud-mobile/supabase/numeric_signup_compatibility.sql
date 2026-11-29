CREATE OR REPLACE FUNCTION kairos_auth.pin_token_from_proof(p_email text, p_proof text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select encode(sha256(convert_to(k.secret||':v2:'||p_email||':'||p_proof,'UTF8')),'hex') from kairos_auth.invite_pin_key k where singleton $function$;

CREATE OR REPLACE FUNCTION public.kairos_create_pin_invitation(p_org uuid, p_email text, p_role text, p_group uuid DEFAULT NULL::uuid, p_athlete uuid DEFAULT NULL::uuid)
 RETURNS TABLE(invitation_id uuid, invite_token text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare addr text:=lower(btrim(coalesce(p_email,''))); pin text; hash text; created record; n integer;
begin
 if not public.kairos_is_org_admin(p_org) then raise exception 'Non autorizzato' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(addr,0));
 for n in 1..10 loop
  pin:=lpad(((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,8))::bit(32)::bigint)%100000000)::text,8,'0');
  hash:=encode(sha256(convert_to(kairos_auth.pin_token_from_proof(addr,encode(sha256(convert_to(pin,'UTF8')),'hex')),'UTF8')),'hex');
  if not exists(select 1 from public.kairos_invitations i where i.token_hash=hash) then
   select * into created from public.kairos_create_invitation(p_org,addr,p_role,p_group,p_athlete);
   update public.kairos_invitations i set token_hash=hash where i.id=created.invitation_id;
   return query select created.invitation_id,pin,created.expires_at;
   return;
  end if;
 end loop;
 raise exception 'Impossibile generare il codice. Riprova.';
end;
$function$;

CREATE OR REPLACE FUNCTION public.kairos_accept_pin_invitation(p_pin text)
 RETURNS TABLE(organization_id uuid, role text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  return query select a.organization_id,a.role from public.kairos_accept_invitation(kairos_auth.pin_token_from_proof(addr,encode(sha256(convert_to(p_pin,'UTF8')),'hex'))) a;
  return;
 exception when others then
  null;
 end;
 begin
  return query select a.organization_id,a.role from public.kairos_accept_invitation(kairos_auth.pin_token(addr,p_pin)) a;
 exception when others then
  return;
 end;
end;
$function$;

CREATE OR REPLACE FUNCTION kairos_auth.before_user_created(event jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare addr text:=lower(btrim(coalesce(event->'user'->>'email','')));
 proof text:=coalesce(event->'user'->'user_metadata'->>'kairos_invite_proof','');
 provider text:=event->'user'->'app_metadata'->>'provider';
begin
 if addr<>'' and exists(
 select 1 from public.kairos_invitations i join public.kairos_org_members m on m.organization_id=i.organization_id and m.user_id=i.created_by
 where i.email=addr and i.accepted_at is null and i.revoked_at is null and i.expires_at>now() and m.role in ('owner','admin')
 and (provider='google' or (provider='email' and proof ~ '^[0-9a-f]{64}$' and
 (i.token_hash=proof or i.token_hash=encode(sha256(convert_to(kairos_auth.pin_token_from_proof(addr,proof),'UTF8')),'hex'))))
 ) then return '{}'::jsonb; end if;
 return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Registrazione consentita solo con un invito valido.'));
end;
$function$;

revoke all on function kairos_auth.pin_token_from_proof(text,text) from public,anon,authenticated;
grant execute on function kairos_auth.pin_token_from_proof(text,text) to supabase_auth_admin;
grant select on kairos_auth.invite_pin_key to supabase_auth_admin;
drop policy if exists kairos_auth_pin_key_read on kairos_auth.invite_pin_key;
create policy kairos_auth_pin_key_read on kairos_auth.invite_pin_key for select to supabase_auth_admin using (true);
revoke all on function kairos_auth.before_user_created(jsonb) from public,anon,authenticated;
grant execute on function kairos_auth.before_user_created(jsonb) to supabase_auth_admin;
revoke all on function public.kairos_create_pin_invitation(uuid,text,text,uuid,uuid),public.kairos_accept_pin_invitation(text) from public,anon;
grant execute on function public.kairos_create_pin_invitation(uuid,text,text,uuid,uuid),public.kairos_accept_pin_invitation(text) to authenticated;
