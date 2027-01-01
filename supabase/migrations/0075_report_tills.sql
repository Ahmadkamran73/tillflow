-- Hand-written: sales by till. One row for each till that took or gave back money in a range of
-- shop-local days; the screen adds the rows up to "All tills".
--
-- Read straight from the stored sales, payments and refunds (like report_covers), so it needs no
-- rebuild of daily_sales_summary and is never a few minutes behind. The definitions are the
-- summary's: takings = amount due; a refund counts on the day, and at the till, it was given, as
-- money paid back plus exchange credit. cash + card + other = takings for every till, because a
-- sale's payments add up to its amount due (ops.record_sale refuses anything else).
--
-- SECURITY INVOKER: the caller's RLS applies, and the role is checked as well.
create function public.report_tills(p_org uuid, p_from date, p_to date)
returns table (
  register_id uuid, name text, sales_count bigint, gross_cents bigint, vat_cents bigint,
  cash_cents bigint, card_cents bigint, other_cents bigint, refund_count bigint,
  refund_gross_cents bigint
)
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if p_org not in (select app.manager_org_ids()) then
    raise exception 'managers only' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'date range out of bounds' using errcode = '22023';
  end if;
  return query
  with
  s as materialized (
    select x.id, x.register_id as rid, x.amount_due_cents, x.vat_cents as vat
      from public.sales x
      join public.locations l on l.org_id = x.org_id and l.id = x.location_id
     where x.org_id = p_org
       -- a day wider than asked on both sides, for the index; the next line is the exact cut
       and x.completed_at >= (p_from - 1)::timestamp at time zone 'UTC'
       and x.completed_at < (p_to + 2)::timestamp at time zone 'UTC'
       and (x.completed_at at time zone l.timezone)::date between p_from and p_to
  ),
  sold as (
    select s.rid, count(*) as n, sum(s.amount_due_cents) as gross, sum(s.vat) as vat from s group by s.rid
  ),
  paid as (
    select s.rid,
           coalesce(sum(p.amount_cents) filter (where p.method = 'cash'), 0) as cash,
           coalesce(sum(p.amount_cents) filter (where p.method = 'card'), 0) as card,
           coalesce(sum(p.amount_cents) filter (where p.method not in ('cash', 'card')), 0) as other
      from public.payments p
      join s on s.id = p.sale_id
     where p.org_id = p_org
     group by s.rid
  ),
  back as (
    select x.register_id as rid, count(*) as n, sum(x.amount_cents + x.credit_cents) as gross
      from public.refunds x
      join public.locations l on l.org_id = x.org_id and l.id = x.location_id
     where x.org_id = p_org
       and x.completed_at >= (p_from - 1)::timestamp at time zone 'UTC'
       and x.completed_at < (p_to + 2)::timestamp at time zone 'UTC'
       and (x.completed_at at time zone l.timezone)::date between p_from and p_to
     group by x.register_id
  )
  select r.id, r.name, coalesce(sold.n, 0)::bigint, coalesce(sold.gross, 0)::bigint,
         coalesce(sold.vat, 0)::bigint, coalesce(paid.cash, 0)::bigint, coalesce(paid.card, 0)::bigint,
         coalesce(paid.other, 0)::bigint, coalesce(back.n, 0)::bigint, coalesce(back.gross, 0)::bigint
    from public.registers r
    left join sold on sold.rid = r.id
    left join paid on paid.rid = r.id
    left join back on back.rid = r.id
   where r.org_id = p_org and (sold.rid is not null or back.rid is not null)
   order by r.name, r.id;
end
$$;
revoke all on function public.report_tills(uuid, date, date) from public, anon;
grant execute on function public.report_tills(uuid, date, date) to authenticated;
