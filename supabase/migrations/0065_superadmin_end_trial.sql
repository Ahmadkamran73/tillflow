-- Superadmin: "End trial now", and trial/pause actions that work before billing has started.
--
-- Functions only, no new table.
--
-- 1. app.superadmin_subscription(org): the billing job gives a business its subscription row (and its
--    trial end date) only once a monthly price is set (ops.billing_ensure_subscriptions). Until then
--    admin_extend_trial and admin_pause found no row and refused every business with "no such
--    business". This helper creates the same trial row the job would (same trial end rule, trial
--    length from platform_settings) and then locks it, so the subscription-first lock order of 0055
--    and 0057 is kept. price_cents is a snapshot only (the invoice run overwrites it with the amount
--    invoiced; nothing reads it as the current price), so 0 is stored while no price is saved.
--    A closed or paused business gets no new row and is refused as before.
--
-- 2. admin_extend_trial and admin_pause: replaced to use the helper; otherwise unchanged.
--
-- 3. public.admin_end_trial(org, note): ends a business's trial now (trial_ends_at = now()), so the
--    next invoice run issues the first invoice for a period starting today; the business becomes
--    active when that invoice is marked paid (admin_mark_paid), as for every other business. Only a
--    business still on its trial with no invoice yet. Platform admin on aal2 only, a 5 to 300
--    character note, an audit row hidden from the business (superadmin.*). The app queues the invoice
--    run straight after, so the invoice does not wait for the hourly job. Refused while no monthly
--    price is saved in platform_settings: the trial would end and nothing would be invoiced.
--
-- 4. ops.billing_ensure_subscriptions: replaced with "on conflict (org_id) do nothing", so a row the
--    helper above created a moment earlier cannot fail the hourly invoice run with a unique violation.

-- ---------------------------------------------------------------- app.superadmin_subscription
create function app.superadmin_subscription(p_org uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_trial_days int := coalesce((select s.trial_days from public.platform_settings s where s.id = 1), 14);
  v_price int := coalesce((select s.price_cents from public.platform_settings s where s.id = 1), 0);
  v_created uuid;
begin
  insert into public.subscriptions (id, org_id, status, price_cents)
  select gen_random_uuid(), o.id, 'trial', v_price
    from public.organisations o
   where o.id = p_org and o.status in ('trial', 'active')
     and not exists (select 1 from public.subscriptions s where s.org_id = o.id)
  on conflict (org_id) do nothing
  returning org_id into v_created;
  if v_created is not null then
    -- The same trial end as ops.billing_ensure_subscriptions: never one that ended in the past.
    update public.organisations o
       set trial_ends_at = coalesce(
             o.trial_ends_at,
             case when o.created_at + make_interval(days => v_trial_days) > now()
                  then o.created_at + make_interval(days => v_trial_days)
                  else now() + make_interval(days => v_trial_days) end)
     where o.id = p_org;
  end if;
  perform 1 from public.subscriptions s where s.org_id = p_org for update;
  if not found then
    raise exception 'no such business' using errcode = '22023';
  end if;
end
$$;
revoke all on function app.superadmin_subscription(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- admin_extend_trial (replaced)
create or replace function public.admin_extend_trial(p_org uuid, p_days int, p_note text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
  v_before timestamptz;
  v_old timestamptz;
  v_new timestamptz;
begin
  if not (select app.is_platform_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_days is null or p_days < 1 or p_days > 90 then
    raise exception 'days must be 1 to 90' using errcode = '22023';
  end if;
  if char_length(v_note) < 5 or char_length(v_note) > 300 then
    raise exception 'a note of 5 to 300 characters is required' using errcode = '22023';
  end if;
  -- What the audit row calls "before" is read first: the helper may stamp a trial end.
  select o.trial_ends_at into v_before from public.organisations o where o.id = p_org;
  -- Subscription lock first (created if billing has not started yet).
  perform app.superadmin_subscription(p_org);
  select o.trial_ends_at into v_old from public.organisations o
   where o.id = p_org and o.status = 'trial'
     and exists (select 1 from public.subscriptions s where s.org_id = p_org and s.status = 'trial');
  if not found then
    raise exception 'business is not on a trial' using errcode = '22023';
  end if;
  v_new := greatest(coalesce(v_old, now()), now()) + make_interval(days => p_days);
  update public.organisations set trial_ends_at = v_new, updated_at = now() where id = p_org;
  perform app.superadmin_audit(p_org, 'superadmin.trial_extended', 'organisation', p_org,
    jsonb_build_object('trial_ends_at', v_before),
    jsonb_build_object('trial_ends_at', v_new, 'days', p_days, 'note', v_note));
end
$$;

-- ---------------------------------------------------------------- admin_pause (replaced)
create or replace function public.admin_pause(p_org uuid, p_note text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
begin
  if not (select app.is_platform_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if char_length(v_note) < 5 or char_length(v_note) > 300 then
    raise exception 'a note of 5 to 300 characters is required' using errcode = '22023';
  end if;
  perform app.superadmin_subscription(p_org);
  update public.organisations set status = 'read_only', updated_at = now()
   where id = p_org and status in ('trial', 'active');
  if not found then
    raise exception 'business cannot be paused' using errcode = '22023';
  end if;
  update public.subscriptions set status = 'paused', paused_at = now(), hold_until = null, updated_at = now()
   where org_id = p_org;
  perform app.superadmin_audit(p_org, 'superadmin.paused', 'organisation', p_org, null,
    jsonb_build_object('note', v_note));
end
$$;

-- ---------------------------------------------------------------- admin_end_trial
create function public.admin_end_trial(p_org uuid, p_note text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
  v_before timestamptz;
  v_new timestamptz := now();
begin
  if not (select app.is_platform_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if char_length(v_note) < 5 or char_length(v_note) > 300 then
    raise exception 'a note of 5 to 300 characters is required' using errcode = '22023';
  end if;
  if (select s.price_cents from public.platform_settings s where s.id = 1) is null then
    raise exception 'no monthly price is set' using errcode = '22023';
  end if;
  select o.trial_ends_at into v_before from public.organisations o where o.id = p_org;
  perform app.superadmin_subscription(p_org);
  perform 1 from public.organisations o
   where o.id = p_org and o.status = 'trial'
     and exists (select 1 from public.subscriptions s where s.org_id = p_org and s.status = 'trial');
  if not found then
    raise exception 'business is not on a trial' using errcode = '22023';
  end if;
  if exists (select 1 from public.billing_invoices i where i.org_id = p_org and i.status <> 'void') then
    raise exception 'business already has an invoice' using errcode = '22023';
  end if;
  update public.organisations set trial_ends_at = v_new, updated_at = now() where id = p_org;
  perform app.superadmin_audit(p_org, 'superadmin.trial_ended', 'organisation', p_org,
    jsonb_build_object('trial_ends_at', v_before),
    jsonb_build_object('trial_ends_at', v_new, 'note', v_note));
end
$$;

-- ---------------------------------------------------------------- ops.billing_ensure_subscriptions (replaced)
create or replace function ops.billing_ensure_subscriptions(p_trial_days int, p_price_cents int) returns int
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_count int;
begin
  if p_trial_days is null or p_trial_days < 0 or p_price_cents is null or p_price_cents < 0 then
    raise exception 'bad billing settings' using errcode = '22023';
  end if;
  with fresh as (
    insert into public.subscriptions (id, org_id, status, price_cents)
    select gen_random_uuid(), o.id, 'trial', p_price_cents
      from public.organisations o
     where o.status in ('trial', 'active')
       and not exists (select 1 from public.subscriptions s where s.org_id = o.id)
    on conflict (org_id) do nothing
    returning org_id
  )
  update public.organisations o
     set trial_ends_at = coalesce(
           o.trial_ends_at,
           case when o.created_at + make_interval(days => p_trial_days) > now()
                then o.created_at + make_interval(days => p_trial_days)
                else now() + make_interval(days => p_trial_days) end)
    from fresh f
   where o.id = f.org_id;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

revoke all on function public.admin_end_trial(uuid, text) from public, anon;
grant execute on function public.admin_end_trial(uuid, text) to authenticated;
