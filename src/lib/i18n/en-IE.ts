import { catalogEnIE } from "./catalog-en-IE";
import { categoriesEnIE } from "./categories-en-IE";
import { customersEnIE } from "./customers-en-IE";
import { importEnIE } from "./import-en-IE";
import { reportsEnIE } from "./reports-en-IE";
import { privacyEnIE } from "./privacy-en-IE";
import { suppliersEnIE } from "./suppliers-en-IE";
import { deviceEnIE } from "./device-en-IE";
import { inventoryEnIE } from "./inventory-en-IE";
import { detailsEnIE } from "./details-en-IE";
import { logoEnIE } from "./logo-en-IE";
import { refundsEnIE } from "./refunds-en-IE";
import { registerEnIE } from "./register-en-IE";
import { restaurantEnIE } from "./restaurant-en-IE";
import { salesEnIE } from "./sales-en-IE";
import { billingEnIE } from "./billing-en-IE";
import { superadminEnIE } from "./superadmin-en-IE";
import { shiftsEnIE } from "./shifts-en-IE";
import { tendersEnIE } from "./tenders-en-IE";

/** Source language. Add a key here first; other locales may be partial and fall back to this. */
export const enIE = {
  "app.name": "Tillflow POS",
  "theme.label": "Theme",
  "theme.light": "Light",
  "theme.dark": "Dark",
  "theme.system": "Match device",

  "nav.label": "Back office",
  "page.loading": "Loading…",
  "nav.open": "Open menu",
  "nav.close": "Close menu",
  "nav.dashboard": "Dashboard",
  "nav.sales": "Sales",
  "nav.products": "Products",
  "nav.inventory": "Inventory",
  "nav.customers": "Customers",
  "nav.suppliers": "Suppliers",
  "nav.staff": "Staff",
  "nav.reports": "Reports",
  "nav.settings": "Settings",
  "nav.skip": "Skip to content",

  "user.menu": "Account menu",
  "user.signedInAs": "Signed in as {email}",
  "user.role": "Role: {role}",
  "user.signOut": "Sign out",
  "role.owner": "Owner",
  "role.manager": "Manager",
  "role.cashier": "Cashier",

  "dashboard.title": "Dashboard",
  "dashboard.emptyTitle": "No sales yet",
  "dashboard.emptyBody":
    "Today's sales, takings and VAT appear here as soon as a till sends its first sale.",

  "dashboard.sales": "Sales today",
  "dashboard.transactions": "Transactions",
  "dashboard.vat": "VAT collected",
  "dashboard.vsLast": "{change} on last {day}",
  "dashboard.hourly": "Takings by hour",
  "dashboard.hourlySummary": "Takings by hour. Busiest hour is {hour}, {amount}.",
  "dashboard.peak": "Busiest hour: {hour}, {amount} (orange bar)",
  "dashboard.recent": "Recent sales",
  "dashboard.receipt": "Receipt",
  "dashboard.time": "Time",
  "dashboard.tender": "Paid by",
  "tender.cash": "Cash",
  "tender.card": "Card",
  "register.title": "Register",
  "register.search": "Search or scan a barcode",
  "register.categories": "Categories",
  "register.products": "Products",
  "register.cart": "Current sale",
  "register.cartEmpty": "Nothing in this sale yet. Tap a product to add it.",
  "register.qty": "Quantity of {name}",
  "register.increase": "Add one {name}",
  "register.decrease": "Remove one {name}",
  "register.remove": "Remove {name}",
  "register.vatIncluded": "VAT included",
  "register.total": "Total",
  "register.pay": "Pay {amount}",
  "register.park": "Park sale",
  "register.discount": "Discount",
  "register.cashier": "Cashier: {name}",
  "register.till": "Till {number}",

  "sync.online": "Online",
  "sync.offline": "Offline ({count} waiting)",
  "sync.syncing": "Syncing",
  "sync.syncingCount": "Syncing ({count} waiting)",

  "design.title": "Design system",
  "design.intro":
    "Every token and component, in light and dark. Review here before building screens.",
  "design.colour": "Colour",
  "design.type": "Type scale",
  "design.spacing": "Spacing and radius",
  "design.surfaces": "Surfaces",
  "design.buttons": "Buttons",
  "design.forms": "Form fields",
  "design.feedback": "Badges and status",
  "design.data": "Cards and tables",
  "design.layouts": "Layouts",
  "design.glass": "Glass",
  "design.glassBody": "Translucent. Back office cards and marketing only.",
  "design.solid": "Solid",
  "design.solidBody": "Opaque with a firm border. Used on the register.",

  "common.close": "Close",
  "register.status": "{count} items, total {total}",
  "common.save": "Save changes",
  "common.cancel": "Cancel",
  "common.delete": "Delete product",
  "common.email": "Email",
  "common.emailHint": "We send receipts and reports here.",
  "common.emailError": "Enter an email address like name@shop.ie.",
  "common.status.paid": "Paid",
  "common.status.overdue": "Overdue",
  "common.status.trial": "Trial",
  "common.toast": "Product saved",
  "common.openDialog": "Open dialog",
  "common.dialogTitle": "Delete this product?",
  "common.dialogBody": "Past sales keep their lines. The product leaves the register.",

  "businessType.general": "General / convenience",
  "businessType.general.description": "Scan-first till, age checks, Re-turn deposits and bag levy.",
  "businessType.electronics": "Electronics & phones",
  "businessType.electronics.description":
    "Serial and IMEI on every sale, warranty dates on the receipt.",
  "businessType.clothing": "Clothing & footwear",
  "businessType.clothing.description": "Size and colour variants, exchanges and gift receipts.",
  "businessType.cafe": "Café (counter service)",
  "businessType.cafe.description":
    "Quick counter screen, modifiers, allergens, eat-in or take-away.",
  "businessType.restaurant": "Restaurant (table service)",
  "businessType.restaurant.description":
    "Table plan with open tabs, courses, split bills and service charge.",

  "onboarding.title": "Set up your business",
  "onboarding.step": "Step {n} of {total}",
  "onboarding.back": "Back",
  "onboarding.next": "Next",
  "onboarding.finish": "Finish setup",
  "onboarding.wait": "Please wait…",
  "onboarding.error": "We could not finish setting up. Please try again.",
  "onboarding.business": "Your business",
  "onboarding.name": "Business name",
  "onboarding.vat": "VAT number (optional)",
  "onboarding.vatHint":
    "For example IE1234567T. Not registered for VAT? Leave it blank, then turn VAT off in Settings > Business details.",
  "onboarding.type": "What kind of business is it?",
  "onboarding.typeHint":
    "This switches on the right product fields and till screens. Choose carefully: it can be corrected only once, before your first sale.",
  "onboarding.tills": "How many tills?",
  "onboarding.tillsLabel": "Number of tills",
  "onboarding.tillsHint": "Each till is a tablet or computer you pair later. From 1 to 20.",
  "onboarding.products": "Your products",
  "onboarding.import": "Import products now",
  "onboarding.importHint":
    "Bring a spreadsheet from your old till. Import is on its way; we will take you to your dashboard for now.",
  "onboarding.empty": "Start empty",
  "onboarding.emptyHint": "Add products one by one when you are ready.",

  "dashboard.categories": "Your categories",
  "dashboard.categoriesEmpty": "No categories yet.",
  "tile.salesToday": "Sales today",
  "tile.transactions": "Transactions",
  "tile.vatCollected": "VAT collected",
  "tile.fastestMovers": "Fastest movers",
  "tile.lowStock": "Low stock",
  "tile.salesByBrand": "Sales by brand",
  "tile.serialsSold": "Serials sold",
  "tile.salesBySizeColour": "Sales by size and colour",
  "tile.salesByHour": "Sales by hour",
  "tile.tips": "Tips",
  "tile.covers": "Covers",
  "tile.spendPerCover": "Spend per cover",
  "tile.empty": "No data yet",

  "settings.title": "Settings",
  "settings.businessType": "Business type",
  "settings.group.business": "Your business",
  "settings.group.till": "At the till",
  "settings.group.restaurant": "Tables and service",
  "settings.group.data": "Data and privacy",
  "settings.note.details": "Name, address, VAT registration and the message on receipts.",
  "settings.note.logo": "Printed at the top of receipts and VAT invoices.",
  "settings.note.vat": "The rates used on every sale. Check and confirm them.",
  "settings.note.businessType": "Which product fields and till options are switched on.",
  "settings.note.tills": "Add a till, pair a tablet, or switch off one that is lost.",
  "settings.note.tenders": "The payment buttons your cashiers see.",
  "settings.note.pin": "The name and PIN you use to unlock the till.",
  "settings.note.discountLimit": "Bigger discounts need a manager's PIN.",
  "settings.note.refundLimit": "Bigger refunds need a manager's PIN.",
  "settings.note.floorPlan": "Your rooms and tables, as shown on the till.",
  "settings.note.serviceCharge": "A percentage added to eat-in bills.",
  "settings.note.privacy": "Your own data, and closing the account.",
  "settings.note.export": "Download everything as spreadsheets in one file.",
  "settings.businessTypeBody":
    "Picked the wrong type? You can change it once, and only before your first sale. Your products stay. Starter categories you have not used are swapped for those of the new type.",
  "settings.businessTypeLocked.sales":
    "Your shop has started selling, so the business type can no longer be changed.",
  "settings.businessTypeLocked.changed":
    "The business type has already been changed once, so it can no longer be changed.",
  "settings.businessTypeCurrent": "Your business type",
  "settings.save": "Save business type",
  "settings.saved": "Business type saved.",
  "settings.error": "We could not save the business type. Please try again.",
  ...catalogEnIE,
  ...registerEnIE,
  ...deviceEnIE,
  ...salesEnIE,
  ...shiftsEnIE,
  ...inventoryEnIE,
  ...tendersEnIE,
  ...logoEnIE,
  ...detailsEnIE,
  ...refundsEnIE,
  ...categoriesEnIE,
  ...customersEnIE,
  ...suppliersEnIE,
  ...privacyEnIE,
  ...importEnIE,
  ...restaurantEnIE,
  ...reportsEnIE,
  ...billingEnIE,
  ...superadminEnIE,
} as const;

export type MessageKey = keyof typeof enIE;
