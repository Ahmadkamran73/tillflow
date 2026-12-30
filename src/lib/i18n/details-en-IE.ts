/** Settings > Business details. */
export const detailsEnIE = {
  "details.title": "Business details",
  "details.body":
    "These are printed on your receipts and VAT invoices. Tills update within a minute.",
  "details.name": "Business name",
  "details.legalName": "Legal name (optional)",
  "details.legalNameHint":
    "The registered company name, for example Example Trading Ltd. If filled in, it is printed instead of the business name.",
  "details.vat": "VAT",
  "details.vatYes": "Registered for VAT",
  "details.vatYesHint": "VAT is worked out on every sale and shown on receipts.",
  "details.vatNo": "Not registered for VAT",
  "details.vatNoHint": "No VAT is charged, and receipts do not mention VAT.",
  "details.vatNote":
    "If you have already made sales, a change starts tomorrow, so today's receipts stay right. Change it only when Revenue has confirmed your registration or cancellation.",
  "details.vatFromTomorrow": "Starting tomorrow, your business will be registered for VAT.",
  "details.vatOffTomorrow": "Starting tomorrow, your business will not be registered for VAT.",
  "details.vatNumber": "VAT number (optional)",
  "details.vatNumberHint":
    "For example IE1234567T. It is printed on receipts, and you need it to give VAT invoices.",
  "details.address": "Address (optional)",
  "details.eircode": "Eircode (optional)",
  "details.eircodeHint": "For example D02 X285.",
  "details.footer": "Message at the bottom of receipts (optional)",
  "details.footerHint": "For example your returns policy or a thank-you.",
  "details.save": "Save details",
  "details.saving": "Saving…",
  "details.saved": "Business details saved.",
  "details.err.name": "Enter your business name, at most 120 characters.",
  "details.err.vat": "Enter a valid Irish VAT number, for example IE1234567T.",
  "details.err.eircode": "Enter a valid Eircode, for example D02 X285.",
  "details.err.long": "This is too long.",
  "details.err.paused": "Your account is paused, so details cannot be changed.",
  "details.err.generic": "We could not save the details. Please try again.",
} as const;
