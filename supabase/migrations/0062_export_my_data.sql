-- "Download my data": what Tillflow holds about the signed-in person themselves (docs/specs/legal-and-data-rights.md).
-- Their own login address, the businesses they belong to with role and display name, and the sensitive
-- actions they carried out (audit rows where they are the actor). Never the PIN hash, never anything
-- about other people. Open to any signed-in user; each call writes an audit row in every business they
-- belong to (ids only). Limited to 5 an hour per person.
create function public.export_my_data() returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := (select app.current_user_id());
  v_out jsonb;
  v_at timestamptz := clock_timestamp(); -- one value per call, shared by its audit rows
begin
  if v_user is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('my_data:' || v_user::text, 0)); -- parallel calls queue
  -- At most 5 downloads an hour per person, counted here so a caller who skips the route cannot
  -- flood the audit log. One download writes one row per business, all with the same time.
  if (select count(distinct l.created_at) from public.audit_log l
       where l.actor_user_id = v_user and l.action = 'account.my_data_downloaded'
         and l.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too many downloads' using errcode = '54000';
  end if;
  select jsonb_build_object(
    'exported_at', now(),
    'user_id', v_user,
    'email', (select u.email from auth.users u where u.id = v_user),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
               'business_id', m.org_id, 'business_name', o.name, 'role', m.role,
               'display_name', m.display_name, 'has_till_pin', m.pin_hash is not null,
               'joined_at', m.created_at) order by m.created_at)
        from public.memberships m join public.organisations o on o.id = m.org_id
       where m.user_id = v_user and m.org_id in (select app.current_org_ids())), '[]'::jsonb),
    'actions', coalesce((
      select jsonb_agg(jsonb_build_object(
               'business_id', a.org_id, 'action', a.action, 'entity', a.entity,
               'entity_id', a.entity_id, 'at', a.created_at) order by a.created_at desc)
        from (select * from public.audit_log l where l.actor_user_id = v_user
               order by l.created_at desc limit 1000) a), '[]'::jsonb)
  ) into v_out;

  insert into public.audit_log (id, org_id, actor_user_id, action, entity, entity_id, created_at)
  select gen_random_uuid(), m.org_id, v_user, 'account.my_data_downloaded', 'user', v_user, v_at
    from public.memberships m
   where m.user_id = v_user and m.org_id in (select app.current_org_ids());
  return v_out;
end
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;
