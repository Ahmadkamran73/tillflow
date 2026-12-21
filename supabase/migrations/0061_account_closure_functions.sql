-- Close account (docs/specs/legal-and-data-rights.md). Hand-written; the table is in 0060.
--
-- The life of a closure:
--   request  (owner, signed in again within 10 minutes)  -> business read-only for 30 days
--   cancel   (owner, any time before the erase)           -> business as it was
--   erase    (job, after effective_at)                    -> personal data erased, logins deleted,
--                                                            business `closed`; sales, VAT and billing
--                                                            records stay
--   purge    (job, six years after the last record)       -> everything about the business deleted
--
-- OWNER REVIEW WANTED: the purge is the one place a record that is otherwise append-only is deleted.
-- It works through ONE switch (app.purge_allowed), set only inside ops.closure_purge for one business
-- and only for DELETE, never UPDATE. Client roles hold no DELETE privilege on these tables, so the
-- switch cannot be used by them.

-- ---------------------------------------------------------------- RLS on account_closures
alter table public.account_closures enable row level security;
revoke all on public.account_closures from anon, authenticated;
grant select on public.account_closures to authenticated;
create policy account_closures_select on public.account_closures for select to authenticated
  using (org_id in (select app.owner_org_ids()));
create policy account_closures_deny_write on public.account_closures as restrictive
  for insert to anon, authenticated with check (false);
create policy account_closures_deny_update on public.account_closures as restrictive
  for update to anon, authenticated using (false) with check (false);
create policy account_closures_deny_delete on public.account_closures as restrictive
  for delete to anon, authenticated using (false);

-- ---------------------------------------------------------------- a pending closure is read-only
-- Billing can flip a business back to `active` (a payment marked as paid) while a closure is
-- pending; the business must stay read-only regardless.
create or replace function app.org_writable(p_org uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select o.status in ('trial', 'active') from public.organisations o where o.id = p_org), false)
     and not exists (select 1 from public.account_closures c
                      where c.org_id = p_org and c.cancelled_at is null and c.erased_at is null)
$$;

-- A till that was offline when the owner asked to close can still hand in what it sold BEFORE the
-- request, for as long as the closure is pending (those sales are records the law makes us keep).
create or replace function app.org_accepts_at(p_org uuid, p_at timestamptz) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.org_writable(p_org)
      or exists (select 1 from public.subscriptions s
                  where s.org_id = p_org and s.paused_at is not null and p_at is not null
                    and p_at < s.paused_at
                    and now() < s.paused_at + interval '3 days')
      or exists (select 1 from public.account_closures c
                  where c.org_id = p_org and c.cancelled_at is null and c.erased_at is null
                    and p_at is not null and p_at < c.requested_at)
$$;

-- ---------------------------------------------------------------- the purge switch
-- Honoured only when the code runs as the owner of ops.closure_purge (the migration role), so a
-- client role that sets the setting by hand gains nothing even if it ever held a DELETE grant.
create function app.purge_allowed(p_org uuid) returns boolean
language plpgsql stable set search_path = ''
as $$
begin
  -- plpgsql so ops.closure_purge, created further down, is looked up when this runs.
  return coalesce(nullif(current_setting('tillflow.purge_org', true), '') = p_org::text, false)
     and current_user = (select pg_get_userbyid(p.proowner) from pg_catalog.pg_proc p
                          where p.proname = 'closure_purge' and p.pronargs = 1
                            and p.pronamespace = (select n.oid from pg_catalog.pg_namespace n
                                                   where n.nspname = 'ops'));
end
$$;
revoke all on function app.purge_allowed(uuid) from public;
grant execute on function app.purge_allowed(uuid) to authenticated, service_role, tillflow_ops;

create or replace function app.forbid_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and app.purge_allowed((to_jsonb(old) ->> 'org_id')::uuid) then
    return old;
  end if;
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end
$$;

create or replace function app.audit_log_reject_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and app.purge_allowed(old.org_id) then
    return old;
  end if;
  raise exception 'audit_log is append-only' using errcode = '42501';
end
$$;

create or replace function app.billing_invoice_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and app.purge_allowed(old.org_id) then
    return old;
  end if;
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'invoices are never deleted' using errcode = '42501';
  end if;
  if (new.id, new.org_id, new.invoice_no, new.period_start, new.period_end, new.amount_ex_vat_cents,
      new.vat_rate_bp, new.vat_cents, new.total_cents, new.issued_at, new.due_on, new.payment_reference,
      new.created_at, new.supplier_name, new.supplier_address, new.supplier_vat_number,
      new.customer_name, new.customer_address, new.customer_vat_number)
     is distinct from
     (old.id, old.org_id, old.invoice_no, old.period_start, old.period_end, old.amount_ex_vat_cents,
      old.vat_rate_bp, old.vat_cents, old.total_cents, old.issued_at, old.due_on, old.payment_reference,
      old.created_at, old.supplier_name, old.supplier_address, old.supplier_vat_number,
      old.customer_name, old.customer_address, old.customer_vat_number) then
    raise exception 'an issued invoice cannot be changed' using errcode = '42501';
  end if;
  if old.status <> 'issued' and new is distinct from old then
    raise exception 'a paid or void invoice cannot be changed' using errcode = '42501';
  end if;
  if old.status = 'issued' and new.status = 'issued'
     and (new.paid_at, new.paid_on, new.bank_reference, new.marked_paid_by)
         is distinct from (old.paid_at, old.paid_on, old.bank_reference, old.marked_paid_by) then
    raise exception 'payment details are set only when marking paid' using errcode = '42501';
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------- public.request_account_closure
-- Owner only, and only after signing in again in the last 10 minutes (TF003, like the data export).
-- Returns the day the erase happens. The business is read-only from now on.
create function public.request_account_closure(p_org uuid, p_id uuid) returns timestamptz
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := (select app.current_user_id());
  v_status public.org_status;
  v_effective timestamptz := now() + interval '30 days';
begin
  if p_org is null or p_id is null or p_org not in (select app.owner_org_ids()) then
    raise exception 'owners only' using errcode = '42501';
  end if;
  if not (select app.recent_auth(600)) then
    raise exception 'confirm your identity again' using errcode = 'TF003';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('account_closure:' || p_org::text, 0));
  select o.status into v_status from public.organisations o where o.id = p_org for update;
  if v_status is null or v_status = 'closed' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.account_closures c
              where c.org_id = p_org and c.cancelled_at is null and c.erased_at is null) then
    raise exception 'a closure is already pending' using errcode = '22023';
  end if;
  insert into public.account_closures (id, org_id, requested_by, effective_at, prior_status)
  values (p_id, p_org, v_user, v_effective, v_status::text);
  update public.organisations set status = 'read_only', updated_at = now() where id = p_org;
  insert into public.audit_log (id, org_id, actor_user_id, action, entity, entity_id, after)
  values (gen_random_uuid(), p_org, v_user, 'account.closure_requested', 'account_closure', p_id,
          jsonb_build_object('effective_at', v_effective));
  return v_effective;
end
$$;
revoke all on function public.request_account_closure(uuid, uuid) from public, anon;
grant execute on function public.request_account_closure(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- public.cancel_account_closure
-- Owner only, until the personal data has been erased. Puts the business back as it was.
create function public.cancel_account_closure(p_org uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := (select app.current_user_id());
  c record;
  v_back text;
begin
  if p_org is null or p_org not in (select app.owner_org_ids()) then
    raise exception 'owners only' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('account_closure:' || p_org::text, 0));
  select * into c from public.account_closures x
   where x.org_id = p_org and x.cancelled_at is null and x.erased_at is null for update;
  if not found then
    raise exception 'no closure is pending' using errcode = '22023';
  end if;
  -- A business that was paused for non-payment goes back to paused, unless it has been paid since.
  -- Paused for non-payment (before the request or during the 30 days) stays paused; otherwise back
  -- to what it was, and a business that was only read-only because of a payment since made is active.
  v_back := case
              when exists (select 1 from public.subscriptions s
                            where s.org_id = p_org and s.status = 'paused') then 'read_only'
              when c.prior_status = 'read_only' then 'active'
              else c.prior_status
            end;
  update public.account_closures set cancelled_at = now() where id = c.id;
  update public.organisations set status = v_back::public.org_status, updated_at = now()
   where id = p_org and status <> 'closed';
  insert into public.audit_log (id, org_id, actor_user_id, action, entity, entity_id)
  values (gen_random_uuid(), p_org, v_user, 'account.closure_cancelled', 'account_closure', c.id);
end
$$;
revoke all on function public.cancel_account_closure(uuid) from public, anon;
grant execute on function public.cancel_account_closure(uuid) to authenticated;

-- ---------------------------------------------------------------- ops.closure_* (jobs only)
-- Closures whose 30 days are over and not yet erased.
create function ops.closure_due() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'org_id', c.org_id) order by c.effective_at), '[]'::jsonb)
    from public.account_closures c
   where c.cancelled_at is null and c.erased_at is null and c.effective_at <= now()
$$;

-- Closures with 7 days or less to go that have not had the reminder.
create function ops.closure_reminder_due() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'org_id', c.org_id,
           'effective_at', c.effective_at) order by c.effective_at), '[]'::jsonb)
    from public.account_closures c
   where c.cancelled_at is null and c.erased_at is null and c.reminder_sent_at is null
     and c.effective_at > now() and c.effective_at <= now() + interval '7 days'
$$;

-- True once, for the worker that gets to send the reminder.
create function ops.closure_reminder_claim(p_id uuid) returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare v_done boolean;
begin
  update public.account_closures set reminder_sent_at = now()
   where id = p_id and cancelled_at is null and erased_at is null and reminder_sent_at is null
     and effective_at > now()
  returning true into v_done;
  return coalesce(v_done, false);
end
$$;

-- The data the closure emails need: business name, the day, every owner's address.
create function ops.closure_email_data(p_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('org_id', c.org_id, 'org_name', o.name, 'effective_at', c.effective_at,
           'emails', coalesce((
             select jsonb_agg(distinct lower(u.email))
               from public.memberships m join auth.users u on u.id = m.user_id
              where m.org_id = c.org_id and m.role = 'owner' and u.email is not null), '[]'::jsonb))
    from public.account_closures c join public.organisations o on o.id = c.org_id
   where c.id = p_id and c.cancelled_at is null and c.erased_at is null
$$;

-- ---------------------------------------------------------------- ops.closure_erase
-- Erases the PERSONAL data of one business and closes it. Idempotent. Returns the business name and
-- the owners' addresses read BEFORE their logins are deleted, so the job can send the last email.
--
-- Erased: customers (the same scrub as anonymise_customer), supplier contacts, staff names and PIN
-- hashes, till tokens and pairing codes, uploaded import files and what they held, export files,
-- rejected-sale copies, and the login accounts of people who belong to no other business.
-- Kept (no personal data, or required by law): sales, lines, payments, refunds, shifts, stock ledger,
-- catalogue, billing invoices, audit rows, and the (now nameless) membership rows that attribute them.
create function ops.closure_erase(p_id uuid) returns jsonb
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

-- ---------------------------------------------------------------- ops.closure_purge_due / purge
-- Six years after the last record the business made (a sale, refund, invoice or audit row) and after
-- it was closed. p_years exists so tests can use 0; the job always uses the default.
create function app._closure_purge_due(p_years int) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'org_id', c.org_id) order by c.erased_at), '[]'::jsonb)
    from public.account_closures c
   where c.erased_at is not null and c.purged_at is null
     and greatest(
           c.erased_at,
           coalesce((select max(s.completed_at) from public.sales s where s.org_id = c.org_id), c.erased_at),
           coalesce((select max(r.completed_at) from public.refunds r where r.org_id = c.org_id), c.erased_at),
           coalesce((select max(i.issued_at) from public.billing_invoices i where i.org_id = c.org_id), c.erased_at),
           coalesce((select max(a.created_at) from public.audit_log a where a.org_id = c.org_id), c.erased_at)
         ) + make_interval(years => greatest(p_years, 0)) <= now()
$$;

-- Deletes every row of one business, then the business. Tables are tried in turn and the ones still
-- referenced by others wait for the next pass, so no list of tables has to be kept in step with the
-- schema. Re-checks that the closure is due.
create function app._closure_purge(p_id uuid, p_years int) returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  c record;
  v_tables text[];
  t text;
  v_progress boolean;
  v_pass int := 0;
begin
  select * into c from public.account_closures x where x.id = p_id for update;
  if not found or c.erased_at is null or c.purged_at is not null
     or not exists (select 1 from jsonb_array_elements(app._closure_purge_due(p_years)) e
                     where (e ->> 'id')::uuid = p_id) then
    return false;
  end if;

  perform set_config('tillflow.purge_org', c.org_id::text, true);

  select array_agg(i.table_name::text order by i.table_name) into v_tables
    from information_schema.columns i
    join information_schema.tables tb
      on tb.table_schema = i.table_schema and tb.table_name = i.table_name and tb.table_type = 'BASE TABLE'
   where i.table_schema = 'public' and i.column_name = 'org_id'
     and i.table_name not in ('account_closures', 'organisations');

  while coalesce(array_length(v_tables, 1), 0) > 0 loop
    v_pass := v_pass + 1;
    if v_pass > 100 then
      raise exception 'purge could not order the tables' using errcode = '55000';
    end if;
    v_progress := false;
    foreach t in array v_tables loop
      begin
        execute format('delete from public.%I where org_id = $1', t) using c.org_id;
        v_tables := array_remove(v_tables, t);
        v_progress := true;
      exception when foreign_key_violation then
        null; -- something still points at these rows; try again after the others
      end;
    end loop;
    if not v_progress then
      raise exception 'purge is stuck on %', v_tables using errcode = '55000';
    end if;
  end loop;

  delete from public.organisations where id = c.org_id;
  perform set_config('tillflow.purge_org', '', true);
  update public.account_closures set purged_at = now() where id = p_id;
  return true;
end
$$;

-- The granted entry points have the six years built in. The inner functions take the number of
-- years only so tests can use 0; nobody but the migration role may call them.
create function ops.closure_purge_due() returns jsonb
language sql stable security definer set search_path = ''
as $$ select app._closure_purge_due(6) $$;
create function ops.closure_purge(p_id uuid) returns boolean
language sql volatile security definer set search_path = ''
as $$ select app._closure_purge(p_id, 6) $$;
revoke all on function app._closure_purge_due(int), app._closure_purge(uuid, int)
  from public, anon, authenticated, service_role, tillflow_ops;

revoke all on function ops.closure_due(), ops.closure_reminder_due(), ops.closure_reminder_claim(uuid),
  ops.closure_email_data(uuid), ops.closure_erase(uuid), ops.closure_purge_due(),
  ops.closure_purge(uuid) from public, anon, authenticated;
grant execute on function ops.closure_due(), ops.closure_reminder_due(), ops.closure_reminder_claim(uuid),
  ops.closure_email_data(uuid), ops.closure_erase(uuid), ops.closure_purge_due(),
  ops.closure_purge(uuid) to service_role, tillflow_ops;
