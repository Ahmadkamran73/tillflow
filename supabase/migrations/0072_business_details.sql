-- VAT registration and business details (Settings > Business details). Hand-written.
-- 0071 holds the days a shop started or stopped being registered for VAT. app.org_tax_rates turns
-- that into the shop's own effective-dated rates, and everything that prices a sale reads those, so
-- an offline sale of last week keeps last week's status.

alter table public.vat_status_changes enable row level security;
revoke all on public.vat_status_changes from anon, authenticated;
grant select on public.vat_status_changes to authenticated;

create policy vat_status_changes_select on public.vat_status_changes
  for select to authenticated using (org_id in (select app.manager_org_ids()));

-- A paused business could still edit its own row directly (0001's column grant): same rule as the
-- other settings tables (0056).
create policy organisations_org_writable_upd on public.organisations as restrictive
  for update to authenticated using (app.org_writable(id)) with check (app.org_writable(id));

-- ---------------------------------------------------------------- app.org_tax_rates
-- The Irish rates, cut at the days the status changed; 0% while the shop is not registered.
-- Internal: callers check who is asking.
create function app.org_tax_rates(p_org uuid)
returns table (country text, code text, rate_bp integer, valid_from date, valid_to date)
language sql stable security definer set search_path = ''
as $$
  with status as (
    select s.registered, s.valid_from,
           lead(s.valid_from) over (order by s.valid_from) - 1 as valid_to
      from (select true as registered, date '0001-01-01' as valid_from
            union all
            select v.registered, v.valid_from
              from public.vat_status_changes v where v.org_id = p_org) s
  )
  select t.country, t.code, case when s.registered then t.rate_bp else 0 end,
         greatest(t.valid_from, s.valid_from), least(t.valid_to, s.valid_to)
    from public.tax_rates t
    join status s on s.valid_from <= coalesce(t.valid_to, 'infinity'::date)
                 and coalesce(s.valid_to, 'infinity'::date) >= t.valid_from
   where t.country = 'IE'
$$;
revoke all on function app.org_tax_rates(uuid) from public, anon, authenticated;

-- The same for a signed-in member of the shop; nothing for anyone else.
create function public.org_tax_rates(p_org uuid)
returns table (country text, code text, rate_bp integer, valid_from date, valid_to date)
language sql stable security definer set search_path = ''
as $$
  select r.* from app.org_tax_rates(p_org) r
   where p_org in (select app.current_org_ids())
$$;
revoke all on function public.org_tax_rates(uuid) from public, anon;
grant execute on function public.org_tax_rates(uuid) to authenticated;

-- ---------------------------------------------------------------- public.set_business_details
-- Owner only (aal2 when two-step is on), refused while the business is paused. A shop that has sold
-- anything changes VAT status from its next local day: a status holds for whole days, so today's
-- sales (synced or still on a till) keep the VAT their receipts show, and tills learn of it before
-- it starts. A shop with no sales changes at once. The VAT number is kept when the shop is not
-- registered (it is then never printed), for the receipts of its registered days. The audit row names what changed, not the values: a sole trader's
-- name and address are personal data.
create function public.set_business_details(p_org uuid, p jsonb, p_audit_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select app.current_user_id());
  o public.organisations%rowtype;
  l public.locations%rowtype;
  v_name text := btrim(coalesce(p ->> 'name', ''));
  v_legal text := nullif(btrim(p ->> 'legal_name'), '');
  v_vat text := nullif(btrim(p ->> 'vat_number'), '');
  v_address text := nullif(btrim(p ->> 'address'), '');
  v_eircode text := nullif(btrim(p ->> 'eircode'), '');
  v_footer text := nullif(btrim(p ->> 'receipt_footer'), '');
  v_registered boolean;
  v_from date;
  v_was boolean;
  v_changed text[];
begin
  if v_user is null or p_org is null or p_audit_id is null
     or not exists (select 1 from app.owner_org_ids() x where x = p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not app.org_writable(p_org) then
    raise exception 'read only' using errcode = 'TF004';
  end if;
  if jsonb_typeof(p -> 'vat_registered') is distinct from 'boolean'
     or replace(concat(v_name, v_legal, v_address, v_eircode, v_footer), E'\n', '') ~ '[[:cntrl:]]'
     or char_length(v_name) not between 1 and 120 or char_length(v_legal) > 120
     or char_length(v_address) > 300 or char_length(v_eircode) > 8 or char_length(v_footer) > 300 then
    raise exception 'invalid details' using errcode = '22023';
  end if;
  v_registered := (p ->> 'vat_registered')::boolean;

  select * into o from public.organisations x where x.id = p_org for update;
  if not v_registered then
    v_vat := o.vat_number;
  end if;
  -- The shop's single location (v1), as getLocation picks it.
  select * into l from public.locations x where x.org_id = p_org order by x.created_at limit 1 for update;
  if not found then
    raise exception 'no location' using errcode = '22023';
  end if;
  v_was := coalesce((select c.registered from public.vat_status_changes c
                      where c.org_id = p_org order by c.valid_from desc limit 1), true);

  v_changed := array_remove(array[
    case when o.name is distinct from v_name then 'name' end,
    case when o.legal_name is distinct from v_legal then 'legal_name' end,
    case when o.vat_number is distinct from v_vat then 'vat_number' end,
    case when l.address is distinct from v_address then 'address' end,
    case when l.eircode is distinct from v_eircode then 'eircode' end,
    case when l.receipt_footer is distinct from v_footer then 'receipt_footer' end,
    case when v_was <> v_registered then 'vat_registered' end], null);
  if cardinality(v_changed) = 0 then
    return;
  end if;

  update public.organisations set name = v_name, legal_name = v_legal, vat_number = v_vat
   where id = p_org;
  update public.locations set address = v_address, eircode = v_eircode, receipt_footer = v_footer
   where org_id = p_org and id = l.id;
  if v_was <> v_registered then
    v_from := (now() at time zone l.timezone)::date;
    if exists (select 1 from public.sales s where s.org_id = p_org) then
      v_from := v_from + 1;
    end if;
    insert into public.vat_status_changes (org_id, valid_from, registered, changed_by)
    values (p_org, v_from, v_registered, v_user)
    on conflict (org_id, valid_from) do update
      set registered = excluded.registered, changed_by = excluded.changed_by, changed_at = now();
  end if;

  insert into public.audit_log (id, org_id, actor_user_id, action, entity, entity_id, before, after)
  values (p_audit_id, p_org, v_user, 'organisation.details_changed', 'organisation', p_org,
          jsonb_build_object('vat_registered', v_was),
          jsonb_build_object('vat_registered', v_registered, 'vat_from', v_from, 'changed', to_jsonb(v_changed)));
end
$$;
revoke all on function public.set_business_details(uuid, jsonb, uuid) from public, anon;
grant execute on function public.set_business_details(uuid, jsonb, uuid) to authenticated;

-- ---------------------------------------------------------------- the till's rates (replaces 0023)
-- Only the tax_rates line of each function is new: the shop's own rates.
create or replace function ops.device_feed_meta(p_token_hash text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  d record;
  v_loc record;
begin
  select * into d from app.device_register(p_token_hash);
  if not found then
    return null;
  end if;
  select l.id, l.timezone, l.address, l.eircode, l.receipt_footer into v_loc
    from public.locations l where l.org_id = d.org_id and l.id = d.location_id;

  return jsonb_build_object(
    'org', (select jsonb_build_object(
        'business_type', o.business_type, 'name', o.name, 'legal_name', o.legal_name,
        'vat_number', o.vat_number, 'discount_override_bp', o.discount_override_bp)
      from public.organisations o where o.id = d.org_id),
    'location', jsonb_build_object(
        'id', v_loc.id, 'timezone', v_loc.timezone, 'address', v_loc.address,
        'eircode', v_loc.eircode, 'receipt_footer', v_loc.receipt_footer),
    'register', jsonb_build_object(
        'id', d.register_id,
        'name', (select r.name from public.registers r where r.id = d.register_id),
        'last_seq', coalesce((select max(s.receipt_seq) from public.sales s
                              where s.org_id = d.org_id and s.register_id = d.register_id), 0)),
    'tax_rates', coalesce((
        select jsonb_agg(jsonb_build_object('country', t.country, 'code', t.code, 'rate_bp', t.rate_bp,
                                            'valid_from', t.valid_from, 'valid_to', t.valid_to))
        from app.org_tax_rates(d.org_id) t), '[]'::jsonb),
    'staff', coalesce((
        select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'display_name', m.display_name,
                                            'role', m.role, 'pin_hash', m.pin_hash) order by m.display_name)
        from public.memberships m
        where m.org_id = d.org_id and m.pin_hash is not null and m.display_name is not null), '[]'::jsonb)
  );
end
$$;

create or replace function ops.device_sync_meta(p_token_hash text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  d record;
begin
  select * into d from app.device_register(p_token_hash);
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'timezone', (select l.timezone from public.locations l
                 where l.org_id = d.org_id and l.id = d.location_id),
    'discount_override_bp', (select o.discount_override_bp from public.organisations o
                             where o.id = d.org_id),
    'tax_rates', coalesce((
        select jsonb_agg(jsonb_build_object('country', t.country, 'code', t.code, 'rate_bp', t.rate_bp,
                                            'valid_from', t.valid_from, 'valid_to', t.valid_to))
        from app.org_tax_rates(d.org_id) t), '[]'::jsonb)
  );
end
$$;

