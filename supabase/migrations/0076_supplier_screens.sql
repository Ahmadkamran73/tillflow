-- Hand-written: add, edit and remove suppliers on screen (0047 only had the import).
-- Same rules as customers: managers and owners only, clients never write the table, audit rows hold
-- ids only. Functions only, no table change.

-- Create (unknown id) or edit. A removed supplier cannot be edited. A name another supplier already
-- uses fails on suppliers_org_name_key (23505).
create function public.save_supplier(p_org uuid, p_id uuid, p jsonb) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  c jsonb;
  v_exists boolean;
  v_archived timestamptz;
begin
  if p_org is null or p_org not in (select app.manager_org_ids()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not app.org_writable(p_org) then
    perform app.refuse_paused(p_org);
  end if;
  c := app.clean_customer(p); -- same field rules as customers and the supplier import
  select true, archived_at into v_exists, v_archived
    from public.suppliers where org_id = p_org and id = p_id for update;
  if v_exists then
    if v_archived is not null then
      raise exception 'supplier was removed' using errcode = '22023';
    end if;
    update public.suppliers set name = c ->> 'name', email = c ->> 'email', phone = c ->> 'phone',
           vat_number = c ->> 'vat_number', address = c ->> 'address', notes = c ->> 'notes'
     where org_id = p_org and id = p_id;
  else
    insert into public.suppliers (id, org_id, name, email, phone, vat_number, address, notes)
    values (p_id, p_org, c ->> 'name', c ->> 'email', c ->> 'phone', c ->> 'vat_number',
            c ->> 'address', c ->> 'notes');
  end if;
  insert into public.audit_log (id, org_id, actor_user_id, action, entity, entity_id)
  values (gen_random_uuid(), p_org, (select app.current_user_id()),
          case when v_exists then 'supplier.updated' else 'supplier.created' end, 'supplier', p_id);
  return p_id;
end
$$;

-- Archive and scrub, exactly as undoing an import does: a sole trader's details are personal data.
-- Also drops the old details an import kept for its undo. Like anonymise_customer it is not refused
-- while the business is paused (erasure must always be possible). A second call changes nothing.
create function public.remove_supplier(p_org uuid, p_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if p_org is null or p_org not in (select app.manager_org_ids()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- Wait for a running import's current batch (it locks the job first too), so it cannot write the
  -- details back after this.
  perform 1 from public.import_jobs
   where org_id = p_org and type = 'suppliers' and status in ('queued', 'running') for update;
  update public.suppliers
     set archived_at = now(), name = 'Deleted supplier', email = null, phone = null,
         vat_number = null, address = null, notes = null
   where org_id = p_org and id = p_id and archived_at is null;
  if found then
    update public.import_changes set before = null
     where org_id = p_org and variant_id = p_id and before is not null;
    insert into public.audit_log (id, org_id, actor_user_id, action, entity, entity_id)
    values (gen_random_uuid(), p_org, (select app.current_user_id()), 'supplier.removed',
            'supplier', p_id);
  elsif not exists (select 1 from public.suppliers where org_id = p_org and id = p_id) then
    raise exception 'supplier not found' using errcode = '22023';
  end if;
end
$$;

revoke all on function public.save_supplier(uuid, uuid, jsonb) from public, anon;
revoke all on function public.remove_supplier(uuid, uuid) from public, anon;
grant execute on function public.save_supplier(uuid, uuid, jsonb) to authenticated;
grant execute on function public.remove_supplier(uuid, uuid) to authenticated;
