-- payments_method stays NOT VALID (as in 0029): voucher payments recorded before vouchers were removed stay.
ALTER TABLE "payments" DROP CONSTRAINT "payments_method";--> statement-breakpoint
ALTER TABLE "refund_payments" DROP CONSTRAINT "refund_payments_method";--> statement-breakpoint
ALTER TABLE "tender_types" DROP CONSTRAINT "tender_types_method";--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_method" CHECK ("payments"."method" in ('cash', 'card', 'cheque', 'exchange')) NOT VALID;--> statement-breakpoint
ALTER TABLE "refund_payments" ADD CONSTRAINT "refund_payments_method" CHECK ("refund_payments"."method" in ('cash', 'card', 'cheque', 'exchange'));--> statement-breakpoint
ALTER TABLE "tender_types" ADD CONSTRAINT "tender_types_method" CHECK ("tender_types"."method" in ('cash', 'card', 'cheque') or ("tender_types"."method" = 'voucher' and "tender_types"."archived_at" is not null));