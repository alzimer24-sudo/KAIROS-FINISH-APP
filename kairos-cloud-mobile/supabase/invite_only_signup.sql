-- Apply before enabling new account registration. Enable Before User Created
-- hook in Auth dashboard; keep Confirm email enabled. Never expose this schema.
begin;
create schema if not exists kairos_auth;
revoke all on schema kairos_auth from public, anon, authenticated;
grant usage on schema kairos_auth, public to supabase_auth_admin;
grant select (email, token_hash, organization_id, created_by, accepted_at, revoked_at, expires_at)
  on public.kairos_invitations to supabase_auth_admin;
grant select (organization_id, user_id, role)
  on public.kairos_org_members to supabase_auth_admin;
drop policy if exists kairos_auth_hook_read_invites on public.kairos_invitations;
create policy kairos_auth_hook_read_invites on public.kairos_invitations for select to supabase_auth_admin using (true);
drop policy if exists kairos_auth_hook_read_members on public.kairos_org_members;
create policy kairos_auth_hook_read_members on public.kairos_org_members for select to supabase_auth_admin using (true);
create or replace function kairos_auth.before_user_created(event jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  addr text := lower(btrim(coalesce(event->'user'->>'email','')));
  proof text := coalesce(event->'user'->'user_metadata'->>'kairos_invite_proof','');
begin
  if event->'user'->'app_metadata'->>'provider' = 'email'
     and proof ~ '^[0-9a-f]{64}$'
     and exists (
      select 1 from public.kairos_invitations i
      join public.kairos_org_members m on m.organization_id=i.organization_id and m.user_id=i.created_by
      where i.email=addr and i.token_hash=proof and i.accepted_at is null
        and i.revoked_at is null and i.expires_at>now() and m.role in ('owner','admin')
     ) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Registrazione consentita solo con un invito valido.'));
end;
$$;
revoke all on function kairos_auth.before_user_created(jsonb) from public, anon, authenticated;
grant execute on function kairos_auth.before_user_created(jsonb) to supabase_auth_admin;
commit;
-- No authorization is assigned by this hook. The existing accept_invitation
-- RPC must still validate the original token and confirmed account email.
