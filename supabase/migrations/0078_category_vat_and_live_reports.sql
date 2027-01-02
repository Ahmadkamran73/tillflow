-- Hand-written: VAT by category, and reports that are up to date when they are opened.
--
-- products.tax_category and takeaway_tax_category stay what the till, the sync and every report
-- read, so nothing that prices a sale changes. vat_from_category says where they come from: true
-- means "the category's", kept so by the trigger below (a product is saved or moved) and by
-- save_category (the category's rate changes). Existing categories have no rate and existing
-- products keep their own, so applying this changes nobody's VAT.

-- ---------------------------------------------------------------- products follow their category
grant insert (vat_from_category) on public.products to authenticated;
grant update (vat_from_category) on public.products to authenticated;

-- SECURITY DEFINER only to lock the category row: a rate change running at the same moment makes
-- this wait, or waits for this. It reads the product's own org, which RLS has to accept.
create function app.follow_category_vat() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_tax text;
  v_take text;
begin
  if not new.vat_from_category then
    return new;
  end if;
  -- Nothing about its VAT changes (archived, renamed, stock): no lock on the category, so this can
  -- never wait for a rate change that is itself waiting for this product.
  if tg_op = 'UPDATE' and old.vat_from_category
     and new.category_id is not distinct from old.category_id
     and new.tax_category = old.tax_category
     and new.takeaway_tax_category is not distinct from old.takeaway_tax_category then
    return new;
  end if;
  select c.tax_category, c.takeaway_tax_category into v_tax, v_take
    from public.categories c where c.org_id = new.org_id and c.id = new.category_id for share;
  if v_tax is null then
    new.vat_from_category := false; -- no category, or one without a rate: the product keeps its own
  else
    new.tax_category := v_tax;
    new.takeaway_tax_category := v_take;
  end if;
  return new;
end
$$;
revoke all on function app.follow_category_vat() from public, anon, authenticated;
create trigger products_follow_category before insert or update on public.products
  for each row execute function app.follow_category_vat();

-- "update of tax_category" (0019) fires only when the statement names the column, not when a
-- trigger changes it. The function itself already ignores an update that changes neither code.
drop trigger products_tax_history on public.products;
create trigger products_tax_history after update on public.products
  for each row execute function app.record_product_tax();

-- ---------------------------------------------------------------- public.save_product
-- 0017's, plus vat_from_category. A caller that does not send it (a page opened before this) means
-- the rate it did send.
create or replace function public.save_product(p jsonb)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  v_org uuid := (p ->> 'org_id')::uuid;
  v_loc uuid := (p ->> 'location_id')::uuid;
  v_pid uuid := (p -> 'product' ->> 'id')::uuid;
  v_user uuid := (select app.current_user_id());
  v_track boolean := coalesce((p -> 'product' ->> 'track_stock')::boolean, true);
  v jsonb;
  v_inserted boolean;
  v_qty int;
begin
  if jsonb_typeof(p -> 'variants') is distinct from 'array' or jsonb_array_length(p -> 'variants') not between 1 and 200 then
    raise exception 'a product needs between 1 and 200 variants' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p -> 'modifier_group_ids', '[]'::jsonb)) > 20 then
    raise exception 'too many modifier groups' using errcode = '22023';
  end if;

  insert into public.products (id, org_id, name, category_id, tax_category, takeaway_tax_category, vat_from_category, track_stock)
  values (v_pid, v_org, p -> 'product' ->> 'name', (p -> 'product' ->> 'category_id')::uuid,
          p -> 'product' ->> 'tax_category', p -> 'product' ->> 'takeaway_tax_category',
          coalesce((p -> 'product' ->> 'vat_from_category')::boolean, false), v_track)
  on conflict (id) do update
    set name = excluded.name, category_id = excluded.category_id, tax_category = excluded.tax_category,
        takeaway_tax_category = excluded.takeaway_tax_category,
        vat_from_category = excluded.vat_from_category, track_stock = excluded.track_stock,
        archived_at = null;

  for v in select value from jsonb_array_elements(p -> 'variants') loop
    insert into public.variants (id, org_id, product_id, name, sku, barcode, price_incl_vat_cents,
                                 attributes, sort)
    values ((v ->> 'id')::uuid, v_org, v_pid, coalesce(v ->> 'name', ''), nullif(v ->> 'sku', ''),
            nullif(v ->> 'barcode', ''), (v ->> 'price_incl_vat_cents')::int,
            coalesce(v -> 'attributes', '{}'::jsonb),
            coalesce((v ->> 'sort')::int, 0))
    on conflict (id) do update
      set name = excluded.name, sku = excluded.sku, barcode = excluded.barcode,
          price_incl_vat_cents = excluded.price_incl_vat_cents,
          attributes = excluded.attributes, sort = excluded.sort, archived_at = null
      where public.variants.product_id = excluded.product_id
    returning (xmax = 0) into v_inserted;
    if not found then
      raise exception 'variant belongs to another product' using errcode = '42501';
    end if;

    -- Cost lives in variant_costs (managers and owners only); no cost means no row.
    if nullif(v ->> 'cost_cents', '') is null then
      delete from public.variant_costs where org_id = v_org and variant_id = (v ->> 'id')::uuid;
    else
      insert into public.variant_costs (variant_id, org_id, cost_cents)
      values ((v ->> 'id')::uuid, v_org, (v ->> 'cost_cents')::int)
      on conflict (variant_id) do update set cost_cents = excluded.cost_cents
        where public.variant_costs.org_id = excluded.org_id;
    end if;

    v_qty := coalesce((v ->> 'opening_stock')::int, 0);
    if v_inserted and v_track and v_qty <> 0 then
      insert into public.stock_movements (id, org_id, variant_id, location_id, qty_delta, reason, actor_user_id)
      values (gen_random_uuid(), v_org, (v ->> 'id')::uuid, v_loc, v_qty, 'opening', v_user);
    end if;
  end loop;

  update public.variants
     set archived_at = now(), sku = null, barcode = null
   where org_id = v_org and product_id = v_pid and archived_at is null
     and id <> all (select (x ->> 'id')::uuid from jsonb_array_elements(p -> 'variants') x);

  -- An archived variant no longer carries a cost.
  delete from public.variant_costs
   where org_id = v_org
     and variant_id in (select id from public.variants where org_id = v_org and product_id = v_pid and archived_at is not null);

  delete from public.product_modifier_groups
   where org_id = v_org and product_id = v_pid
     and group_id <> all (select g::uuid from jsonb_array_elements_text(coalesce(p -> 'modifier_group_ids', '[]'::jsonb)) g);
  insert into public.product_modifier_groups (id, org_id, product_id, group_id, sort)
  select gen_random_uuid(), v_org, v_pid, g.id::uuid, g.ord::int
  from jsonb_array_elements_text(coalesce(p -> 'modifier_group_ids', '[]'::jsonb)) with ordinality as g(id, ord)
  on conflict (org_id, product_id, group_id) do nothing;
end
$$;

-- ---------------------------------------------------------------- public.save_category
-- Create (unknown id) or edit: {name, colour, tax_category, takeaway_tax_category}. Managers and
-- owners. The category's new rate goes to the products that follow it and, with p_all_products, to
-- those that have their own too. Without a rate the products keep what they have. Only later sales
-- are affected: a sale stores its own rate, and the price history keeps the old one for sales
-- still on an offline till. Answers how many products changed rate.
create function public.save_category(p_org uuid, p_id uuid, p jsonb, p_all_products boolean default false)
returns integer
language plpgsql volatile security definer set search_path = ''
as $$
declare
  c public.categories%rowtype;
  v_exists boolean;
  v_name text := btrim(coalesce(p ->> 'name', ''));
  v_colour text := nullif(p ->> 'colour', '');
  v_tax text := nullif(p ->> 'tax_category', '');
  v_take text := nullif(p ->> 'takeaway_tax_category', '');
  v_n integer := 0;
begin
  if p_org is null or p_id is null or p_org not in (select app.manager_org_ids()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not app.org_writable(p_org) then
    perform app.refuse_paused(p_org);
  end if;
  if char_length(v_name) not between 1 and 60 or v_name ~ '[[:cntrl:]]' then
    raise exception 'invalid name' using errcode = '22023';
  end if;
  if v_tax is null then
    v_take := null;
  elsif v_tax = 'CATERING' and v_take is null then
    v_take := 'CATERING'; -- as the product form: hot take-away food is catering too
  end if;

  select * into c from public.categories where org_id = p_org and id = p_id for update;
  v_exists := found;
  if v_exists then
    update public.categories
       set name = v_name, colour = v_colour, tax_category = v_tax, takeaway_tax_category = v_take
     where org_id = p_org and id = p_id;
  else
    insert into public.categories (id, org_id, name, colour, tax_category, takeaway_tax_category, sort)
    values (p_id, p_org, v_name, v_colour, v_tax, v_take,
            least(coalesce((select max(sort) from public.categories where org_id = p_org), 0) + 10, 10000));
  end if;

  if v_exists and v_tax is null then
    update public.products set vat_from_category = false
     where org_id = p_org and category_id = p_id and vat_from_category;
  elsif v_exists then
    with was as (
      select id, tax_category, takeaway_tax_category from public.products
       where org_id = p_org and category_id = p_id
         and (vat_from_category or (coalesce(p_all_products, false) and archived_at is null))
         and (not vat_from_category or tax_category <> v_tax
              or takeaway_tax_category is distinct from v_take)
    ), done as (
      update public.products x
         set vat_from_category = true, tax_category = v_tax, takeaway_tax_category = v_take
        from was where x.org_id = p_org and x.id = was.id
         -- again on the row itself: somebody may have moved it or given it its own rate meanwhile
         and x.category_id = p_id
         and (x.vat_from_category or (coalesce(p_all_products, false) and x.archived_at is null))
      returning was.tax_category <> v_tax or was.takeaway_tax_category is distinct from v_take as moved
    )
    select count(*) filter (where moved) into v_n from done;
  end if;

  insert into public.audit_log (id, org_id, actor_user_id, action, entity, entity_id, before, after)
  values (gen_random_uuid(), p_org, (select app.current_user_id()),
          case when v_exists then 'category.updated' else 'category.created' end, 'category', p_id,
          case when v_exists then jsonb_build_object('name', c.name, 'tax_category', c.tax_category,
                                     'takeaway_tax_category', c.takeaway_tax_category) end,
          jsonb_build_object('name', v_name, 'tax_category', v_tax, 'takeaway_tax_category', v_take,
                             'products_changed', v_n));
  return v_n;
end
$$;
revoke all on function public.save_category(uuid, uuid, jsonb, boolean) from public, anon;
grant execute on function public.save_category(uuid, uuid, jsonb, boolean) to authenticated;

-- ---------------------------------------------------------------- public.remove_category
-- Only an unused one: no product on sale, no sub-category, and no import that could still be undone
-- into it (as in 0073). Archived products lose the link; past sales are not touched.
create function public.remove_category(p_org uuid, p_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  c public.categories%rowtype;
begin
  if p_org is null or p_org not in (select app.manager_org_ids()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not app.org_writable(p_org) then
    perform app.refuse_paused(p_org);
  end if;
  select * into c from public.categories where org_id = p_org and id = p_id for update;
  if not found then
    raise exception 'category not found' using errcode = '22023';
  end if;
  if exists (select 1 from public.products
              where org_id = p_org and category_id = p_id and archived_at is null)
     or exists (select 1 from public.categories where org_id = p_org and parent_id = p_id)
     or exists (select 1 from public.import_changes i
                  join public.import_jobs j on j.id = i.import_id and j.org_id = i.org_id
                 where i.org_id = p_org and j.undone_at is null
                   and (j.undo_until > now() or j.status = 'running')
                   and i.before -> 'product' ->> 'category_id' = p_id::text) then
    raise exception 'category in use' using errcode = '23503';
  end if;
  update public.products set category_id = null, vat_from_category = false
   where org_id = p_org and category_id = p_id and archived_at is not null;
  delete from public.categories where org_id = p_org and id = p_id;
  insert into public.audit_log (id, org_id, actor_user_id, action, entity, entity_id, before)
  values (gen_random_uuid(), p_org, (select app.current_user_id()), 'category.removed', 'category', p_id,
          jsonb_build_object('name', c.name, 'tax_category', c.tax_category));
end
$$;
revoke all on function public.remove_category(uuid, uuid) from public, anon;
grant execute on function public.remove_category(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- public.category_overview
-- The Categories page: each category with how many products it has and how many have their own rate.
-- SECURITY INVOKER: RLS applies; a caller who is not a manager of the shop gets no rows.
create function public.category_overview(p_org uuid)
returns table (id uuid, name text, colour text, tax_category text, takeaway_tax_category text,
               products bigint, own_rate bigint)
language sql stable security invoker set search_path = ''
as $$
  select c.id, c.name, c.colour, c.tax_category, c.takeaway_tax_category,
         count(p.id), count(p.id) filter (where not p.vat_from_category)
    from public.categories c
    left join public.products p on p.org_id = c.org_id and p.category_id = c.id and p.archived_at is null
   where c.org_id = p_org and p_org in (select app.manager_org_ids())
   group by c.id
   order by c.sort, c.name
$$;
revoke all on function public.category_overview(uuid) from public, anon;
grant execute on function public.category_overview(uuid) to authenticated;

-- ---------------------------------------------------------------- starter categories
-- 0010's, plus the recommended VAT of a new shop's categories. Names already there are left alone.
create or replace function app.add_starter_categories(p_org_id uuid, p_categories jsonb)
returns void
language plpgsql set search_path = ''
as $$
begin
  if jsonb_typeof(p_categories) <> 'array' or jsonb_array_length(p_categories) > 40 then
    raise exception 'categories must be an array of at most 40 items' using errcode = '22023';
  end if;
  insert into public.categories (id, org_id, name, colour, tax_category, takeaway_tax_category, sort)
  select (c.value ->> 'id')::uuid, p_org_id, btrim(c.value ->> 'name'), c.value ->> 'colour',
         c.value ->> 'tax_category', c.value ->> 'takeaway_tax_category',
         coalesce((select max(sort) from public.categories where org_id = p_org_id), 0) + c.ord::int * 10
  from jsonb_array_elements(p_categories) with ordinality as c(value, ord)
  where char_length(btrim(c.value ->> 'name')) between 1 and 60
  on conflict (org_id, name) do nothing;
end
$$;

-- ---------------------------------------------------------------- imports
-- 0041's (renamed in 0043), plus: a new product whose file gave no VAT follows its category; a file
-- that gives a VAT rate (own_vat: also only the take-away one) always wins; the undo ledger
-- remembers whether the product followed, and keeps one product's copy the same for every variant.
create or replace function ops.import_apply_batch_core(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  j public.import_jobs%rowtype;
  v_loc uuid;
  v_out jsonb := '[]'::jsonb;
  item jsonb;
  v jsonb;
  v_cat uuid;
  v_prior text;
  v_ex_id uuid;
  v_ex_product uuid;
  v_key text;
  v_made_product boolean;
  v_pid uuid;
  v_track boolean;
  v_ns int := 0;
  v_rows int := 0;
  v_qty int;
  v_ns0 int;
  v_rows0 int;
begin
  select * into j from public.import_jobs where id = (p ->> 'import_id')::uuid for update;
  if not found or j.status <> 'running' then
    raise exception 'import not running' using errcode = '55000';
  end if;
  if j.created_by <> (p ->> 'user_id')::uuid or not app.is_manager(j.created_by, j.org_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') > 500 then
    raise exception 'bad batch' using errcode = '22023';
  end if;
  select id into v_loc from public.locations where org_id = j.org_id order by created_at, id limit 1;
  -- Before any product, in the order save_category locks: a rate change waits for the batch.
  perform 1 from public.categories where org_id = j.org_id order by id for share;

  for item in select value from jsonb_array_elements(p -> 'items') loop
    v_made_product := false;
    v_ns0 := v_ns;
    v_rows0 := v_rows;
    v_pid := (item -> 'product' ->> 'id')::uuid;
    v_track := coalesce((item -> 'product' ->> 'track_stock')::boolean, true);
    begin
      v_cat := null;
      if nullif(btrim(item ->> 'category'), '') is not null then
        insert into public.categories (id, org_id, name)
        values (gen_random_uuid(), j.org_id, left(btrim(item ->> 'category'), 60))
        on conflict (org_id, name) do nothing;
        select id into v_cat from public.categories
         where org_id = j.org_id and name = left(btrim(item ->> 'category'), 60);
      end if;

      for v in select value from jsonb_array_elements(item -> 'variants') loop
        v_rows := v_rows + 1;
        -- Already done by an earlier attempt of this same import?
        select action into v_prior from public.import_changes
         where import_id = j.id and variant_id = (v ->> 'id')::uuid;
        if found then
          continue;
        end if;

        v_ex_id := null;
        v_key := nullif(case j.match_key when 'barcode' then v ->> 'barcode' else v ->> 'sku' end, '');
        if v_key is not null then
          select x.id, x.product_id into v_ex_id, v_ex_product from public.variants x
           where x.org_id = j.org_id and x.archived_at is null
             and case j.match_key when 'barcode' then x.barcode else x.sku end = v_key
           limit 1;
        end if;

        if v_ex_id is not null and j.mode = 'create' then
          v_ns := v_ns + 1;
        elsif v_ex_id is not null then
          insert into public.import_changes (id, org_id, import_id, variant_id, action, before)
          select gen_random_uuid(), j.org_id, j.id, x.id, 'updated',
                 jsonb_build_object(
                   'variant', jsonb_build_object('name', x.name, 'sku', x.sku, 'barcode', x.barcode,
                     'price', x.price_incl_vat_cents, 'attributes', x.attributes),
                   'cost', (select c.cost_cents from public.variant_costs c where c.variant_id = x.id),
                   -- A product with more variants: the first copy, taken before this import changed it.
                   'product', coalesce((select i.before -> 'product' from public.import_changes i
                     where i.import_id = j.id and i.org_id = j.org_id and i.action = 'updated'
                       and i.variant_id in (select y.id from public.variants y
                                             where y.org_id = j.org_id and y.product_id = pr.id)
                     limit 1), jsonb_build_object('id', pr.id, 'name', pr.name, 'category_id', pr.category_id,
                     'tax_category', pr.tax_category, 'takeaway_tax_category', pr.takeaway_tax_category,
                     'vat_from_category', pr.vat_from_category,
                     'track_stock', pr.track_stock)))
            from public.variants x join public.products pr on pr.org_id = x.org_id and pr.id = x.product_id
           where x.org_id = j.org_id and x.id = v_ex_id;
          update public.variants
             set name = coalesce(v ->> 'name', ''), sku = coalesce(nullif(v ->> 'sku', ''), sku),
                 barcode = coalesce(nullif(v ->> 'barcode', ''), barcode),
                 price_incl_vat_cents = (v ->> 'price_incl_vat_cents')::int,
                 attributes = attributes || coalesce(
                   (select jsonb_object_agg(k, v -> 'attributes' -> k)
                      from jsonb_array_elements_text(coalesce(v -> 'attr_set', '[]'::jsonb)) k
                     where v -> 'attributes' ? k), '{}'::jsonb)
           where org_id = j.org_id and id = v_ex_id;
          if nullif(v ->> 'cost_cents', '') is not null then
            insert into public.variant_costs (variant_id, org_id, cost_cents)
            values (v_ex_id, j.org_id, (v ->> 'cost_cents')::int)
            on conflict (variant_id) do update set cost_cents = excluded.cost_cents
              where public.variant_costs.org_id = excluded.org_id;
          end if; -- a blank cost column leaves the existing cost alone
          update public.products
             set name = item -> 'product' ->> 'name', category_id = coalesce(v_cat, category_id),
                 tax_category = case when coalesce((item -> 'product' ->> 'tax_set')::boolean, false)
                                then item -> 'product' ->> 'tax_category' else tax_category end,
                 takeaway_tax_category = case when coalesce((item -> 'product' ->> 'tax_set')::boolean, false)
                                then item -> 'product' ->> 'takeaway_tax_category' else takeaway_tax_category end,
                 vat_from_category = vat_from_category
                                and not coalesce((item -> 'product' ->> 'tax_set')::boolean, false),
                 track_stock = case when coalesce((item -> 'product' ->> 'track_set')::boolean, false)
                                then v_track else track_stock end
           where org_id = j.org_id and id = v_ex_product;
        else
          if not v_made_product then
            insert into public.products (id, org_id, name, category_id, tax_category, takeaway_tax_category, vat_from_category, track_stock)
            values (v_pid, j.org_id, item -> 'product' ->> 'name', v_cat,
                    item -> 'product' ->> 'tax_category', item -> 'product' ->> 'takeaway_tax_category',
                    not coalesce((item -> 'product' ->> 'own_vat')::boolean,
                                 (item -> 'product' ->> 'tax_set')::boolean, false), v_track)
            on conflict (id) do nothing;
            v_made_product := true;
          end if;
          insert into public.variants (id, org_id, product_id, name, sku, barcode, price_incl_vat_cents, attributes, sort)
          values ((v ->> 'id')::uuid, j.org_id, v_pid, coalesce(v ->> 'name', ''), nullif(v ->> 'sku', ''),
                  nullif(v ->> 'barcode', ''), (v ->> 'price_incl_vat_cents')::int,
                  coalesce(v -> 'attributes', '{}'::jsonb), coalesce((v ->> 'sort')::int, 0));
          if nullif(v ->> 'cost_cents', '') is not null then
            insert into public.variant_costs (variant_id, org_id, cost_cents)
            values ((v ->> 'id')::uuid, j.org_id, (v ->> 'cost_cents')::int);
          end if;
          v_qty := case when v_track then coalesce((v ->> 'opening_stock')::int, 0) else 0 end;
          if v_qty <> 0 then
            insert into public.stock_movements (id, org_id, variant_id, location_id, qty_delta, reason, actor_user_id, note)
            values (gen_random_uuid(), j.org_id, (v ->> 'id')::uuid, v_loc, v_qty, 'opening', j.created_by, 'Import');
          end if;
          insert into public.import_changes (id, org_id, import_id, variant_id, action, opening_stock)
          values (gen_random_uuid(), j.org_id, j.id, (v ->> 'id')::uuid, 'created', v_qty);
        end if;
      end loop;
      v_out := v_out || jsonb_build_object('ref', item ->> 'ref', 'status', 'ok');
    exception when others then
      -- The sub-transaction undid this item's writes (plpgsql variables are not rolled back).
      v_ns := v_ns0;
      v_rows := v_rows0;
      v_out := v_out || jsonb_build_object('ref', item ->> 'ref', 'status', 'error', 'code', sqlstate);
    end;
  end loop;

  -- Created / updated come from the ledger, which the sub-transactions keep exact.
  update public.import_jobs set
    processed_rows = processed_rows + v_rows,
    created_count = (select count(*) from public.import_changes where import_id = j.id and action = 'created'),
    updated_count = (select count(*) from public.import_changes where import_id = j.id and action = 'updated'),
    skipped_count = skipped_count + v_ns
  where id = j.id;
  return v_out;
end
$$;

-- 0047's (renamed in 0056), plus vat_from_category.
create or replace function public.undo_import_billing(p_org uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select app.current_user_id());
  j public.import_jobs%rowtype;
  c public.import_changes%rowtype;
  v_loc uuid;
  v_reverted int := 0;
  v_n int;
  v_kept int := 0;
  b jsonb;
begin
  if p_org not in (select app.manager_org_ids()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into j from public.import_jobs where org_id = p_org and id = p_id for update;
  if not found or j.status not in ('done', 'failed') then
    raise exception 'import not found' using errcode = '22023';
  end if;
  if j.undo_until is null or j.undo_until < now() then
    raise exception 'import_undo_expired' using errcode = '22023';
  end if;
  select id into v_loc from public.locations where org_id = p_org order by created_at, id limit 1;
  if j.type = 'products' then
    -- Before any product, in the order save_category locks.
    perform 1 from public.categories where org_id = p_org order by id for share;
  end if;

  for c in select * from public.import_changes where import_id = p_id loop
    begin
      if j.type = 'stock' then
        insert into public.stock_movements (id, org_id, variant_id, location_id, qty_delta, reason, ref_id, actor_user_id, note)
        values (gen_random_uuid(), p_org, c.variant_id, v_loc, -c.qty_delta, 'adjustment', p_id, v_user, 'Import undone');

      elsif j.type = 'customers' then
        if c.action = 'created' then
          update public.customers
             set name = 'Deleted customer', email = null, phone = null, vat_number = null, address = null,
                 notes = null, marketing_consent_at = null, anonymised_at = now()
           where org_id = p_org and id = c.variant_id and anonymised_at is null;
        get diagnostics v_n = row_count;
        if v_n = 0 then raise exception 'already erased' using errcode = 'P0002'; end if;
        else
          b := c.before;
          update public.customers
             set name = b ->> 'name', email = b ->> 'email', phone = b ->> 'phone',
                 vat_number = b ->> 'vat_number', address = b ->> 'address', notes = b ->> 'notes'
           where org_id = p_org and id = c.variant_id and anonymised_at is null;
          get diagnostics v_n = row_count;
          if v_n = 0 then raise exception 'already erased' using errcode = 'P0002'; end if;
          update public.import_changes set before = null where id = c.id; -- personal data not kept after use
        end if;

      elsif j.type = 'suppliers' then
        if c.action = 'created' then
          -- archived AND scrubbed: a created supplier may be a sole trader's personal data
          update public.suppliers
             set archived_at = now(), name = 'Deleted supplier', email = null, phone = null,
                 vat_number = null, address = null, notes = null
           where org_id = p_org and id = c.variant_id and archived_at is null;
          get diagnostics v_n = row_count;
        else
          b := c.before;
          update public.suppliers
             set name = b ->> 'name', email = b ->> 'email', phone = b ->> 'phone',
                 vat_number = b ->> 'vat_number', address = b ->> 'address', notes = b ->> 'notes'
           where org_id = p_org and id = c.variant_id and archived_at is null;
          get diagnostics v_n = row_count;
          update public.import_changes set before = null where id = c.id;
        end if;
        if v_n = 0 then raise exception 'already archived' using errcode = 'P0002'; end if;

      elsif c.action = 'created' then
        update public.variants set archived_at = now(), sku = null, barcode = null
         where org_id = p_org and id = c.variant_id and archived_at is null;
        delete from public.variant_costs where org_id = p_org and variant_id = c.variant_id;
        if c.opening_stock <> 0 then
          insert into public.stock_movements (id, org_id, variant_id, location_id, qty_delta, reason, actor_user_id, note)
          values (gen_random_uuid(), p_org, c.variant_id, v_loc, -c.opening_stock, 'adjustment', v_user, 'Import undone');
        end if;
        update public.products pr set archived_at = now()
         where pr.org_id = p_org and pr.archived_at is null
           and pr.id = (select x.product_id from public.variants x where x.org_id = p_org and x.id = c.variant_id)
           and not exists (select 1 from public.variants y
                            where y.org_id = p_org and y.product_id = pr.id and y.archived_at is null);
      else
        b := c.before;
        update public.variants
           set name = b -> 'variant' ->> 'name', sku = b -> 'variant' ->> 'sku',
               barcode = b -> 'variant' ->> 'barcode',
               price_incl_vat_cents = (b -> 'variant' ->> 'price')::int,
               attributes = b -> 'variant' -> 'attributes'
         where org_id = p_org and id = c.variant_id;
        if jsonb_typeof(b -> 'cost') = 'number' then
          insert into public.variant_costs (variant_id, org_id, cost_cents)
          values (c.variant_id, p_org, (b ->> 'cost')::int)
          on conflict (variant_id) do update set cost_cents = excluded.cost_cents
            where public.variant_costs.org_id = excluded.org_id;
        else
          delete from public.variant_costs where org_id = p_org and variant_id = c.variant_id;
        end if;
        update public.products
           set name = b -> 'product' ->> 'name', category_id = (b -> 'product' ->> 'category_id')::uuid,
               tax_category = b -> 'product' ->> 'tax_category',
               takeaway_tax_category = b -> 'product' ->> 'takeaway_tax_category',
               vat_from_category = coalesce((b -> 'product' ->> 'vat_from_category')::boolean, false),
               track_stock = (b -> 'product' ->> 'track_stock')::boolean
         where org_id = p_org and id = (b -> 'product' ->> 'id')::uuid;
      end if;
      v_reverted := v_reverted + 1;
    exception when others then
      v_kept := v_kept + 1;
    end;
  end loop;

  update public.import_jobs set status = 'undone', undone_at = now() where id = p_id;
  insert into public.audit_log (id, org_id, actor_user_id, action, entity, entity_id, after)
  values (gen_random_uuid(), p_org, v_user, 'import.undone', 'import', p_id,
          jsonb_build_object('reverted', v_reverted, 'kept', v_kept));
  return jsonb_build_object('reverted', v_reverted, 'kept', v_kept);
end
$$;

-- ---------------------------------------------------------------- public.refresh_reports
-- The background job rebuilds a day within 5 minutes of a sale, but not while the host has put the
-- app to sleep. Opening the dashboard or a report calls this first, until it answers false: each
-- call rebuilds ONE of the shop's own waiting days in the range, newest first, exactly as the job
-- does. One day per transaction, so a sale arriving for another day never waits for it. Almost
-- always there is nothing to do. A day the job is rebuilding at this moment is skipped.
create function public.refresh_reports(p_org uuid, p_from date, p_to date) returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  d record;
begin
  if p_org is null or p_org not in (select app.manager_org_ids()) then
    raise exception 'managers only' using errcode = '42501';
  end if;
  select location_id, day into d from public.report_dirty_days
   where org_id = p_org and day between p_from and p_to
   order by day desc limit 1 for update skip locked;
  if not found then
    return false;
  end if;
  delete from public.report_dirty_days
   where org_id = p_org and location_id = d.location_id and day = d.day;
  perform ops.rebuild_summary_day(p_org, d.location_id, d.day);
  return true;
end
$$;
revoke all on function public.refresh_reports(uuid, date, date) from public, anon;
grant execute on function public.refresh_reports(uuid, date, date) to authenticated;
