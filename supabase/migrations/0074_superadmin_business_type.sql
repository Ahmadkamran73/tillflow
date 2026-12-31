-- Lets the platform admin correct a business's type after 0073 has locked it for the owner.
--
-- public.admin_set_business_type(org, type, categories, note): platform admin on aal2 only, a 5 to
-- 300 character note, an audit row hidden from the business (superadmin.*). It ignores
-- public.business_type_lock on purpose, and does the same work as public.set_business_type: the old
-- type's untouched starter categories go, the new type's missing ones are added. No product, sale or
-- setting changes. It works on a paused business too (a support correction), not on a closed one or
-- one that has not finished setting up (the owner still chooses there). The owner's own single
-- correction is neither used up nor given back.
create function public.admin_set_business_type(
  p_org uuid,
  p_business_type public.business_type,
  p_categories jsonb,
  p_note text
)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
  v_before public.business_type;
  v_removed text[];
begin
  if not (select app.is_platform_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_business_type is null then
    raise exception 'a business type is required' using errcode = '22023';
  end if;
  if char_length(v_note) < 5 or char_length(v_note) > 300 then
    raise exception 'a note of 5 to 300 characters is required' using errcode = '22023';
  end if;

  select o.business_type into v_before from public.organisations o
   where o.id = p_org and o.status <> 'closed' and o.onboarded_at is not null
     for update;
  if not found then
    raise exception 'no such open business' using errcode = '22023';
  end if;
  if v_before = p_business_type then
    raise exception 'the business already has this type' using errcode = '22023';
  end if;

  update public.organisations set business_type = p_business_type, updated_at = now() where id = p_org;
  v_removed := app.remove_unused_starters(p_org, p_business_type);
  perform app.add_starter_categories(p_org, p_categories);

  perform app.superadmin_audit(p_org, 'superadmin.business_type_changed', 'organisation', p_org,
    jsonb_build_object('business_type', v_before),
    jsonb_build_object('business_type', p_business_type, 'removed_categories', to_jsonb(v_removed),
                       'note', v_note));
end
$$;
revoke all on function public.admin_set_business_type(uuid, public.business_type, jsonb, text) from public, anon;
grant execute on function public.admin_set_business_type(uuid, public.business_type, jsonb, text) to authenticated;
