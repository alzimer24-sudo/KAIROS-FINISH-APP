-- Apply after invite_only_signup.sql. Google signup requires an active email invitation.
-- The original accept_invitation RPC still requires a confirmed email and original token.
create or replace function kairos_auth.before_user_created(event jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  addr text := lower(btrim(coalesce(event->'user'->>'email','')));
  proof text := coalesce(event->'user'->'user_metadata'->>'kairos_invite_proof','');
  provider text := event->'user'->'app_metadata'->>'provider';
begin
  if addr <> '' and exists (
      select 1 from public.kairos_invitations i
      join public.kairos_org_members m on m.organization_id=i.organization_id and m.user_id=i.created_by
      where i.email=addr and i.accepted_at is null
        and i.revoked_at is null and i.expires_at>now() and m.role in ('owner','admin')
        and (provider='google' or (provider='email' and proof ~ '^[0-9a-f]{64}$' and i.token_hash=proof))
     ) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Registrazione consentita solo con un invito valido.'));
end;
$$;
revoke all on function kairos_auth.before_user_created(jsonb) from public, anon, authenticated;
grant execute on function kairos_auth.before_user_created(jsonb) to supabase_auth_admin;