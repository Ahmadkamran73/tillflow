# Business details and VAT registration

Settings > Business details (owner only): business name, legal name, VAT status and number, address,
Eircode, receipt message. Saved by `public.set_business_details` (audited; field names, never values).

## VAT status

- `vat_status_changes` holds one row per day the status changed. No row means registered.
- `app.org_tax_rates(org)` cuts the Irish rates at those days; every rate is 0% while not registered.
  The till feed, sale sync, emailed receipts and the back office all price with these rates.
- A change starts today if the shop has no sales yet, otherwise on its next local day.
- The VAT number is kept when registration ends: receipts of registered days still print it.
- A receipt or refund slip leaves VAT out when the shop was not registered that day and no VAT was
  charged (`showsVat`). VAT invoices need a number and a sale made while registered.

## Limits

- A till offline since before the change day still uses the old status; the server stores the right
  VAT for the day and flags the sale `vat_differs`.
- No chosen effective date. The VAT report puts unregistered sales in the 0% row.
