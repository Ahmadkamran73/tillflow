-- Superadmin dashboard (/superadmin): one read function, no new table.
--
-- public.admin_dashboard() returns platform-wide counts, three time series and two short lists.
-- Like every admin_* function it checks app.is_platform_admin() FIRST (platform_admins row AND a
-- two-step session) and raises 42501 otherwise. It is SECURITY DEFINER because it reads across shops.
-- What it returns about shops' trading is a COUNT of sales summed over all shops, never one shop's
-- figures. The activity list gives action, business name and time only: no notes, amounts, actors or
-- bank references. Not audit-logged, like admin_list_orgs (audit rows belong to one business).
--
-- Our own test businesses (name starts with "QA Test") are left out of everything and only counted.
-- Weeks, months and "today" are Irish (Europe/Dublin); the sales series uses each shop's local day.

create function app.is_test_business(p_name text) returns boolean
language sql immutable set search_path = ''
as $$ select coalesce(p_name, '') ilike 'QA Test%' $$;
revoke all on function app.is_test_business(text) from public, anon, authenticated;

create function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Dublin')::date;
  v_month date := date_trunc('month', now() at time zone 'Europe/Dublin')::date;
  v_week date := date_trunc('week', now() at time zone 'Europe/Dublin')::date;
  v jsonb;
begin
  if not (select app.is_platform_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  with orgs as (
    select o.id, o.name, o.business_type, o.status as org_status, o.created_at, o.trial_ends_at,
           (o.created_at at time zone 'Europe/Dublin')::date as created_on,
           -- One state per business, so the four add up to the total. Closed ones are in none.
           case when o.status = 'closed' then 'closed'
                when o.status = 'read_only' then 'paused'
                when s.status = 'overdue' then 'overdue'
                when o.status = 'trial' then 'trial'
                else 'active' end as state
      from public.organisations o
      left join public.subscriptions s on s.org_id = o.id
     where not app.is_test_business(o.name)
  ), invoices as (
    select i.status, i.total_cents, i.paid_on, i.due_on
      from public.billing_invoices i join orgs on orgs.id = i.org_id
     where i.status in ('issued', 'paid')
  )
  select jsonb_build_object(
    'cards', jsonb_build_object(
      'businesses', (select count(*) from orgs where state <> 'closed'),
      'new_this_month', (select count(*) from orgs where state <> 'closed' and created_on >= v_month),
      'trial', (select count(*) from orgs where state = 'trial'),
      'trials_ending_7d', (select count(*) from orgs where state = 'trial'
                             and trial_ends_at >= now() and trial_ends_at < now() + interval '7 days'),
      'active', (select count(*) from orgs where state = 'active'),
      'overdue', (select count(*) from orgs where state = 'overdue'),
      'paused', (select count(*) from orgs where state = 'paused'),
      'received_month_cents', (select coalesce(sum(total_cents), 0) from invoices
                                where status = 'paid' and paid_on >= v_month and paid_on <= v_today),
      'unpaid_invoices', (select count(*) from invoices where status = 'issued'),
      'unpaid_cents', (select coalesce(sum(total_cents), 0) from invoices where status = 'issued'),
      'past_due_invoices', (select count(*) from invoices where status = 'issued' and due_on < v_today),
      'tills_paired', (select count(*) from public.registers r join orgs on orgs.id = r.org_id
                        where orgs.state <> 'closed' and r.device_token_hash is not null),
      'tills_seen_24h', (select count(*) from public.registers r join orgs on orgs.id = r.org_id
                          where orgs.state <> 'closed' and r.device_token_hash is not null
                            and r.last_seen_at >= now() - interval '24 hours'),
      'test_businesses', (select count(*) from public.organisations o where app.is_test_business(o.name))),
    'signups_by_week', (
      select jsonb_agg(jsonb_build_object('from', d.day, 'value', coalesce(c.n, 0)) order by d.day)
        from (select (v_week - 7 * g)::date as day from generate_series(0, 11) g) d
        left join (select date_trunc('week', created_on::timestamp)::date as day, count(*) as n
                     from orgs group by 1) c on c.day = d.day),
    'received_by_month', (
      select jsonb_agg(jsonb_build_object('from', d.day, 'value', coalesce(c.n, 0)) order by d.day)
        from (select (v_month - make_interval(months => g))::date as day from generate_series(0, 11) g) d
        left join (select date_trunc('month', paid_on::timestamp)::date as day, sum(total_cents) as n
                     from invoices where status = 'paid' and paid_on <= v_today group by 1) c on c.day = d.day),
    -- From the per-shop daily summary (rebuilt every few minutes), so no scan of the sales table.
    'sales_by_day', (
      select jsonb_agg(jsonb_build_object('from', d.day, 'value', coalesce(c.n, 0)) order by d.day)
        from (select (v_today - g)::date as day from generate_series(0, 29) g) d
        left join (select x.day, sum(x.sales_count) as n
                     from public.daily_sales_summary x join orgs on orgs.id = x.org_id
                    where x.dim = 'total' and x.day between v_today - 29 and v_today
                    group by 1) c on c.day = d.day),
    'newest', (
      select coalesce(jsonb_agg(to_jsonb(n) order by n.created_at desc, n.id), '[]'::jsonb)
        from (select x.id, x.name, x.business_type, x.state, x.created_at,
                     greatest(
                       (select max(sa.received_at) from public.sales sa where sa.org_id = x.id),
                       (select max(r.last_seen_at) from public.registers r where r.org_id = x.id)) as last_active_at
                from (select * from orgs order by created_at desc, id limit 8) x) n),
    'activity', (
      select coalesce(jsonb_agg(to_jsonb(a) order by a.at desc, a.id), '[]'::jsonb)
        from (select l.id, l.action, l.created_at as at, l.org_id, orgs.name
                from public.audit_log l join orgs on orgs.id = l.org_id
               where l.action in ('organisation.created', 'billing.invoice_issued', 'billing.marked_paid',
                                  'billing.paused', 'billing.unpaused', 'superadmin.paused',
                                  'superadmin.trial_extended', 'superadmin.trial_ended',
                                  'account.closure_requested', 'account.closure_cancelled', 'account.closed')
                 and l.created_at >= now() - interval '90 days'
               order by l.created_at desc, l.id
               limit 10) a)
  ) into v;
  return v;
end
$$;

revoke all on function public.admin_dashboard() from public, anon;
grant execute on function public.admin_dashboard() to authenticated;
