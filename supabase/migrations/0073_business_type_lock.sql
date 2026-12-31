-- Business type: one correction, before the first sale. Hand-written.
-- 1. set_business_type refuses (TF005) once the shop has a sale or has already changed its type.
-- 2. A change now also takes away the old type's starter categories that were never used, so an
--    electronics shop is not left with Starters, Mains and Tobacco.
-- 3. Shops that changed type before this get the same clean-up, once.

-- The starter categories of src/config/business-type-presets.ts (a unit test keeps the two equal).
-- Needed here to recognise a category nobody has touched since it was added for the owner.
create function app.starter_categories()
returns table (business_type public.business_type, name text, colour text)
language sql immutable set search_path = ''
as $$
  values
    ('general'::public.business_type, 'Grocery', '#4F7A3A'),
    ('general', 'Drinks', '#2F6690'),
    ('general', 'Household', '#7A5C3A'),
    ('general', 'Tobacco', '#6B6B6B'),
    ('electronics', 'Phones', '#2F6690'),
    ('electronics', 'Accessories', '#4F7A3A'),
    ('electronics', 'Repairs', '#B5541C'),
    ('clothing', 'Menswear', '#2F6690'),
    ('clothing', 'Womenswear', '#8E3B5B'),
    ('clothing', 'Kids', '#4F7A3A'),
    ('clothing', 'Shoes', '#7A5C3A'),
    ('cafe', 'Hot drinks', '#7A5C3A'),
    ('cafe', 'Cold drinks', '#2F6690'),
    ('cafe', 'Food', '#4F7A3A'),
    ('cafe', 'Bakery', '#B5541C'),
    ('restaurant', 'Starters', '#4F7A3A'),
    ('restaurant', 'Mains', '#B5541C'),
    ('restaurant', 'Desserts', '#8E3B5B'),
    ('restaurant', 'Bar', '#2F6690')
$$;
revoke all on function app.starter_categories() from public, anon, authenticated;

-- Deletes the org's starter categories that belong only to other types, and only if untouched: the
-- original name and colour, no product (archived ones count) and no sub-category. Returns the names.
create function app.remove_unused_starters(p_org_id uuid, p_type public.business_type)
returns text[]
language sql set search_path = ''
as $$
  with gone as (
    delete from public.categories c
    where c.org_id = p_org_id
      and c.parent_id is null
      and exists (select 1 from app.starter_categories() s
                  where s.business_type <> p_type and s.name = c.name and s.colour = c.colour)
      and not exists (select 1 from app.starter_categories() s
                      where s.business_type = p_type and s.name = c.name)
      and not exists (select 1 from public.products p
                      where p.org_id = c.org_id and p.category_id = c.id)
      and not exists (select 1 from public.categories k
                      where k.org_id = c.org_id and k.parent_id = c.id)
      -- An import that can still be undone may put a product back into it.
      and not exists (select 1 from public.import_changes i
                      join public.import_jobs j on j.id = i.import_id and j.org_id = i.org_id
                      where i.org_id = c.org_id and j.undone_at is null and j.undo_until > now()
                        and i.before -> 'product' ->> 'category_id' = c.id::text)
    returning c.name
  )
  select coalesce(array_agg(name order by name), '{}') from gone
$$;
revoke all on function app.remove_unused_starters(uuid, public.business_type) from public, anon, authenticated;

-- Why the type can no longer be changed: 'sales', 'changed', or null while it still can.
-- SECURITY INVOKER: the owner's settings page sees only its own shop through RLS.
create function public.business_type_lock(p_org_id uuid)
returns text
language sql stable set search_path = ''
as $$
  select case
    when exists (select 1 from public.sales where org_id = p_org_id) then 'sales'
    when exists (select 1 from public.audit_log
                 where org_id = p_org_id and action = 'organisation.business_type_changed'
                   -- Before 0073, saving the type a shop already had was logged too.
                   and before ->> 'business_type' is distinct from after ->> 'business_type') then 'changed'
  end
$$;
revoke all on function public.business_type_lock(uuid) from public, anon;
grant execute on function public.business_type_lock(uuid) to authenticated;

create or replace function public.set_business_type(
  p_org_id uuid,
  p_business_type public.business_type,
  p_categories jsonb,
  p_audit_id uuid
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select app.current_user_id());
  v_before public.business_type;
  v_removed text[];
begin
  if v_user is null or p_org_id is null or not exists (select 1 from app.owner_org_ids() o where o = p_org_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_business_type is null or p_audit_id is null then
    raise exception 'business type and audit id are required' using errcode = '22023';
  end if;

  if not app.org_writable(p_org_id) then
    perform app.refuse_paused(p_org_id);
  end if;

  -- The row lock also makes a second, simultaneous change wait and then find the first one.
  select business_type into v_before from public.organisations where id = p_org_id for update;
  -- Saving the type it already has is not a change and does not use up the one correction.
  if v_before = p_business_type then
    return;
  end if;
  if public.business_type_lock(p_org_id) is not null then
    raise exception 'the business type can no longer be changed' using errcode = 'TF005';
  end if;

  update public.organisations set business_type = p_business_type where id = p_org_id;
  v_removed := app.remove_unused_starters(p_org_id, p_business_type);
  perform app.add_starter_categories(p_org_id, p_categories);

  insert into public.audit_log (id, org_id, actor_user_id, action, entity, entity_id, before, after)
  values (p_audit_id, p_org_id, v_user, 'organisation.business_type_changed', 'organisation', p_org_id,
          jsonb_build_object('business_type', v_before),
          jsonb_build_object('business_type', p_business_type, 'removed_categories', to_jsonb(v_removed)));
end
$$;

-- Shops that switched type before this migration. Only they can have another type's starters. The
-- names go into the audit log, so an owner who asks can be told.
insert into public.audit_log (id, org_id, action, entity, entity_id, after)
select gen_random_uuid(), r.id, 'organisation.starter_categories_removed', 'organisation', r.id,
       jsonb_build_object('removed_categories', to_jsonb(r.removed))
from (
  select o.id, app.remove_unused_starters(o.id, o.business_type) as removed
  from public.organisations o
  where exists (select 1 from public.audit_log a
                where a.org_id = o.id and a.action = 'organisation.business_type_changed'
                  and a.before ->> 'business_type' is distinct from a.after ->> 'business_type')
  offset 0
) r
where cardinality(r.removed) > 0;
