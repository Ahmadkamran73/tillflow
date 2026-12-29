-- The business logo (0068): access rules and functions. Hand-written.
-- Owners and managers read their own shop's logo and change it through set_organisation_logo.
-- A till reads its shop's logo with its device token (ops.device_logo). Nobody else can reach it.

alter table public.organisation_logos enable row level security;
revoke all on public.organisation_logos from anon, authenticated;
grant select on public.organisation_logos to authenticated;
-- PNG is already compressed: store it out of line without trying again.
alter table public.organisation_logos alter column bytes set storage external;

create policy organisation_logos_select on public.organisation_logos
  for select to authenticated using (org_id in (select app.manager_org_ids()));

-- ---------------------------------------------------------------- public.set_organisation_logo
-- Saves or replaces the logo; null bytes remove it. Size and PNG signature are table checks.
create function public.set_organisation_logo(p_org uuid, p_bytes bytea, p_audit_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select app.current_user_id());
  v_had boolean;
begin
  if v_user is null or p_org is null or p_audit_id is null
     or not exists (select 1 from app.manager_org_ids() o where o = p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not app.org_writable(p_org) then
    raise exception 'read only' using errcode = 'TF004';
  end if;

  -- The app checks the whole file; a direct API call must not get past the picture size either
  -- (a tiny file can claim a huge picture). Bytes 13-16 are IHDR, then width and height.
  if p_bytes is not null and octet_length(p_bytes) >= 57 and not (
       substring(p_bytes from 13 for 4) = 'IHDR'::bytea
       and substring(p_bytes from 17 for 4) between '\x00000001'::bytea and '\x00000258'::bytea
       and substring(p_bytes from 21 for 4) between '\x00000001'::bytea and '\x0000012c'::bytea) then
    raise exception 'bad picture' using errcode = '22023';
  end if;

  v_had := exists (select 1 from public.organisation_logos l where l.org_id = p_org);
  if p_bytes is null then
    delete from public.organisation_logos where org_id = p_org;
    if not found then
      return;
    end if;
  else
    insert into public.organisation_logos (org_id, bytes, version, updated_by)
    values (p_org, p_bytes, gen_random_uuid()::text, v_user)
    on conflict (org_id) do update
      set bytes = excluded.bytes, version = excluded.version,
          updated_by = excluded.updated_by, updated_at = now();
  end if;

  insert into public.audit_log (id, org_id, actor_user_id, action, entity, entity_id, before, after)
  values (p_audit_id, p_org, v_user,
          case when p_bytes is null then 'organisation.logo_removed' else 'organisation.logo_changed' end,
          'organisation', p_org, jsonb_build_object('logo', v_had),
          jsonb_build_object('logo', p_bytes is not null, 'bytes', octet_length(p_bytes)));
end
$$;
revoke all on function public.set_organisation_logo(uuid, bytea, uuid) from public, anon;
grant execute on function public.set_organisation_logo(uuid, bytea, uuid) to authenticated;

-- ---------------------------------------------------------------- ops.device_logo(_version)
-- For a paired till. The shop comes from the device token, never from what the till claims.
-- The version goes out with every catalogue pull; the picture only when the version is new.
create function ops.device_logo_version(p_token_hash text) returns text
language sql stable security definer set search_path = ''
as $$
  select l.version from app.device_register(p_token_hash) d
    join public.organisation_logos l on l.org_id = d.org_id
$$;
create function ops.device_logo(p_token_hash text) returns bytea
language sql stable security definer set search_path = ''
as $$
  select l.bytes from app.device_register(p_token_hash) d
    join public.organisation_logos l on l.org_id = d.org_id
$$;
revoke all on function ops.device_logo_version(text) from public, anon, authenticated;
revoke all on function ops.device_logo(text) from public, anon, authenticated;
grant execute on function ops.device_logo_version(text) to service_role, tillflow_ops;
grant execute on function ops.device_logo(text) to service_role, tillflow_ops;

-- ---------------------------------------------------------------- ops.closure_erase (replaces 0061)
-- Only one line is new: the logo goes too, because a sole trader's can hold their name or face.
create or replace function ops.closure_erase(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  c record;
  v_org uuid;
  v_name text;
  v_emails jsonb;
  v_users uuid[];
begin
  select * into c from public.account_closures x where x.id = p_id for update;
  if not found or c.cancelled_at is not null or c.erased_at is not null or c.effective_at > now() then
    return null;
  end if;
  v_org := c.org_id;
  select o.name into v_name from public.organisations o where o.id = v_org;

  select coalesce(jsonb_agg(distinct lower(u.email)), '[]'::jsonb) into v_emails
    from public.memberships m join auth.users u on u.id = m.user_id
   where m.org_id = v_org and m.role = 'owner' and u.email is not null;

  -- People who can sign in and belong to this business only.
  select coalesce(array_agg(distinct m.user_id), '{}') into v_users
    from public.memberships m
   where m.org_id = v_org and m.till_only = false
     and not exists (select 1 from public.platform_admins pa where pa.user_id = m.user_id)
     and not exists (select 1 from public.memberships o2
                      where o2.user_id = m.user_id and o2.org_id <> v_org);

  update public.customers
     set name = 'Deleted customer', email = null, phone = null, vat_number = null, address = null,
         notes = null, marketing_consent_at = null, anonymised_at = coalesce(anonymised_at, now()),
         updated_at = now()
   where org_id = v_org and (anonymised_at is null or email is not null or phone is not null
                             or address is not null or notes is not null or vat_number is not null);

  update public.suppliers
     set name = 'Deleted supplier', email = null, phone = null, vat_number = null, address = null,
         notes = null, updated_at = now()
   where org_id = v_org;

  update public.memberships
     set display_name = null, pin_hash = null, pin_set_at = null, pin_failed_count = 0,
         pin_locked_until = null, updated_at = now()
   where org_id = v_org;

  update public.registers set device_token_hash = null, paired_at = null where org_id = v_org;
  delete from public.register_pairing_codes where org_id = v_org;

  delete from public.import_files where org_id = v_org;
  update public.import_changes set before = null where org_id = v_org;
  update public.import_jobs set errors = '[]'::jsonb, file_name = null where org_id = v_org;
  delete from public.account_export_files where org_id = v_org;
  delete from public.organisation_logos where org_id = v_org;

  update public.sync_rejections set payload = '{}'::jsonb, detail = '{}'::jsonb where org_id = v_org;

  -- The login accounts. This is the one place outside src/lib/auth that deletes them (like the
  -- Z-report reading their addresses): a swap point if the auth provider changes.
  if array_length(v_users, 1) is not null then
    delete from auth.users where id = any (v_users);
  end if;

  update public.organisations set status = 'closed', updated_at = now() where id = v_org;
  update public.account_closures set erased_at = now() where id = p_id;
  insert into public.audit_log (id, org_id, actor_user_id, action, entity, entity_id)
  values (gen_random_uuid(), v_org, null, 'account.closed', 'account_closure', p_id);

  return jsonb_build_object('org_id', v_org, 'org_name', v_name, 'emails', v_emails);
end
$$;
