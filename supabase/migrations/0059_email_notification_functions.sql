-- Email notifications (docs/specs/emails.md): the ops functions the new email jobs call. Hand-written;
-- the column they use (subscriptions.trial_ending_emailed_at) is in 0058. Like
-- ops.shift_z_email_data these read login addresses (auth.users) inside the ops layer: a swap point
-- if the auth provider changes. They return only what an email needs, never to `authenticated`.

-- ---------------------------------------------------------------- ops.org_owner_emails
-- Every owner of one business, for the welcome and account-reopened emails.
create function ops.org_owner_emails(p_org uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'org_id', o.id,
    'org_name', o.name,
    'emails', coalesce((
      select jsonb_agg(distinct lower(u.email))
        from public.memberships m
        join auth.users u on u.id = m.user_id
       where m.org_id = o.id and m.role = 'owner' and u.email is not null), '[]'::jsonb))
    from public.organisations o
   where o.id = p_org;
$$;
revoke all on function ops.org_owner_emails(uuid) from public, anon, authenticated;
grant execute on function ops.org_owner_emails(uuid) to service_role, tillflow_ops;

-- ---------------------------------------------------------------- ops.trial_ending_candidates
-- Businesses still on trial whose trial ends within p_days Irish calendar days and that have not
-- had the reminder yet (a job that was down still catches them while the trial runs).
create function ops.trial_ending_candidates(p_today date, p_days int) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'org_id', o.id,
           'org_name', o.name,
           'trial_ends_on', (o.trial_ends_at at time zone 'Europe/Dublin')::date) order by o.id),
         '[]'::jsonb)
    from public.subscriptions s
    join public.organisations o on o.id = s.org_id
   where s.status = 'trial'
     -- Not yet told, or told for an earlier trial end (an extended trial is reminded again).
     and (s.trial_ending_emailed_at is null
          or s.trial_ending_emailed_at < o.trial_ends_at - make_interval(days => greatest(p_days, 0) + 1))
     and o.status = 'trial'
     and o.trial_ends_at is not null
     and o.trial_ends_at > now()
     and (o.trial_ends_at at time zone 'Europe/Dublin')::date - p_today <= greatest(p_days, 0);
$$;
revoke all on function ops.trial_ending_candidates(date, int) from public, anon, authenticated;
grant execute on function ops.trial_ending_candidates(date, int) to service_role, tillflow_ops;

-- Claims the reminder: true exactly once per business, so two workers never both send it.
create function ops.trial_ending_claim(p_org uuid, p_days int) returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_done boolean;
begin
  update public.subscriptions s
     set trial_ending_emailed_at = now()
    from public.organisations o
   where s.org_id = p_org and o.id = s.org_id and s.status = 'trial'
     and (s.trial_ending_emailed_at is null
          or s.trial_ending_emailed_at < o.trial_ends_at - make_interval(days => greatest(p_days, 0) + 1))
  returning true into v_done;
  return coalesce(v_done, false);
end;
$$;
revoke all on function ops.trial_ending_claim(uuid, int) from public, anon, authenticated;
grant execute on function ops.trial_ending_claim(uuid, int) to service_role, tillflow_ops;

-- Gives the claim back when no email could be sent, so the next run tries again.
create function ops.trial_ending_release(p_org uuid) returns void
language sql volatile security definer set search_path = ''
as $$
  update public.subscriptions set trial_ending_emailed_at = null
   where org_id = p_org and status = 'trial';
$$;
revoke all on function ops.trial_ending_release(uuid) from public, anon, authenticated;
grant execute on function ops.trial_ending_release(uuid) to service_role, tillflow_ops;

-- ---------------------------------------------------------------- ops.import_notify_data
-- What the "import finished" email needs: the shop, the kind, the counts and the uploader's address.
-- Nothing from the file itself. Null until the import has finished or failed.
create function ops.import_notify_data(p_import uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'org_id', j.org_id,
    'org_name', o.name,
    'type', j.type,
    'status', j.status,
    'created', j.created_count,
    'updated', j.updated_count,
    'skipped', j.skipped_count + j.error_count,
    'email', (select lower(u.email) from auth.users u where u.id = j.created_by))
    from public.import_jobs j
    join public.organisations o on o.id = j.org_id
   where j.id = p_import and j.status in ('done', 'failed');
$$;
revoke all on function ops.import_notify_data(uuid) from public, anon, authenticated;
grant execute on function ops.import_notify_data(uuid) to service_role, tillflow_ops;

-- ---------------------------------------------------------------- ops.billing_invoice_context
-- Same as 0055 plus the subscription's resumed_on, so the "payment received" job can tell that a
-- payment just reopened a paused business. Grants are kept by `create or replace`.
create or replace function ops.billing_invoice_context(p_invoice uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'invoice', to_jsonb(i),
    'org_name', o.name, 'legal_name', o.legal_name, 'vat_number', o.vat_number,
    'sub_status', s.status,
    'resumed_on', s.resumed_on,
    'emails', coalesce((
      select jsonb_agg(distinct lower(u.email))
        from public.memberships m join auth.users u on u.id = m.user_id
       where m.org_id = i.org_id and m.role = 'owner' and u.email is not null), '[]'::jsonb))
    from public.billing_invoices i
    join public.organisations o on o.id = i.org_id
    left join public.subscriptions s on s.org_id = i.org_id
   where i.id = p_invoice
$$;
