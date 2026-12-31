"use client";

import { cn } from "cn";
import {
  ArchiveIcon,
  CheckIcon,
  ArrowLeftRightIcon,
  ClockIcon,
  DoorOpenIcon,
  FlameIcon,
  HistoryIcon,
  LayoutGridIcon,
  LockIcon,
  ReceiptTextIcon,
  SendIcon,
  ShoppingBagIcon,
  MinusIcon,
  ChefHatIcon,
  PauseIcon,
  UserRoundIcon,
  PercentIcon,
  PrinterIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  Trash2Icon,
  TriangleAlertIcon,
  WheatIcon,
} from "lucide-react";
import Link from "next/link";
import { flushSync } from "react-dom";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { v7 as uuidv7 } from "uuid";
import { RegisterLayout } from "@/components/register/register-layout";
import { SyncStatusPill } from "@/components/sync-status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { presets } from "@/config/business-type-presets";
import { t } from "@/lib/i18n";
import {
  discountNeedsOverride,
  evenShares,
  formatCents,
  localDate,
  settleTenders,
  vatRegisteredOn,
  type Discount,
} from "@/lib/money";
import {
  cartReducer,
  ORDER_NAME_MAX,
  allergensOf,
  depositOf,
  warrantyOf,
  emptyCart,
  lineTotal,
  priceCart,
  promptsFor,
  safePriceCart,
  unitWithModifiers,
  variantLabel,
  type Cart,
  type CartLine,
  type LineModifier,
  type Prompt,
} from "@/lib/register/cart";
import {
  registerDb,
  type CurrentShift,
  type ExchangeDraft,
  type LocalRefund,
  type LocalSale,
  type LocalTab,
  type LocalTender,
  type RegisterDb,
} from "@/lib/register/db";
import {
  closeTab,
  mergeTabs,
  openTab,
  openTabs,
  pendingSend,
  pruneTabs,
  recordSend,
  requestBill,
  saveTabCart,
  splitTab,
  transferTab,
} from "@/lib/register/tabs";
import { completeExchange } from "@/lib/register/refund";
import { buildRefundReceipt, refundReceiptText } from "@/lib/register/refund-receipt";
import { refundIdOfCode, saleIdOfCode } from "@/lib/register/refund";
import { toWireTender } from "@/lib/register/tender-input";
import { checkPin, type ApprovalFor, type StaffMember } from "@/lib/register/staff";
import type { InvoiceInput } from "@/lib/register/invoice";
import {
  defaultPrinter,
  loadPrinter,
  loadStations,
  noStations,
  printLines,
  savePrinter,
  saveStations,
  type PrinterSettings,
  type StationSetup,
} from "@/lib/register/print";
import {
  buildReceipt,
  businessLines,
  businessOf,
  formatShopDateTime,
  giftReceiptText,
  receiptLabels,
  receiptText,
} from "@/lib/register/receipt";
import { allergenListLines, buildTickets, type Station } from "@/lib/register/ticket";
import { AllergenBadge, AllergenListDialog, allergenName, StationsDialog } from "./cafe-dialogs";
import { completeSale, receiptNo, setInvoice } from "@/lib/register/sale";
import {
  addCashMove,
  closeShift,
  currentShift,
  openShift,
  summariseShift,
  type ClosedShift,
  type ShiftSummary,
} from "@/lib/register/shift";
import { shiftDocumentText, tillShiftDocument } from "@/lib/shift-document";
import {
  discountLimitOf,
  refundLimitOf,
  type FeedProduct,
  type FeedVariant,
} from "@/lib/register/feed";
import { useCatalog, useCatalogRefresh } from "@/lib/register/use-catalog";
import { useSync } from "@/lib/sync/use-sync";
import { useScanner } from "@/lib/register/use-scanner";
import { AllergenDocument, GiftDocument } from "@/components/receipt/list-documents";
import { ReceiptDocument } from "@/components/receipt/receipt-document";
import { RefundDocument } from "@/components/receipt/refund-document";
import { ShiftReportDocument } from "@/components/receipt/shift-document";
import { PrintArea, type PrintJob } from "@/components/register/print-area";
import { emailReceipt } from "./actions";
import {
  AgeCheck,
  DiscountDialog,
  IdleNotice,
  IdleWarningContext,
  LiveStatus,
  ModifierPicker,
  ParkedList,
  SerialPrompt,
  VariantPicker,
  type ModifierGroupView,
} from "./dialogs";
import { CustomerDialog, type TillCustomer } from "./customer-dialog";
import { DoneDialog, EmailDialog, InvoiceDialog, PrinterDialog } from "./sale-dialogs";
import { SeatCourse } from "./seat-course";
import { RefundDialog, RefundDoneDialog } from "./refund-dialog";
import { TenderDialog, type TenderOption } from "./tender-dialog";
import { LockScreen, type Cashier } from "./lock-screen";
import {
  CashMoveDialog,
  CloseShiftDialog,
  OpenShiftDialog,
  ShiftClosedDialog,
  ShiftMenuDialog,
  XReportDialog,
} from "./shift-dialogs";
import { OverrideDialog } from "./override-dialog";
import { TableMap } from "./table-map";
import { CoversDialog, MoveDialog, SplitDialog, TabPicker } from "./tab-dialogs";

/** Nobody touches the till for this long and it locks itself. */
const IDLE_LOCK_MS = 5 * 60_000;
/** How long before that it says so (WCAG 2.2.1 asks for at least 20 seconds). */
const IDLE_WARN_MS = 30_000;

/** What the manager is being asked to approve. */
type OverrideAsk =
  | { kind: "discount"; key: string; percent: string }
  | { kind: "noSale" }
  | { kind: "voidItem"; lineId: string };

type Flow = {
  product: FeedProduct;
  variant: FeedVariant;
  queue: Prompt[];
  modifiers: LineModifier[];
  serial?: string;
};

type Dialog =
  | null
  | { kind: "variant"; product: FeedProduct }
  | { kind: "flow"; flow: Flow }
  | { kind: "discount"; target: "basket" | string }
  | { kind: "parked" }
  | { kind: "customer" }
  | { kind: "tender"; hint?: string }
  | { kind: "override"; ask: OverrideAsk }
  | { kind: "printer"; station?: Station }
  | { kind: "stations" }
  | { kind: "allergens" }
  | { kind: "done"; sale: LocalSale; status: string }
  | { kind: "email"; sale: LocalSale; status: string; sending: boolean }
  | { kind: "invoice"; sale: LocalSale }
  | { kind: "refund"; code?: string }
  | { kind: "refundDone"; refund: LocalRefund; status: string }
  | { kind: "shiftMenu" }
  | { kind: "cashMove"; movement: "in" | "out" }
  | { kind: "xReport"; summary: ShiftSummary; status: string }
  | { kind: "closeShift"; summary: ShiftSummary }
  | { kind: "shiftClosed"; closed: ClosedShift; status: string }
  | { kind: "covers"; table: { id: string; name: string; seats: number } }
  | { kind: "tabPick"; table: { id: string; name: string } }
  | { kind: "split" }
  | { kind: "move" };

/** A sale in progress older than this is dropped rather than restored. */
const CART_KEEP_MS = 12 * 3_600_000;

/**
 * The saved sale in progress, if it is recent and well-formed; otherwise undefined. The age check
 * is asked again (ageChecked false) because a different person may be serving by now.
 */
function restorableCart(value: unknown): Cart | undefined {
  const v = value as { cart?: Cart; savedAt?: number } | undefined;
  const cart = v?.cart;
  if (!cart || typeof v?.savedAt !== "number" || Date.now() - v.savedAt > CART_KEEP_MS) return;
  if (!Array.isArray(cart.lines) || cart.lines.length === 0 || cart.lines.length > 100) return;
  const sane = cart.lines.every(
    (l) =>
      typeof l?.id === "string" &&
      typeof l.variantId === "string" &&
      Number.isInteger(l.qty) &&
      l.qty >= 1 &&
      Number.isInteger(l.unitPriceCents) &&
      Array.isArray(l.modifiers),
  );
  return sane ? { ...cart, ageChecked: false } : undefined;
}

const ratePercent = (bp: number) => `${bp / 100}%`; // display only

export function Register({ orgId }: { orgId: string }) {
  // Browser only: IndexedDB does not exist while the server renders this component.
  const db = useMemo<RegisterDb | null>(
    () => (typeof window === "undefined" ? null : registerDb(orgId)),
    [orgId],
  );

  const data = useCatalog(db);
  const sync = useCatalogRefresh(db, orgId);
  const [cart, dispatch] = useReducer(cartReducer, emptyCart);
  const [dialog, setDialog] = useState<Dialog>(null);
  /** Runs a print and shows its result; clears the line first so a repeat result is read out again. */
  const again = async (
    current: Exclude<Dialog, null> & { status?: string },
    run: () => Promise<string>,
  ) => {
    setDialog({ ...current, status: "" } as Dialog);
    await new Promise((resolve) => setTimeout(resolve, 0));
    setDialog({ ...current, status: await run() } as Dialog);
  };
  // The customer picked for this sale: memory only, never stored on the device (only the id is sent).
  const [customer, setCustomer] = useState<TillCustomer | null>(null);
  const customerButton = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [message, setMessage] = useState({ text: "", n: 0 });
  const [printer, setPrinter] = useState<PrinterSettings>(defaultPrinter);
  // Print results shown inside the open dialog (the cart pane's status is behind its scrim).
  const [dialogStatus, setDialogStatus] = useState({ text: "", n: 0 });
  const [stationSetup, setStationSetup] = useState<StationSetup>(noStations);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  // Who is serving. Memory only: a reload locks the till.
  const [cashier, setCashier] = useState<Cashier | null>(null);
  // The shift open on this till: `null` while it is being read from IndexedDB, `undefined` when none
  // is open (selling is blocked until one is).
  const [shift, setShift] = useState<CurrentShift | undefined | null>(null);
  useEffect(() => {
    if (!db) return;
    let live = true;
    void currentShift(db).then((s) => live && setShift(s));
    return () => {
      live = false;
    };
  }, [db]);
  // A manager's approval of the discounts as they are now (void as soon as they change).
  // approvalId is the server's proof (online); without it the sale is held for a manager on sync.
  const [approval, setApproval] = useState<{
    userId: string;
    approvalId?: string;
    key: string;
  } | null>(null);
  const [online, setOnline] = useState(true);
  // An exchange in progress: the returned goods are credit on the sale being rung up. NOTHING is
  // recorded until that sale is complete: then the refund and the sale are saved together in one
  // transaction, so an exchange can be cancelled with no trace and never half-exists. Kept in
  // IndexedDB so a reload keeps it.
  const [exchangeDraft, setExchangeDraft] = useState<ExchangeDraft | null>(null);
  useEffect(() => {
    if (!db) return;
    let live = true;
    void db.meta.get("exchangeDraft").then((row) => {
      const v = row?.value as typeof exchangeDraft;
      if (live && v && typeof v.refundId === "string") setExchangeDraft(v);
    });
    return () => {
      live = false;
    };
  }, [db]);
  // Payments already taken for the cart on screen (e.g. a card approved on the terminal), kept in
  // IndexedDB so a reload does not lose them. Tied to the exact cart, never to a different one.
  const [draft, setDraft] = useState<LocalTender[]>([]);
  // The sale in progress is kept in IndexedDB, so a reload, a crash or a sleeping tablet does not
  // lose it (a card already approved on the terminal would otherwise have no sale to belong to).
  const [cartRestored, setCartRestored] = useState(false);
  useEffect(() => {
    if (!db) return;
    let live = true;
    void db.meta.get("currentCart").then((row) => {
      if (!live) return;
      const saved = restorableCart(row?.value);
      if (saved) dispatch({ type: "load", cart: saved });
      setCartRestored(true);
    });
    return () => {
      live = false;
    };
  }, [db]);
  // Set while a restaurant tab is open: the tab holds its own cart, so it is not also kept as the
  // sale in progress (a reload would otherwise restore it into a quick sale).
  const tabOpenRef = useRef(false);
  useEffect(() => {
    if (!db || !cartRestored || tabOpenRef.current) return;
    if (cart.lines.length === 0) void db.meta.delete("currentCart");
    else void db.meta.put({ key: "currentCart", value: { cart, savedAt: Date.now() } });
  }, [db, cart, cartRestored]);

  useEffect(() => {
    if (!db) return;
    void loadPrinter(db).then(setPrinter);
    void loadStations(db).then(setStationSetup);
  }, [db]);

  useEffect(() => {
    // Reading navigator.onLine once on mount; the events keep it current after that.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOnline(navigator.onLine);
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  // Lock after a few minutes without a touch or key press.
  const [idleWarning, setIdleWarning] = useState(false);
  const stayRef = useRef(() => {});
  const stay = useCallback(() => stayRef.current(), []);
  useEffect(() => {
    if (!cashier) return;
    let warn: ReturnType<typeof setTimeout>;
    let lock: ReturnType<typeof setTimeout>;
    const stop = () => {
      clearTimeout(warn);
      clearTimeout(lock);
    };
    const start = () => {
      warn = setTimeout(() => setIdleWarning(true), IDLE_LOCK_MS - IDLE_WARN_MS);
      lock = setTimeout(() => setCashier(null), IDLE_LOCK_MS);
    };
    const restart = () => {
      stop();
      setIdleWarning(false);
      start();
    };
    stayRef.current = restart;
    start();
    // "click" too: assistive technology can activate a control without a key or pointer event.
    const events = ["pointerdown", "keydown", "click"] as const;
    for (const e of events) window.addEventListener(e, restart);
    return () => {
      stop();
      setIdleWarning(false);
      for (const e of events) window.removeEventListener(e, restart);
    };
  }, [cashier]);

  const verify = useCallback(
    (purpose: "unlock" | "override", approvalFor?: ApprovalFor) =>
      (member: StaffMember, pin: string) =>
        db
          ? checkPin(db, member, pin, purpose, { approvalFor })
          : Promise.resolve({ status: "invalid" } as const),
    [db],
  );

  const preset = data?.org ? presets[data.org.businessType] : null;
  // Cash is rounded to 5c only in shops whose preset says so.
  const roundCash = preset?.register.cashRounding5c ?? true;

  // Table service (restaurants): tabs live in IndexedDB; the cart on screen is the open tab cart.
  const tablePlan = !!preset?.register.tablePlan;
  const [tabs, setTabs] = useState<LocalTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [quick, setQuick] = useState(false);
  // Send, Fire and Bill ignore a second tap while one is working (no duplicate kitchen tickets).
  const tabBusy = useRef(false);
  // "Release table" asks once more before it voids the tab.
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [seat, setSeat] = useState(1);
  const [course, setCourse] = useState(1);
  const activeTab = tabs.find((x) => x.id === activeTabId) ?? null;
  useEffect(() => {
    tabOpenRef.current = !!activeTabId;
  }, [activeTabId]);
  const showMap = tablePlan && !activeTab && !quick;
  useEffect(() => {
    if (!db) return;
    let live = true;
    void pruneTabs(db)
      .then(() => openTabs(db))
      .then((rows) => live && setTabs(rows));
    return () => {
      live = false;
    };
  }, [db]);
  // The open tab keeps the cart as it is edited (seats, courses, sent lines).
  useEffect(() => {
    if (!db || !activeTabId) return;
    void saveTabCart(db, activeTabId, cart);
  }, [db, activeTabId, cart]);
  // A tab is charged the shop service charge; a quick sale never is.
  const serviceBp = data?.org?.serviceChargeBp ?? 0;
  useEffect(() => {
    if (!tablePlan) return;
    dispatch({ type: "service", bp: activeTabId ? serviceBp : 0 });
  }, [tablePlan, activeTabId, serviceBp]);

  // Lookups over the local catalogue.
  const index = useMemo(() => {
    const variantsOf = new Map<string, FeedVariant[]>();
    for (const v of [...(data?.variants ?? [])].sort((a, b) => a.sort - b.sort)) {
      variantsOf.set(v.productId, [...(variantsOf.get(v.productId) ?? []), v]);
    }
    const products = new Map((data?.products ?? []).map((p) => [p.id, p]));
    const optionsOf = new Map<string, LineModifier[]>();
    for (const m of [...(data?.modifiers ?? [])].sort((a, b) => a.sort - b.sort)) {
      optionsOf.set(m.groupId, [
        ...(optionsOf.get(m.groupId) ?? []),
        { id: m.id, name: m.name, priceDeltaCents: m.priceDeltaCents },
      ]);
    }
    const groups = new Map((data?.modifierGroups ?? []).map((g) => [g.id, g]));
    const groupsOf = new Map<string, ModifierGroupView[]>();
    for (const pg of [...(data?.productGroups ?? [])].sort((a, b) => a.sort - b.sort)) {
      const g = groups.get(pg.groupId);
      if (!g) continue;
      groupsOf.set(pg.productId, [
        ...(groupsOf.get(pg.productId) ?? []),
        { id: g.id, name: g.name, min: g.min, max: g.max, options: optionsOf.get(g.id) ?? [] },
      ]);
    }
    return { variantsOf, products, groupsOf };
  }, [data]);

  const tiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...index.products.values()]
      .filter((p) => !categoryId || p.categoryId === categoryId)
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          (index.variantsOf.get(p.id) ?? []).some(
            (v) => v.sku?.toLowerCase() === q || v.barcode?.toLowerCase() === q,
          ),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [index, query, categoryId]);

  // The shop-local day, re-read every minute so a till left open past midnight (or a rate
  // change) never prices with yesterday's rates.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Prices. The money library does all the maths; a missing VAT rate is shown, not guessed.
  const ctx = useMemo(
    () =>
      data?.org
        ? {
            country: data.org.country,
            date: localDate(now, data.org.timezone),
            rates: data.taxRates,
          }
        : null,
    [data, now],
  );
  const pricing = useMemo(() => {
    if (!ctx) return null;
    try {
      return safePriceCart(cart, ctx);
    } catch {
      return "error" as const;
    }
  }, [cart, ctx]);
  // "Yes, release" must not stay armed once something was ordered.
  if (confirmRelease && cart.lines.length > 0) setConfirmRelease(false);
  const priced = pricing && pricing !== "error" ? pricing.priced : null;
  const vatShown = !!ctx && vatRegisteredOn(ctx.rates, ctx.country, ctx.date);
  const stripped = pricing && pricing !== "error" ? pricing.stripped : false;

  // `n` makes the same text twice in a row a new message, so it is announced again.
  const say = useCallback((text: string) => setMessage((m) => ({ text, n: m.n + 1 })), []);
  const focusCart = () =>
    requestAnimationFrame(() => {
      // Never pull focus out from under an open window (e.g. "Open the shift" after unlocking).
      if (!document.querySelector('[role="dialog"]'))
        document.getElementById("register-cart-heading")?.focus();
    });

  // Keeps the item just added in view. Only the box itself scrolls, never the page.
  const linesBox = useRef<HTMLDivElement>(null);
  const seenLines = useRef(cart.lines);
  useEffect(() => {
    const before = new Map(seenLines.current.map((l) => [l.id, l.qty]));
    seenLines.current = cart.lines;
    const grown = cart.lines.filter((l) => l.qty > (before.get(l.id) ?? 0));
    const box = linesBox.current;
    const row = grown.length === 1 && box?.querySelector(`[data-line="${grown[0]!.id}"]`);
    if (!box || !row) return;
    const b = box.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
    else if (r.top < b.top) box.scrollTop -= b.top - r.top;
  }, [cart.lines]);

  useEffect(() => {
    if (!stripped) return;
    dispatch({ type: "stripAmountDiscounts" });
    // Announces the change to screen readers; the effect only fires when the cart changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    say(t("register.discountStripped"));
  }, [stripped, say]);

  function commit(flow: Flow) {
    const { product, variant } = flow;
    const label = variantLabel(variant);
    const line: CartLine = {
      id: uuidv7(),
      variantId: variant.id,
      productId: product.id,
      name: label ? `${product.name} – ${label}` : product.name,
      unitPriceCents: variant.priceCents,
      modifiers: flow.modifiers,
      qty: 1,
      taxCategory: product.taxCategory,
      takeawayTaxCategory: product.takeawayTaxCategory,
      depositCents: depositOf(variant.attributes),
      serial: flow.serial,
      warrantyMonths: warrantyOf(variant.attributes),
      allergens: allergensOf(variant.attributes),
      ...(activeTab ? { seat, course } : {}),
    };
    dispatch({ type: "add", line });
    say(t("register.added", { name: line.name }));
    setDialog(null);
  }

  function advance(flow: Flow) {
    if (flow.queue.length === 0) commit(flow);
    else setDialog({ kind: "flow", flow });
  }

  function startAdd(product: FeedProduct, variant: FeedVariant) {
    if (!preset) return;
    const groups = index.groupsOf.get(product.id) ?? [];
    advance({
      product,
      variant,
      modifiers: [],
      queue: promptsFor(variant.attributes, groups.length > 0, preset.register, cart.ageChecked),
    });
  }

  function tapProduct(product: FeedProduct) {
    const variants = index.variantsOf.get(product.id) ?? [];
    if (variants.length === 0) return;
    if (variants.length > 1) setDialog({ kind: "variant", product });
    else startAdd(product, variants[0]!);
  }

  useScanner(
    async (code) => {
      if (!db) return;
      setQuery(""); // the code may also have been typed into the search box
      // A receipt's own barcode (or a refund slip's) starts a refund for that sale.
      if (saleIdOfCode(code) || refundIdOfCode(code)) {
        setDialog({ kind: "refund", code });
        return;
      }
      try {
        const variant = await db.variants.where("barcode").equals(code).first();
        const product = variant && index.products.get(variant.productId);
        if (!variant || !product) say(t("register.scanNotFound", { code }));
        else startAdd(product, variant);
      } catch {
        say(t("register.scanError"));
      }
    },
    dialog === null && cashier !== null && !!shift,
  );

  async function park() {
    if (!db || cart.lines.length === 0) return;
    await db.parked.put({ id: uuidv7(), savedAt: Date.now(), cart });
    dispatch({ type: "load", cart: emptyCart });
    setCustomer(null);
    say(t("register.parkedDone"));
    focusCart();
  }

  async function recall(id: string) {
    if (!db) return;
    const sale = await db.parked.get(id);
    if (!sale) return;
    await db.transaction("rw", db.parked, async () => {
      // Recalling over a sale in progress parks that one, so nothing is lost.
      if (cart.lines.length) await db.parked.put({ id: uuidv7(), savedAt: Date.now(), cart });
      await db.parked.delete(id);
    });
    dispatch({ type: "load", cart: sale.cart });
    setDialog(null);
  }

  // The till this device is: the one it picked, or the shop's only till.
  const tills = data?.registers ?? [];
  const till =
    tills.find((r) => r.id === data?.registerId) ?? (tills.length === 1 ? tills[0] : undefined);
  const tillName = (id: string) => tills.find((r) => r.id === id)?.name ?? "Till";
  // The outbox: sales wait here until the server has confirmed them.
  const outbox = useSync(db, orgId, till?.id, sync.failed);

  /** Prices a finished sale with the VAT rates of the day it was sold, never today's. */
  const priceSale = (sale: LocalSale) =>
    priceCart(sale.cart, {
      ...ctx!,
      date: localDate(new Date(sale.completedAt), data!.org!.timezone),
    });

  /** The shop's header for a document of `at`: VAT is left off if it was not registered that day. */
  const headerAt = (at: string) => {
    const org = data!.org!;
    const day = localDate(new Date(at), org.timezone);
    return { ...org, vatRegistered: vatRegisteredOn(data!.taxRates, org.country, day) };
  };

  function receiptOf(sale: LocalSale, asInvoice = false) {
    if (!ctx || !data?.org || !preset) return null;
    return buildReceipt({
      sale,
      priced: priceSale(sale),
      registerName: tillName(sale.registerId),
      header: headerAt(sale.completedAt),
      options: preset.receipt,
      asInvoice,
    });
  }

  /** Prints on the configured printer; browser mode or a failure opens the browser print window. */
  async function print(
    sale: LocalSale,
    opts: { asInvoice?: boolean; kick?: boolean; gift?: boolean } = {},
  ): Promise<string> {
    const receipt = receiptOf(sale, opts.asInvoice);
    if (!receipt) return "";
    const lines = (opts.gift ? giftReceiptText : receiptText)(
      receipt,
      printer.cols,
      receiptLabels(),
    );
    const result = await printLines(printer, lines, opts.kick ?? false, data?.logo);
    if (result === "printed") return t("register.printed");
    const Doc = opts.gift ? GiftDocument : ReceiptDocument;
    setPrintJob((j) => ({
      n: (j?.n ?? 0) + 1,
      lines,
      document: <Doc receipt={receipt} logo={data?.logo} />,
    }));
    return result === "failed" ? t("register.printFallback") : t("register.printed");
  }

  /**
   * Prints the kitchen and bar tickets of a sale, each on its station's printer. A station with no
   * printer prints nothing; a browser-mode or failed one goes to the browser print window.
   */
  async function printTickets(sale: LocalSale): Promise<string> {
    return printTicketSet({
      cart: sale.cart,
      number: receiptNo(tillName(sale.registerId), sale.receiptSeq),
      at: sale.completedAt,
    });
  }

  async function printTicketSet(args: {
    cart: Cart;
    number: string;
    at: string;
    heading?: string[];
  }): Promise<string> {
    if (!preset?.register.kitchenTickets || !data?.org) return "";
    const tickets = buildTickets({
      cart: args.cart,
      number: args.number,
      heading: args.heading,
      time: new Intl.DateTimeFormat("en-IE", {
        timeZone: data.org.timezone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(args.at)),
      colsOf: (s) => stationSetup.printers[s]?.cols ?? 42,
      stationOf: (l) =>
        stationSetup.categories[index.products.get(l.productId)?.categoryId ?? ""] ?? "kitchen",
      labels: {
        order: t("ticket.order"),
        eatIn: t("ticket.eatIn"),
        takeAway: t("receipt.takeAway"),
        allergens: t("ticket.allergens"),
        allergen: allergenName,
        seat: (n) => t("tab.ticketSeat", { n }),
      },
    });
    const fallback: string[] = [];
    let printed = 0;
    let failed = false;
    for (const ticket of tickets) {
      const p = stationSetup.printers[ticket.station];
      if (!p) continue;
      const result = await printLines(p, ticket.lines, false);
      if (result === "printed") printed++;
      else {
        fallback.push(...ticket.lines, "");
        failed ||= result === "failed";
      }
    }
    // Flushed now: the receipt prints next and would replace a job that was only queued.
    if (fallback.length)
      flushSync(() => setPrintJob((j) => ({ n: (j?.n ?? 0) + 1, lines: fallback })));
    if (printed === 0 && fallback.length === 0)
      return tickets.length ? t("register.ticketsNone") : "";
    return failed ? t("register.ticketsFailed") : t("register.ticketsPrinted");
  }

  // The shop's discount limit (basis points): above it, a manager's PIN is needed.
  const needsApproval =
    !!priced && !!data?.org
      ? discountNeedsOverride(
          cart.lines.map((l, i) => ({
            unitPrice: unitWithModifiers(l),
            qty: l.qty,
            gross: lineTotal(priced, priced.itemIndex[i]!),
          })),
          discountLimitOf(data.org),
        )
      : false;
  const discountKey = JSON.stringify([
    cart.discount ?? null,
    cart.lines.map((l) => [l.id, l.qty, l.discount ?? null]),
  ]);
  const overrideAsk: OverrideAsk = {
    kind: "discount",
    key: discountKey,
    percent: `${discountLimitOf(data?.org) / 100}%`,
  };

  /** Queues what a manager approved outside a sale (it becomes an audit row on the server). */
  async function queueEvent(
    kind: "no_sale" | "void_item",
    approver: { userId: string; approvalId?: string },
    detail: Record<string, string | number | boolean> = {},
  ) {
    if (!db || !cashier) return;
    await db.events.add({
      id: uuidv7(),
      kind,
      at: new Date().toISOString(),
      cashierUserId: cashier.userId,
      // Verified by the server when there is an approvalId; otherwise only a claim, logged as one.
      approvalId: approver.approvalId,
      claimedApprover: approver.approvalId ? undefined : approver.userId,
      detail,
      syncState: "pending",
    });
    outbox.kick();
  }

  /**
   * A manager approved taking a line already sent to the kitchen off the order: it leaves the
   * order, an audit event is queued (verified when the server saw the PIN), and a cancellation
   * ticket tells the kitchen or bar to stop making it.
   */
  async function voidSentLine(lineId: string, approver: { userId: string; approvalId?: string }) {
    const tab = liveTab();
    const line = tab?.cart.lines.find((l) => l.id === lineId);
    if (!tab || !line) return;
    dispatch({ type: "voidSent", id: lineId });
    focusCart(); // the line and its Void button are gone; do not wait for a slow printer
    await queueEvent("void_item", approver, {
      table: tab.tableName,
      item: line.name.slice(0, 80),
      qty: line.qty,
      course: line.course ?? 1,
    });
    const printed = await printTicketSet({
      cart: { ...tab.cart, lines: [line] },
      number: t("tab.ticketTable", { name: tab.tableName }),
      at: new Date().toISOString(),
      heading: [t("tab.ticketCancel")],
    });
    say(`${t("tab.voided", { name: line.name })} ${printed}`.trim());
  }

  async function openDrawer(approver: { userId: string; approvalId?: string }) {
    await queueEvent("no_sale", approver);
    if (printer.type === "browser") return say(t("register.drawerNoPrinter"));
    const r = await printLines(printer, [], true);
    say(r === "printed" ? t("register.drawerOpened") : t("register.drawerFailed"));
  }

  /** Prints a refund, void or exchange receipt; the drawer opens when cash goes back. */
  async function printRefund(refund: LocalRefund, kick: boolean): Promise<string> {
    if (!data?.org) return "";
    const receipt = buildRefundReceipt({
      refund,
      registerName: tillName(refund.registerId),
      header: headerAt(refund.completedAt),
    });
    const lines = refundReceiptText(receipt, printer.cols);
    const result = await printLines(printer, lines, kick, data.logo);
    if (result === "printed") return t("refund.printed");
    setPrintJob((j) => ({
      n: (j?.n ?? 0) + 1,
      lines,
      document: <RefundDocument refund={receipt} logo={data.logo} />,
    }));
    return result === "failed" ? t("register.printFallback") : t("refund.printed");
  }

  /** An exchange refund is saved: print its slip, then take payment for the new items. */
  async function exchanged(e: {
    input: ExchangeDraft["input"];
    saleId: string;
    creditCents: number;
  }) {
    if (!db || !e.input.id) return;
    const next: ExchangeDraft = {
      refundId: e.input.id,
      saleId: e.saleId,
      creditCents: e.creditCents,
      input: e.input,
    };
    await db.meta.put({ key: "exchangeDraft", value: next });
    setExchangeDraft(next);
    say(t("refund.exchangeDone", { amount: formatCents(e.creditCents) }));
    await openTender(next); // the state above has not re-rendered yet
  }

  /** Abandons an exchange: nothing was recorded, so there is nothing to undo. */
  async function cancelExchange() {
    if (!db) return;
    await db.meta.delete("exchangeDraft");
    await db.meta.delete("tenderDraft");
    setExchangeDraft(null);
    say(t("refund.exchangeCancelled"));
  }

  async function refunded(refund: LocalRefund) {
    const status = await printRefund(
      refund,
      refund.legs.some((l) => l.method === "cash"),
    );
    setDialog({ kind: "refundDone", refund, status });
    say(status);
    outbox.kick(); // only after the receipt: the refund never waits for the network
  }

  /** Keeps (or clears) the payments taken so far for this exact cart. */
  function saveDraft(tenders: LocalTender[]) {
    // The window is rebuilt from this after the till locks, so it must keep up with the list.
    setDraft(tenders);
    // Once the sale is being stored, writing the draft would bring back payments already used.
    if (!db || storing.current) return;
    if (tenders.length === 0) void db.meta.delete("tenderDraft");
    else
      void db.meta.put({ key: "tenderDraft", value: { cartKey: JSON.stringify(cart), tenders } });
  }

  async function openTender(exchange = exchangeDraft, hint?: string) {
    if (data?.org?.readOnly === true) return; // unpaid invoice: the server would refuse the sale
    const saved = (await db?.meta.get("tenderDraft"))?.value as
      { cartKey: string; tenders: LocalTender[] } | undefined;
    const base = saved && saved.cartKey === JSON.stringify(cart) ? saved.tenders : [];
    // The exchange credit is the first payment on the sale, and cannot be removed.
    const withCredit: LocalTender[] =
      exchange && !base.some((x) => x.method === "exchange")
        ? [
            {
              id: uuidv7(),
              typeId: null,
              method: "exchange",
              amountCents: exchange.creditCents,
              tipCents: 0,
              refundId: exchange.refundId,
              label: t("refund.credit"),
            },
            ...base,
          ]
        : base;
    // Money taken before the cart changed is not carried over: say so, or it would vanish quietly.
    const dropped =
      saved && base.length === 0 ? saved.tenders.filter((x) => x.method !== "exchange") : [];
    const warning = dropped.length
      ? t("tender.cartChanged", {
          payments: dropped.map((x) => `${x.label} ${formatCents(x.amountCents)}`).join(", "),
        })
      : "";
    setDraft(withCredit);
    setDialog({ kind: "tender", hint: [warning, hint].filter(Boolean).join(" ") || undefined });
  }

  // Held here, not in the payment window: the window can be rebuilt while a sale is being saved.
  const tendering = useRef(false);
  const storing = useRef(false);
  const isSaving = useCallback(() => tendering.current, []);
  /** The sale whose table could not be closed: its warning stays through reprints and emails. */
  const [tableOpenSaleId, setTableOpenSaleId] = useState<string | null>(null);
  async function tender(tenders: LocalTender[]) {
    if (tendering.current) return;
    tendering.current = true;
    try {
      return await recordSale(tenders);
    } finally {
      tendering.current = false;
      storing.current = false;
    }
  }

  async function recordSale(tenders: LocalTender[]) {
    if (!db || !till || !priced || !ctx || !data?.org) return;
    // The sale is stamped with the real time: if the day changed since the cart was priced, the
    // amount may differ, so show the new amount instead of taking cash against the old one.
    const nowDate = new Date();
    const today = localDate(nowDate, data.org.timezone);
    if (today !== ctx.date) {
      setNow(nowDate);
      setDialog(null);
      say(t("register.ratesChanged"));
      return;
    }
    // A discount above the shop's limit needs the manager's PIN for the discounts as they are now.
    if (needsApproval && approval?.key !== discountKey) {
      setDialog({ kind: "override", ask: overrideAsk });
      return;
    }
    if (!cashier) return;
    let sale: LocalSale;
    let exchangeRefund: LocalRefund | undefined;
    const saleInput = {
      registerId: till.id,
      cashierUserId: cashier.userId,
      approvalId: needsApproval ? approval?.approvalId : undefined,
      id: exchangeDraft?.saleId,
      exchangeRefundId: exchangeDraft?.refundId,
      customerId: customer?.id,
      tabId: activeTab?.rootId,
      paidTabId: activeTab?.id,
      cart,
      tenders,
      roundCash,
      expectedDueCents: settleTenders(
        priced.basket.total,
        tenders.map((x) => ({ method: x.method, amount: x.amountCents, tip: x.tipCents })),
        { roundCash },
      ).amountDue,
      expectedVatCents: priced.basket.vatTotal,
    };
    storing.current = true;
    try {
      if (exchangeDraft) {
        // The refund of the returned goods and the sale that spends its credit are saved together.
        const both = await completeExchange(db, {
          refund: {
            ...exchangeDraft.input,
            registerId: till.id,
            // Whoever finishes it is the cashier, so the proof of who is serving must be theirs too.
            cashierUserId: cashier.userId,
            servingToken: cashier.servingToken,
          },
          sale: saleInput,
        });
        sale = both.sale;
        exchangeRefund = both.refund;
      } else {
        sale = await completeSale(db, saleInput);
      }
    } catch {
      storing.current = false; // nothing was stored: the payments are a draft again
      say(t("register.saveFailed"));
      return false; // the tender window shows it too: this pane is behind it
    }
    if (exchangeDraft) setExchangeDraft(null); // spent: completeSale cleared it from IndexedDB
    // The sale is recorded. Nothing below may leave the payment window open to record it again.
    let tableOpen = false;
    if (activeTab) {
      try {
        await closeTab(db, activeTab, { cashierUserId: cashier.userId });
      } catch {
        tableOpen = true;
      }
    }
    let printed: string;
    try {
      if (exchangeRefund) {
        await printRefund(
          exchangeRefund,
          exchangeRefund.legs.some((l) => l.method === "cash"),
        );
      }
      // The tickets go first: the kitchen can start while the receipt prints. A tab sent its items
      // as it went; anything still unsent when the bill is paid goes now, so nothing is missed.
      const unsent = sale.cart.lines.filter((l) => !l.sentAt);
      const ticketStatus = activeTab
        ? unsent.length
          ? await printTicketSet({
              cart: { ...sale.cart, lines: unsent },
              number: t("tab.ticketTable", { name: activeTab.tableName }),
              at: sale.completedAt,
            })
          : ""
        : await printTickets(sale);
      // The drawer opens with the receipt only when cash was taken.
      printed = `${await print(sale, { kick: tenders.some((x) => x.method === "cash") })} ${ticketStatus}`;
    } catch {
      printed = t("register.printFailedAfterSave");
    }
    const status = `${t("register.saved")} ${printed}`.trim();
    setTableOpenSaleId(tableOpen ? sale.id : null);
    setDialog({ kind: "done", sale, status });
    say(tableOpen ? `${t("register.tableNotClosed")} ${status}` : status);
    outbox.kick(); // only now, after the receipt: the sale never waits for the network
  }

  /** Prints an X- or Z-report; browser mode or a failure opens the browser print window. */
  async function printReport(...args: Parameters<typeof shiftReport>): Promise<string> {
    const report = shiftReport(...args);
    if (!report) return "";
    const lines = shiftDocumentText(report, printer.cols);
    const result = await printLines(printer, lines, false, data?.logo);
    if (result === "printed") return t("shift.printed");
    setPrintJob((j) => ({
      n: (j?.n ?? 0) + 1,
      lines,
      document: <ShiftReportDocument report={report} logo={data?.logo} />,
    }));
    return result === "failed" ? t("register.printFallback") : t("shift.printed");
  }

  async function openShiftNow(floatCents: number) {
    if (!db || !till || !cashier) return;
    setShift(
      await openShift(db, { registerId: till.id, cashierUserId: cashier.userId, floatCents }),
    );
    outbox.kick();
    focusCart();
  }

  async function saveCashMove(movement: "in" | "out", amountCents: number, note: string) {
    if (!db || !shift || !cashier) return;
    await addCashMove(db, shift, { cashierUserId: cashier.userId, movement, amountCents, note });
    outbox.kick();
    setDialog(null);
    say(t("shift.moveSaved"));
  }

  const shiftReport = (
    kind: "X" | "Z",
    sh: { registerId: string; openedAt: string },
    summary: ShiftSummary,
    extra: { closedAt?: string; countedCents?: number; overShortCents?: number } = {},
  ) =>
    data?.org
      ? tillShiftDocument({
          kind,
          header: headerAt(extra.closedAt ?? new Date().toISOString()),
          tillName: tillName(sh.registerId),
          openedAt: sh.openedAt,
          summary,
          ...extra,
        })
      : null;

  async function closeShiftNow(countedCents: number) {
    if (!db || !shift || !cashier) return;
    const closed = await closeShift(db, shift, { cashierUserId: cashier.userId, countedCents });
    setShift(undefined);
    outbox.kick();
    const status = await printReport("Z", closed, closed.summary, {
      closedAt: closed.closedAt,
      countedCents: closed.countedCents,
      overShortCents: closed.overShortCents,
    });
    setDialog({ kind: "shiftClosed", closed, status });
  }

  function newSale() {
    dispatch({ type: "load", cart: emptyCart });
    setCustomer(null);
    setDialog(null);
    setActiveTabId(null);
    setQuick(false);
    void reloadTabs();
    focusCart();
  }

  // ---- Table service ------------------------------------------------------------------------
  async function reloadTabs() {
    if (db) setTabs(await openTabs(db));
  }

  function enterTab(tab: LocalTab) {
    setActiveTabId(tab.id);
    dispatch({ type: "load", cart: tab.cart });
    setSeat(1);
    setCourse(Math.min(4, Math.max(1, tab.firedCourse + 1)));
    setConfirmRelease(false);
    say(
      tab.part
        ? t("tables.onTablePart", { name: tab.tableName, part: tab.part })
        : t("tables.onTable", { name: tab.tableName, covers: tab.covers }),
    );
    setQuick(false);
    setCustomer(null);
    setDialog(null);
    focusCart();
  }

  function leaveTab() {
    setActiveTabId(null);
    setQuick(false);
    dispatch({ type: "load", cart: emptyCart });
    setCustomer(null);
    setConfirmRelease(false);
    void reloadTabs();
    // The table map takes the cart's place: focus its heading, not the cart's.
    requestAnimationFrame(() => document.getElementById("tables-heading")?.focus());
  }

  const tablesById = new Map((data?.tables ?? []).map((x) => [x.id, x]));
  const tabsAt = (tableId: string) =>
    tabs.filter((x) => x.state === "open" && x.tableId === tableId);

  /** What a tab comes to (for the list of bills at one table). */
  function priceTab(tab: LocalTab): number {
    if (!ctx) return 0;
    try {
      return priceCart(tab.cart, ctx).basket.total;
    } catch {
      return 0;
    }
  }

  function tapTable(table: { id: string; name: string; seats: number }) {
    const here = tabsAt(table.id);
    if (here.length === 0) setDialog({ kind: "covers", table });
    else if (here.length === 1) enterTab(here[0]!);
    else setDialog({ kind: "tabPick", table });
  }

  async function openTable(table: { id: string; name: string }, covers: number) {
    if (!db || !till || !cashier || tabBusy.current) return;
    tabBusy.current = true; // a double tap must not open the table twice
    try {
      const tab = await openTab(db, {
        registerId: till.id,
        table,
        covers,
        serviceBp,
        cashierUserId: cashier.userId,
      });
      await reloadTabs();
      enterTab(tab);
      outbox.kick();
    } finally {
      tabBusy.current = false;
    }
  }

  /** The tab as it is now: the cart on screen is always the newest copy. */
  const liveTab = (): LocalTab | null => (activeTab ? { ...activeTab, cart } : null);

  async function sendCourse(fireNext: boolean) {
    if (tabBusy.current) return;
    tabBusy.current = true;
    try {
      await sendCourseNow(fireNext);
    } finally {
      tabBusy.current = false;
    }
  }

  async function sendCourseNow(fireNext: boolean) {
    const tab = liveTab();
    if (!db || !tab || !cashier) return;
    const next = pendingSend(tab, fireNext);
    if (!next) return say(t(fireNext ? "tab.sent.noFireable" : "tab.sent.nothing"));
    const saved = await recordSend(db, tab, {
      cashierUserId: cashier.userId,
      course: next.course,
      lineIds: next.lines.map((l) => l.id),
      fire: fireNext,
    });
    dispatch({ type: "load", cart: saved.cart });
    void reloadTabs();
    outbox.kick();
    const printed = await printTicketSet({
      cart: { ...saved.cart, lines: next.lines },
      number: t("tab.ticketTable", { name: tab.tableName }),
      at: new Date().toISOString(),
      heading: [
        t("tab.ticketCourse", { n: next.course }),
        ...(fireNext ? [t("tab.ticketFire")] : []),
      ],
    });
    say(
      `${t("tab.sent.done", { count: next.lines.length, course: next.course })} ${printed}`.trim(),
    );
  }

  async function billTab() {
    if (tabBusy.current) return;
    tabBusy.current = true;
    try {
      await billTabNow();
    } finally {
      tabBusy.current = false;
    }
  }

  async function billTabNow() {
    const tab = liveTab();
    if (!db || !tab) return;
    if (tab.cart.lines.length === 0) return say(t("tab.nothingToBill"));
    await requestBill(db, tab.id);
    void reloadTabs();
    setDialog({ kind: "split" });
  }

  async function splitInto(carts: Cart[]) {
    const tab = liveTab();
    if (!db || !tab) return;
    const children = await splitTab(db, tab, carts);
    await reloadTabs();
    enterTab(children[0]!);
    say(t("split.done", { count: children.length }));
  }

  const splitLocked =
    !!activeTab && (!!activeTab.splitFrom || tabsAt(activeTab.tableId ?? "").length > 1);

  async function moveTo(tableId: string, merge: boolean) {
    const tab = liveTab();
    const target = tablesById.get(tableId);
    if (!db || !tab || !target || !cashier) return;
    if (merge) {
      const other = tabsAt(tableId)[0];
      if (!other) return;
      const merged = await mergeTabs(db, tab, other, { cashierUserId: cashier.userId });
      await reloadTabs();
      enterTab(merged);
      say(t("move.merged", { name: target.name }));
    } else {
      await transferTab(db, tab, target, { cashierUserId: cashier.userId });
      await reloadTabs();
      setDialog(null);
      say(t("move.moved", { name: target.name }));
    }
    outbox.kick();
  }

  async function releaseTable() {
    const tab = liveTab();
    if (!db || !tab || !cashier || tab.cart.lines.length > 0) return;
    await closeTab(db, tab, { cashierUserId: cashier.userId }, "void");
    leaveTab();
    say(t("tab.released"));
    outbox.kick();
  }

  function pay() {
    if (!till || !shift || data?.org?.readOnly === true) return;
    if (needsApproval && approval?.key !== discountKey) {
      setDialog({ kind: "override", ask: overrideAsk });
    } else void openTender();
  }

  // The location's payment types; before the first pull a till offers the plain three.
  const tenderOptions: TenderOption[] = data?.tenderTypes.length
    ? [...data.tenderTypes]
        .sort((a, b) => a.sort - b.sort)
        .map((x) => ({ id: x.id, method: x.method, label: x.label }))
    : [
        { id: null, method: "cash", label: t("tender.cashLabel") },
        { id: null, method: "card", label: t("tender.cardLabel") },
      ];

  const actionSpan = customer ? "col-span-4" : "col-span-3";
  const itemCount = cart.lines.reduce((n, l) => n + l.qty, 0);
  const due = priced ? priced.basket.amountDue : 0;
  const payLabel =
    data?.org?.readOnly === true
      ? t("register.readOnlyPay")
      : t("register.pay", { amount: formatCents(due) });
  const readOnly = data?.org?.readOnly === true;
  const canPay = !!priced && cart.lines.length > 0 && !readOnly;

  // `valid` for the discount dialog: would the cart still price with this discount?
  const discountTarget = dialog?.kind === "discount" ? dialog.target : null;
  const withDiscount = (d: Discount | undefined): Cart =>
    discountTarget === "basket"
      ? { ...cart, discount: d }
      : {
          ...cart,
          lines: cart.lines.map((l) => (l.id === discountTarget ? { ...l, discount: d } : l)),
        };
  const discountValid = (d: Discount) => {
    if (!ctx) return false;
    try {
      priceCart(withDiscount(d), ctx);
      return true;
    } catch {
      return false;
    }
  };

  function renderDialog() {
    if (!dialog) return null;
    const close = () => {
      setDialogStatus({ text: "", n: 0 });
      setDialog(null);
    };
    // A new object each time, so identical text is announced again.
    const announce = (text: string) => setDialogStatus((s) => ({ text, n: s.n + 1 }));
    switch (dialog.kind) {
      case "variant": {
        const { product } = dialog;
        return (
          <VariantPicker
            name={product.name}
            options={(index.variantsOf.get(product.id) ?? []).map((v) => ({
              id: v.id,
              label: variantLabel(v) || product.name,
              priceCents: v.priceCents,
            }))}
            onClose={close}
            onPick={(id) => {
              const variant = index.variantsOf.get(product.id)?.find((v) => v.id === id);
              if (variant) startAdd(product, variant);
            }}
          />
        );
      }
      case "flow": {
        const { flow } = dialog;
        const [step, ...rest] = flow.queue;
        const next = (patch: Partial<Flow>) => advance({ ...flow, ...patch, queue: rest });
        if (step === "modifiers")
          return (
            <ModifierPicker
              name={flow.product.name}
              groups={index.groupsOf.get(flow.product.id) ?? []}
              onClose={close}
              onDone={(modifiers) => next({ modifiers })}
            />
          );
        if (step === "serial")
          return <SerialPrompt onClose={close} onDone={(serial) => next({ serial })} />;
        return (
          <AgeCheck
            onClose={close}
            onDone={() => {
              dispatch({ type: "ageChecked" });
              next({});
            }}
          />
        );
      }
      case "discount": {
        const line = cart.lines.find((l) => l.id === dialog.target);
        return (
          <DiscountDialog
            title={
              dialog.target === "basket"
                ? t("register.discountWhole")
                : t("register.discountFor", { name: line?.name ?? "" })
            }
            current={dialog.target === "basket" ? cart.discount : line?.discount}
            valid={discountValid}
            onClose={close}
            onApply={(d) => {
              dispatch(
                dialog.target === "basket"
                  ? { type: "basketDiscount", discount: d }
                  : { type: "lineDiscount", id: dialog.target, discount: d },
              );
              close();
            }}
          />
        );
      }
      case "customer":
        return (
          <CustomerDialog
            orgId={orgId}
            onClose={close}
            onPick={(c) => {
              setCustomer(c);
              setDialog(null);
              say(t("till.customer.picked", { name: c.name }));
            }}
          />
        );
      case "parked":
        return (
          <ParkedList
            onClose={close}
            onRecall={recall}
            items={(data?.parked ?? []).map((p) => ({
              id: p.id,
              count: p.cart.lines.reduce((n, l) => n + l.qty, 0),
              time: new Date(p.savedAt).toLocaleTimeString("en-IE", {
                hour: "2-digit",
                minute: "2-digit",
              }),
            }))}
          />
        );
      case "covers":
        return (
          <CoversDialog
            tableName={dialog.table.name}
            max={dialog.table.seats}
            onClose={close}
            onOpen={(covers) => void openTable(dialog.table, covers)}
          />
        );
      case "tabPick":
        return (
          <TabPicker
            tableName={dialog.table.name}
            items={tabsAt(dialog.table.id).map((x) => ({
              id: x.id,
              part: x.part ?? 1,
              totalCents: priceTab(x),
            }))}
            onClose={close}
            onPick={(id) => {
              const tab = tabs.find((x) => x.id === id);
              if (tab) enterTab(tab);
            }}
          />
        );
      case "split":
        return (
          <SplitDialog
            cart={cart}
            whole={{
              lineGross: priced
                ? cart.lines.map((_, i) => lineTotal(priced, priced.itemIndex[i]!))
                : [],
              serviceCents: priced?.basket.serviceChargeTotal ?? 0,
            }}
            totalCents={priced?.basket.total ?? 0}
            onClose={close}
            onSplit={(carts) => void splitInto(carts)}
            onEven={(payers) => {
              setDialog(null);
              let hint: string | undefined;
              if (priced) {
                const shares = evenShares(priced.basket.total, payers);
                hint = t("split.eachPays", {
                  amount: formatCents(shares[0]!),
                  last: formatCents(shares[shares.length - 1]!),
                });
                say(hint);
              }
              void openTender(exchangeDraft, hint);
            }}
          />
        );
      case "move": {
        const here = activeTab?.tableId;
        const all = data?.tables ?? [];
        return (
          <MoveDialog
            tableName={activeTab?.tableName ?? ""}
            free={all
              .filter((x) => tabsAt(x.id).length === 0)
              .map((x) => ({ id: x.id, label: x.name }))}
            busy={all
              .filter(
                (x) => x.id !== here && tabsAt(x.id).length === 1 && !tabsAt(x.id)[0]!.splitFrom,
              )
              .map((x) => ({ id: x.id, label: x.name }))}
            onClose={close}
            onTransfer={(id) => void moveTo(id, false)}
            onMerge={(id) => void moveTo(id, true)}
          />
        );
      }
      case "tender":
        return (
          <TenderDialog
            total={priced?.basket.total ?? 0}
            options={tenderOptions}
            tipsAllowed={!!preset?.register.tips}
            roundCash={roundCash}
            initial={draft}
            hint={dialog.hint}
            onChange={saveDraft}
            onClose={close}
            onComplete={tender}
            isSaving={isSaving}
          />
        );
      case "override":
        return (
          <OverrideDialog
            reason={
              dialog.ask.kind === "discount"
                ? t("override.discount", { percent: dialog.ask.percent })
                : dialog.ask.kind === "voidItem"
                  ? t("tab.voidReason", {
                      name:
                        cart.lines.find(
                          (l) => dialog.ask.kind === "voidItem" && l.id === dialog.ask.lineId,
                        )?.name ?? "",
                    })
                  : t("override.noSale")
            }
            staff={data?.staff ?? []}
            offline={!online}
            verify={verify(
              "override",
              dialog.ask.kind === "discount"
                ? "discount"
                : dialog.ask.kind === "voidItem"
                  ? "void_item"
                  : "no_sale",
            )}
            onClose={close}
            onApproved={async ({ userId, name, approvalId }) => {
              if (dialog.ask.kind === "discount") {
                setApproval({ userId, approvalId, key: dialog.ask.key });
                say(t("override.approved", { name }));
                void openTender();
              } else if (dialog.ask.kind === "voidItem") {
                const lineId = dialog.ask.lineId;
                close();
                await voidSentLine(lineId, { userId, approvalId });
              } else {
                close();
                await openDrawer({ userId, approvalId });
              }
            }}
          />
        );
      case "refund":
        if (!db || !till || !data?.org || !cashier) return null;
        return (
          <RefundDialog
            db={db}
            orgId={orgId}
            tillId={till.id}
            tillName={tillName}
            org={data.org}
            rates={data.taxRates}
            register={preset!.register}
            role={cashier.role}
            cashierId={cashier.userId}
            servingToken={cashier.servingToken}
            cartTotalCents={exchangeDraft ? 0 : (priced?.basket.total ?? 0)}
            staff={data.staff}
            offline={!online}
            tenderOptions={tenderOptions}
            roundCash={roundCash}
            refundLimitCents={refundLimitOf(data.org)}
            verify={(member, pin, bind) =>
              checkPin(db, member, pin, "override", { approvalFor: "refund", bind })
            }
            initialCode={dialog.code}
            onClose={close}
            onDone={(refund) => void refunded(refund)}
            onExchange={(e) => void exchanged(e)}
          />
        );
      case "refundDone":
        return (
          <RefundDoneDialog
            refund={dialog.refund}
            status={dialog.status}
            onPrint={async () =>
              setDialog({
                ...dialog,
                // A reprint never opens the drawer: that needs a manager (see openDrawer).
                status: await printRefund(dialog.refund, false),
              })
            }
            onNewSale={() => {
              // Back to the till as it was: a sale in progress is not cleared by a refund.
              close();
              focusCart();
            }}
          />
        );
      case "shiftMenu":
        if (!shift || !data?.org) return null;
        return (
          <ShiftMenuDialog
            shift={shift}
            time={new Intl.DateTimeFormat("en-IE", {
              timeZone: data.org.timezone,
              hour: "2-digit",
              minute: "2-digit",
              hourCycle: "h23",
            }).format(new Date(shift.openedAt))}
            onClose={close}
            onCash={(movement) => setDialog({ kind: "cashMove", movement })}
            onReport={async () =>
              db &&
              setDialog({ kind: "xReport", summary: await summariseShift(db, shift), status: "" })
            }
            onCloseShift={async () =>
              db && setDialog({ kind: "closeShift", summary: await summariseShift(db, shift) })
            }
          />
        );
      case "cashMove":
        return (
          <CashMoveDialog
            movement={dialog.movement}
            onClose={() => setDialog({ kind: "shiftMenu" })}
            onSave={(amount, note) => void saveCashMove(dialog.movement, amount, note)}
          />
        );
      case "xReport": {
        const { summary } = dialog;
        return (
          <XReportDialog
            summary={summary}
            status={dialog.status}
            onClose={close}
            onPrint={async () => {
              if (!shift) return;
              const status = await printReport("X", shift, summary);
              setDialog({ kind: "xReport", summary, status });
            }}
          />
        );
      }
      case "closeShift":
        return (
          <CloseShiftDialog
            summary={dialog.summary}
            onClose={() => setDialog({ kind: "shiftMenu" })}
            onConfirm={(counted) => void closeShiftNow(counted)}
          />
        );
      case "shiftClosed": {
        const { closed } = dialog;
        return (
          <ShiftClosedDialog
            closed={closed}
            status={dialog.status}
            onDone={close}
            onPrint={async () => {
              const status = await printReport("Z", closed, closed.summary, {
                closedAt: closed.closedAt,
                countedCents: closed.countedCents,
                overShortCents: closed.overShortCents,
              });
              setDialog({ kind: "shiftClosed", closed, status });
            }}
          />
        );
      }
      case "printer": {
        const station = dialog.station;
        return (
          <PrinterDialog
            value={station ? (stationSetup.printers[station] ?? printer) : printer}
            status={dialogStatus.text}
            onClose={
              station
                ? () => {
                    setDialogStatus({ text: "", n: 0 });
                    setDialog({ kind: "stations" });
                  }
                : close
            }
            onSave={async (p) => {
              if (station) {
                const next = {
                  ...stationSetup,
                  printers: { ...stationSetup.printers, [station]: p },
                };
                setStationSetup(next);
                if (db) await saveStations(db, next);
                setDialogStatus({ text: "", n: 0 });
                setDialog({ kind: "stations" });
                return;
              }
              if (db) await savePrinter(db, p);
              setPrinter(p);
              close();
            }}
            onTest={async (p) => {
              const lines = ["Tillflow", "Test print", "EUR \u20ac"];
              // The receipt printer's test shows the logo as receipts will; a station's does not.
              const logo = dialog.station ? undefined : data?.logo;
              if ((await printLines(p, lines, false, logo)) === "printed")
                announce(t("register.printed"));
              else {
                setPrintJob((j) => ({ n: (j?.n ?? 0) + 1, lines }));
                announce(t("register.printFallback"));
              }
            }}
          />
        );
      }
      case "stations":
        return (
          <StationsDialog
            value={stationSetup}
            categories={data?.categories ?? []}
            onChange={async (next) => {
              // On screen first: a second change made while this one is saving builds on it.
              setStationSetup(next);
              if (db) await saveStations(db, next);
            }}
            onSetUp={(station) => setDialog({ kind: "printer", station })}
            onClose={close}
          />
        );
      case "allergens": {
        const items = (data?.variants ?? []).flatMap((v) => {
          const allergens = allergensOf(v.attributes);
          const p = index.products.get(v.productId);
          return p && allergens.length
            ? [{ id: v.id, name: [p.name, variantLabel(v)].filter(Boolean).join(" – "), allergens }]
            : [];
        });
        return (
          <AllergenListDialog
            items={items}
            status={dialogStatus.text}
            onClose={close}
            onPrint={async () => {
              if (!data?.org) return;
              const now = new Date();
              const header = headerAt(now.toISOString());
              const business = businessOf(header, header.vatRegistered);
              const lines = [
                ...businessLines(business, printer.cols),
                ...allergenListLines(
                  items,
                  printer.cols,
                  t("register.allergensTitle").toUpperCase(),
                  allergenName,
                ),
              ];
              if ((await printLines(printer, lines, false, data.logo)) === "printed")
                announce(t("register.printed"));
              else {
                const list = (
                  <AllergenDocument
                    business={business}
                    logo={data.logo}
                    date={formatShopDateTime(now, header.timezone)}
                    items={[...items]
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((i) => ({
                        name: i.name,
                        allergens: i.allergens.map(allergenName).join(", "),
                      }))}
                  />
                );
                setPrintJob((j) => ({ n: (j?.n ?? 0) + 1, lines, document: list }));
                announce(t("register.printFallback"));
              }
            }}
          />
        );
      }
      case "done": {
        const { sale } = dialog;
        const change = ctx
          ? settleTenders(
              priceSale(sale).basket.total,
              sale.tenders.map((x) => ({
                method: x.method,
                amount: x.amountCents,
                tip: x.tipCents,
              })),
              { roundCash: sale.roundCash ?? true },
            ).change
          : 0;
        return (
          <DoneDialog
            warning={sale.id === tableOpenSaleId ? t("register.tableNotClosed") : undefined}
            change={change}
            status={dialog.status}
            invoiceIssued={!!sale.invoice}
            onNewSale={newSale}
            onPrint={() => again(dialog, () => print(sale, { asInvoice: !!sale.invoice }))}
            onTickets={
              preset?.register.kitchenTickets && !tablePlan
                ? () => again(dialog, () => printTickets(sale))
                : undefined
            }
            onEmail={() => setDialog({ kind: "email", sale, status: "", sending: false })}
            onInvoice={() => setDialog({ kind: "invoice", sale })}
            onGift={
              preset?.receipt.giftReceipt
                ? () => again(dialog, () => print(sale, { gift: true }))
                : undefined
            }
          />
        );
      }
      case "email": {
        const { sale } = dialog;
        return (
          <EmailDialog
            status={dialog.status}
            sending={dialog.sending}
            onClose={() => setDialog({ kind: "done", sale, status: "" })}
            onSend={async (to) => {
              if (!ctx) return;
              if (!navigator.onLine)
                return setDialog({ ...dialog, status: t("register.emailOffline") });
              setDialog({ ...dialog, sending: true, status: "" });
              let ok = false;
              try {
                const r = await emailReceipt(orgId, {
                  lines: sale.cart.lines.map((l) => ({
                    variantId: l.variantId,
                    qty: l.qty,
                    modifierIds: l.modifiers.map((m) => m.id),
                    serial: l.serial,
                    discount: l.discount,
                  })),
                  basketDiscount: sale.cart.discount,
                  mode: sale.cart.mode ?? "eat_in",
                  serviceChargeBp: sale.cart.serviceBp ?? 0,
                  serviceChargeCents: sale.cart.serviceCents,
                  expectedDueCents: settleTenders(
                    priceSale(sale).basket.total,
                    sale.tenders.map((x) => ({
                      method: x.method,
                      amount: x.amountCents,
                      tip: x.tipCents,
                    })),
                    { roundCash: sale.roundCash ?? true },
                  ).amountDue,
                  roundCash: sale.roundCash ?? true,
                  tenders: sale.tenders.map(toWireTender),
                  receiptSeq: sale.receiptSeq,
                  registerName: tillName(sale.registerId),
                  completedAt: sale.completedAt,
                  to,
                  invoice: sale.invoice,
                });
                ok = r.ok;
              } catch {
                ok = false; // offline, or the server could not be reached
              }
              if (ok) setDialog({ kind: "done", sale, status: t("register.emailSent") });
              else
                setDialog({
                  kind: "email",
                  sale,
                  sending: false,
                  status: t("register.emailFailed"),
                });
            }}
          />
        );
      }
      case "invoice": {
        const { sale } = dialog;
        return (
          <InvoiceDialog
            shopHasVat={!!data?.org?.vatNumber && headerAt(sale.completedAt).vatRegistered}
            initial={sale.invoice}
            onClose={() => setDialog({ kind: "done", sale, status: "" })}
            onDone={async (invoice: InvoiceInput) => {
              if (db) await setInvoice(db, sale.id, invoice);
              const issued = { ...sale, invoice };
              setDialog({
                kind: "done",
                sale: issued,
                status: await print(issued, { asInvoice: true }),
              });
            }}
          />
        );
      }
    }
  }

  const parkedCount = data?.parked.length ?? 0;

  if (sync.unpaired) {
    return (
      <main className="surface-solid bg-background text-foreground flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-heading font-semibold">{t("register.unpairedTitle")}</h1>
        <p className="max-w-md">{t("register.unpairedBody")}</p>
        <Link href="/register/pair" className={buttonVariants({ size: "touch" })}>
          {t("register.unpairedAction")}
        </Link>
      </main>
    );
  }
  if (!cashier) {
    return (
      <LockScreen
        staff={data?.staff ?? []}
        ready={!!data?.org}
        offline={!online}
        verify={verify("unlock")}
        onUnlock={(c) => {
          setApproval(null);
          setCashier(c);
          say(t("lock.serving", { name: c.name }));
          focusCart();
        }}
      />
    );
  }

  return (
    <IdleWarningContext.Provider value={{ warning: idleWarning, stay }}>
      {dialog === null && !(shift === undefined && till) && (
        <IdleNotice className="fixed top-2 left-1/2 w-[min(36rem,calc(100%-1rem))] -translate-x-1/2" />
      )}
      <RegisterLayout
        header={
          <>
            <div className="mr-auto min-w-0">
              <h1 className="text-heading leading-tight font-semibold">{t("register.title")}</h1>
              <p className="text-muted-foreground max-w-40 truncate text-sm">{cashier.name}</p>
            </div>
            <Button size="tool" variant="outline" onClick={() => setCashier(null)}>
              <LockIcon aria-hidden /> {t("lock.lockTill")}
              <span className="sr-only"> ({t("lock.serving", { name: cashier.name })})</span>
            </Button>
            <Button
              size="tool"
              variant="outline"
              onClick={() => setDialog({ kind: "override", ask: { kind: "noSale" } })}
            >
              <ArchiveIcon aria-hidden /> {t("register.openDrawer")}
            </Button>
            <Button
              size="tool"
              variant="outline"
              aria-disabled={!shift}
              onClick={() =>
                shift ? setDialog({ kind: "shiftMenu" }) : say(t("shift.needOpenShift"))
              }
            >
              <ClockIcon aria-hidden /> {t("shift.button")}
            </Button>
            <Button
              size="tool"
              variant="outline"
              aria-disabled={!till || !data?.org || !preset || !shift}
              onClick={() =>
                till && data?.org && preset && shift
                  ? setDialog({ kind: "refund" })
                  : say(t("shift.needOpenShift"))
              }
            >
              <RotateCcwIcon aria-hidden /> {t("register.refund")}
            </Button>
            <Button size="tool" variant="outline" onClick={() => setDialog({ kind: "printer" })}>
              <PrinterIcon aria-hidden /> {t("register.printer")}:{" "}
              {t(`register.printer.${printer.type}`)}
            </Button>
            {preset?.register.kitchenTickets && (
              <Button size="tool" variant="outline" onClick={() => setDialog({ kind: "stations" })}>
                <ChefHatIcon aria-hidden /> {t("register.stations")}
              </Button>
            )}
            {preset?.receipt.allergens && (
              <Button
                size="tool"
                variant="outline"
                onClick={() => setDialog({ kind: "allergens" })}
              >
                <WheatIcon aria-hidden /> {t("register.allergens")}
              </Button>
            )}
            <SyncStatusPill state={outbox.pill} waiting={outbox.waiting} />
          </>
        }
        tiles={
          <>
            {/* One live region that is always on the page, so notices that appear are announced. */}
            <div role="status" className="flex flex-col gap-2 empty:-mb-4">
              {outbox.staleHours !== null && (
                <p className="border-warning bg-warning text-warning-foreground flex items-center gap-2 rounded-lg border-2 p-3 text-sm font-semibold">
                  <TriangleAlertIcon aria-hidden className="size-5 shrink-0" />
                  {t("register.staleWarning", { count: outbox.waiting, hours: outbox.staleHours })}
                </p>
              )}
              {exchangeDraft && (
                <div className="border-solid-border bg-paper flex flex-wrap items-center gap-2 rounded-lg border-2 p-3 text-sm font-semibold">
                  <RotateCcwIcon aria-hidden className="size-5 shrink-0" />
                  <span className="flex-1">
                    {t("refund.exchangeDone", { amount: formatCents(exchangeDraft.creditCents) })}
                    {priced && priced.basket.total < exchangeDraft.creditCents && (
                      <span className="block">{t("refund.exchangeTooSmall")}</span>
                    )}
                  </span>
                  <Button size="touch" variant="outline" onClick={() => void cancelExchange()}>
                    {t("refund.exchangeCancel")}
                  </Button>
                </div>
              )}
              {readOnly && (
                <p
                  id="read-only-notice"
                  className="border-warning bg-warning text-warning-foreground flex items-center gap-2 rounded-lg border-2 p-3 text-sm font-semibold"
                >
                  <TriangleAlertIcon aria-hidden className="size-5 shrink-0" />
                  {t("register.readOnlyNotice")}
                </p>
              )}
              {outbox.signedOut && (
                <p className="border-solid-border bg-paper flex items-center gap-2 rounded-lg border-2 p-3 text-sm font-semibold">
                  <TriangleAlertIcon aria-hidden className="size-5 shrink-0" />
                  {t("register.signedOutNotice")}
                </p>
              )}
              {outbox.rejected > 0 && (
                <p className="border-solid-border bg-paper flex items-center gap-2 rounded-lg border-2 p-3 text-sm font-semibold">
                  <TriangleAlertIcon aria-hidden className="size-5 shrink-0" />
                  {t("register.rejectedNotice", { count: outbox.rejected })}
                </p>
              )}
            </div>
            {showMap ? (
              <TableMap
                floors={data?.floors ?? []}
                tables={data?.tables ?? []}
                tabs={tabs}
                onTable={tapTable}
                onQuickSale={() => {
                  setQuick(true);
                  focusCart();
                }}
              />
            ) : (
              <>
                {activeTab && (
                  <SeatCourse
                    seat={seat}
                    covers={activeTab.covers}
                    course={course}
                    onSeat={(n) => {
                      setSeat(n);
                      say(t("tab.seatValue", { n }));
                    }}
                    onCourse={setCourse}
                  />
                )}
                <div className="relative">
                  <SearchIcon
                    aria-hidden
                    className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2"
                  />
                  <Input
                    id="register-search"
                    type="search"
                    aria-label={t("register.search")}
                    placeholder={t("register.search")}
                    autoComplete="off"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="h-12 pl-10 text-base md:text-base"
                  />
                </div>
                <LiveStatus
                  className="sr-only"
                  delayMs={500}
                  text={
                    data?.org && (query.trim() || categoryId)
                      ? tiles.length === 0
                        ? t("register.noProducts")
                        : t("register.resultCount", { count: tiles.length })
                      : ""
                  }
                />
                {!data ? (
                  <p>{t("register.loading")}</p>
                ) : !data.org ? (
                  <p role="status">
                    {sync.failed ? t("register.noCatalogue") : t("register.loading")}
                  </p>
                ) : (
                  <>
                    <div
                      role="group"
                      aria-label={t("register.categories")}
                      className="flex flex-wrap gap-2"
                    >
                      <Button
                        size="touch"
                        variant={categoryId === null ? "default" : "outline"}
                        aria-pressed={categoryId === null}
                        onClick={() => setCategoryId(null)}
                      >
                        {categoryId === null && <CheckIcon aria-hidden />}
                        {t("register.all")}
                      </Button>
                      {[...data.categories]
                        .sort((a, b) => a.sort - b.sort)
                        .map((c) => (
                          <Button
                            key={c.id}
                            size="touch"
                            variant={categoryId === c.id ? "default" : "outline"}
                            aria-pressed={categoryId === c.id}
                            onClick={() => setCategoryId(c.id)}
                          >
                            {categoryId === c.id && <CheckIcon aria-hidden />}
                            {c.name}
                          </Button>
                        ))}
                    </div>
                    {tiles.length === 0 ? (
                      <div className="flex flex-col items-start gap-3">
                        <p>{t("register.noProducts")}</p>
                        {(query.trim() !== "" || categoryId !== null) && (
                          <Button
                            size="touch"
                            variant="outline"
                            onClick={() => {
                              setQuery("");
                              setCategoryId(null);
                              // This button goes away with the empty result.
                              document.getElementById("register-search")?.focus();
                            }}
                          >
                            {t("register.showAll")}
                          </Button>
                        )}
                      </div>
                    ) : (
                      <ul
                        aria-label={t("register.products")}
                        className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4"
                      >
                        {tiles.map((p) => {
                          const vs = index.variantsOf.get(p.id) ?? [];
                          const prices = vs.map((v) => v.priceCents);
                          const low = prices.length ? Math.min(...prices) : null;
                          return (
                            <li key={p.id}>
                              <button
                                type="button"
                                onClick={() => tapProduct(p)}
                                className="till-key flex min-h-24 w-full flex-col items-start justify-between rounded-xl p-3 text-left"
                              >
                                <span className="font-display leading-tight font-semibold">
                                  {p.name}
                                </span>
                                {preset?.receipt.allergens && (
                                  <AllergenBadge
                                    codes={[
                                      ...new Set(vs.flatMap((v) => allergensOf(v.attributes))),
                                    ]}
                                  />
                                )}
                                {low !== null && (
                                  <span className="font-mono text-sm tabular-nums">
                                    {vs.length > 1
                                      ? t("register.from", { price: formatCents(low) })
                                      : formatCents(low)}
                                  </span>
                                )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </>
                )}
              </>
            )}
          </>
        }
        cart={
          <>
            <p role="status" className="sr-only">
              {priced &&
                t("register.status", { count: itemCount, total: formatCents(priced.basket.total) })}
            </p>
            {/* The message sits beside the heading, so it never pushes the lines down. */}
            <div className="mb-2 flex min-h-9 shrink-0 items-center justify-between gap-3">
              <div className={activeTab ? "min-w-28 flex-1" : "shrink-0"}>
                <h2
                  id="register-cart-heading"
                  tabIndex={-1}
                  className={cn(
                    "scroll-mt-4 font-semibold outline-offset-4",
                    activeTab ? "text-muted-foreground text-sm" : "text-lg",
                  )}
                >
                  {t("register.cart")}
                </h2>
                {activeTab && (
                  <p className="leading-tight font-semibold break-words">
                    {activeTab.part
                      ? t("tables.onTablePart", { name: activeTab.tableName, part: activeTab.part })
                      : t("tables.onTable", {
                          name: activeTab.tableName,
                          covers: activeTab.covers,
                        })}
                  </p>
                )}
              </div>
              <p
                role="status"
                className={
                  message.text
                    ? "border-solid-border bg-paper min-w-0 rounded-lg border px-2 py-1 text-sm font-medium break-words"
                    : "sr-only"
                }
              >
                {/* A new node each time, so the same message twice is read out twice. */}
                <span key={message.n}>{message.text}</span>
              </p>
            </div>
            {/* A table's actions stay put; only the lines below them scroll. */}
            {activeTab && (
              <div className="mb-3 grid shrink-0 grid-cols-3 gap-2 sm:grid-cols-6">
                <Button
                  size="tool"
                  className="min-w-12 px-0.5"
                  variant="outline"
                  onClick={() => void sendCourse(false)}
                >
                  <SendIcon aria-hidden /> {t("tab.send")}
                </Button>
                <Button
                  size="tool"
                  className="min-w-12 px-0.5"
                  variant="outline"
                  aria-label={t("tab.fireNext")}
                  onClick={() => void sendCourse(true)}
                >
                  <FlameIcon aria-hidden /> {t("tab.fireNextShort")}
                </Button>
                {/* Nothing ordered yet: there is no bill, but the table can be let go. */}
                {cart.lines.length === 0 ? (
                  <Button
                    size="tool"
                    className="min-w-12 px-0.5"
                    variant={confirmRelease ? "default" : "outline"}
                    onClick={() => {
                      if (confirmRelease) void releaseTable();
                      else {
                        setConfirmRelease(true);
                        say(t("tab.releaseConfirm", { name: activeTab.tableName }));
                      }
                    }}
                  >
                    <DoorOpenIcon aria-hidden />
                    {confirmRelease ? t("tab.releaseYes") : t("tab.release")}
                  </Button>
                ) : (
                  <Button
                    size="tool"
                    className="min-w-12 px-0.5"
                    variant="outline"
                    onClick={() => void billTab()}
                  >
                    <ReceiptTextIcon aria-hidden /> {t("tab.bill")}
                  </Button>
                )}
                <Button
                  size="tool"
                  className="min-w-12 px-0.5"
                  variant="outline"
                  aria-disabled={splitLocked}
                  onClick={() =>
                    splitLocked ? say(t("move.splitBlocked")) : setDialog({ kind: "move" })
                  }
                >
                  <ArrowLeftRightIcon aria-hidden /> {t("tab.move")}
                </Button>
                {/* A table eats in unless told otherwise, so one on/off button is enough here. */}
                <Button
                  size="tool"
                  className="min-w-12 px-0.5"
                  variant={cart.mode === "take_away" ? "default" : "outline"}
                  aria-pressed={cart.mode === "take_away"}
                  onClick={() =>
                    dispatch({
                      type: "mode",
                      mode: cart.mode === "take_away" ? "eat_in" : "take_away",
                    })
                  }
                >
                  {cart.mode === "take_away" ? (
                    <CheckIcon aria-hidden />
                  ) : (
                    <ShoppingBagIcon aria-hidden />
                  )}
                  {t("register.takeAway")}
                </Button>
                <Button
                  size="tool"
                  className="min-w-12 px-0.5"
                  variant="outline"
                  onClick={leaveTab}
                >
                  <LayoutGridIcon aria-hidden />
                  {t("tables.backToTables")}
                </Button>
              </div>
            )}
            <div ref={linesBox} className="flex-1 overflow-y-auto lg:min-h-28">
              {showMap && (
                <p className="text-muted-foreground mb-3 text-sm">{t("tables.pickTable")}</p>
              )}
              {tablePlan && quick && !activeTab && (
                <Button
                  size="touch"
                  variant="outline"
                  className="mb-3"
                  aria-disabled={cart.lines.length > 0}
                  onClick={() => {
                    if (cart.lines.length > 0) return say(t("register.cartNotEmpty"));
                    setQuick(false);
                    focusCart();
                  }}
                >
                  {t("tables.backToTables")}
                </Button>
              )}
              {preset?.register.eatInToggle && !activeTab && (
                <div
                  role="group"
                  aria-label={t("register.serviceMode")}
                  className="mb-3 grid grid-cols-2 gap-2"
                >
                  {(["eat_in", "take_away"] as const).map((m) => {
                    const on = (cart.mode ?? "eat_in") === m;
                    return (
                      <Button
                        key={m}
                        size="touch"
                        variant={on ? "default" : "outline"}
                        aria-pressed={on}
                        onClick={() => dispatch({ type: "mode", mode: m })}
                      >
                        {on && <CheckIcon aria-hidden />}
                        {t(m === "eat_in" ? "register.eatIn" : "register.takeAway")}
                      </Button>
                    );
                  })}
                </div>
              )}
              {preset?.register.orderName && (
                <div className="mb-3 grid grid-cols-[auto_1fr] items-center gap-x-3 text-sm">
                  <label htmlFor="order-name" className="max-w-24 leading-tight font-medium">
                    {t("register.orderName")}
                  </label>
                  <Input
                    id="order-name"
                    className="h-12"
                    maxLength={ORDER_NAME_MAX}
                    autoComplete="off"
                    aria-describedby="order-name-hint"
                    value={cart.orderName ?? ""}
                    onChange={(e) => dispatch({ type: "orderName", name: e.target.value })}
                  />
                  <span id="order-name-hint" className="sr-only">
                    {t("register.orderNameHint")}
                  </span>
                </div>
              )}
              <div>
                {cart.lines.length === 0 ? (
                  <p className="text-muted-foreground">{t("register.cartEmpty")}</p>
                ) : (
                  <ul className="bg-paper receipt-edge border-input rounded-t-xl border border-b-0 font-mono">
                    {cart.lines.map((l, i) => {
                      const info = (l.modifiers.length > 0 ||
                        l.serial ||
                        l.discount ||
                        activeTab) && (
                        <p className="text-muted-foreground text-xs">
                          {[
                            activeTab
                              ? t("tab.lineInfo", { seat: l.seat ?? 1, course: l.course ?? 1 })
                              : "",
                            l.sentAt
                              ? t("tab.sent")
                              : activeTab && (l.course ?? 1) > Math.max(1, activeTab.firedCourse)
                                ? t("tab.held")
                                : "",
                            ...l.modifiers.map((m) => m.name),
                            l.serial ? `${t("register.serialTitle")}: ${l.serial}` : "",
                            l.discount ? t("register.line.discounted") : "",
                            l.qty > 1 ? `${l.qty} × ${formatCents(unitWithModifiers(l))}` : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      );
                      return (
                        <li
                          key={l.id}
                          data-line={l.id}
                          className="border-border flex flex-col border-dashed px-3 py-2 not-last:border-b-2"
                        >
                          <div className="flex items-baseline gap-2">
                            <span className="font-medium">{l.name}</span>
                            <span
                              aria-hidden
                              className="border-muted-foreground/60 flex-1 border-b-2 border-dotted"
                            />
                            <span className="font-semibold tabular-nums">
                              {priced ? formatCents(lineTotal(priced, priced.itemIndex[i]!)) : ""}
                            </span>
                          </div>
                          {!l.sentAt && info}
                          <AllergenBadge codes={l.allergens ?? []} />
                          <div className="flex items-center gap-2">
                            {l.sentAt ? (
                              // Already with the kitchen: no quantity to change, only Void. The freed
                              // space takes the details, so a sent line is one row shorter.
                              <div className="min-w-0 flex-1">{info}</div>
                            ) : (
                              <>
                                <Button
                                  size="icon-touch"
                                  variant="outline"
                                  aria-label={t("register.decrease", { name: l.name })}
                                  onClick={() => {
                                    dispatch({ type: "qty", id: l.id, delta: -1 });
                                    // Taking the last one removes the line, and this button with it.
                                    if (l.qty === 1) {
                                      say(t("register.removed", { name: l.name }));
                                      focusCart();
                                    }
                                  }}
                                >
                                  <MinusIcon aria-hidden />
                                </Button>
                                <span className="min-w-8 text-center text-lg font-semibold tabular-nums">
                                  <span aria-hidden>{l.qty}</span>
                                  <span className="sr-only">
                                    {t("register.qty", { name: l.name })} {l.qty}
                                  </span>
                                </span>
                                <Button
                                  size="icon-touch"
                                  variant="outline"
                                  aria-label={t("register.increase", { name: l.name })}
                                  onClick={() => {
                                    dispatch({ type: "qty", id: l.id, delta: 1 });
                                  }}
                                >
                                  <PlusIcon aria-hidden />
                                </Button>
                              </>
                            )}
                            <Button
                              size="icon-touch"
                              variant="outline"
                              className="ml-auto"
                              aria-label={t("register.discountLine", { name: l.name })}
                              onClick={() => setDialog({ kind: "discount", target: l.id })}
                            >
                              <PercentIcon aria-hidden />
                            </Button>
                            {l.sentAt ? (
                              <Button
                                size="touch"
                                variant="outline"
                                aria-label={t("tab.voidLine", { name: l.name })}
                                onClick={() =>
                                  setDialog({
                                    kind: "override",
                                    ask: { kind: "voidItem", lineId: l.id },
                                  })
                                }
                              >
                                <Trash2Icon aria-hidden /> {t("tab.void")}
                              </Button>
                            ) : (
                              <Button
                                size="icon-touch"
                                variant="ghost"
                                aria-label={t("register.remove", { name: l.name })}
                                onClick={() => {
                                  dispatch({ type: "remove", id: l.id });
                                  say(t("register.removed", { name: l.name }));
                                  focusCart();
                                }}
                              >
                                <Trash2Icon aria-hidden />
                              </Button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
            <div className="mt-3 flex shrink-0 flex-col gap-3">
              {pricing === "error" && (
                <p role="alert" className="text-destructive text-sm">
                  {t("register.noCatalogue")}
                </p>
              )}
              <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">
                {(vatShown ? priced?.basket.vatByRate : undefined)?.map((r) => (
                  <div key={r.rateBp} className="text-muted-foreground flex gap-2">
                    <dt>
                      {t("register.vatIncluded")} {ratePercent(r.rateBp)}
                    </dt>
                    <dd>{formatCents(r.vat)}</dd>
                  </div>
                ))}
                {priced && priced.basket.serviceChargeTotal > 0 && (
                  <div className="text-muted-foreground flex gap-2">
                    <dt>{t("tab.serviceCharge", { percent: ratePercent(cart.serviceBp ?? 0) })}</dt>
                    <dd>{formatCents(priced.basket.serviceChargeTotal)}</dd>
                  </div>
                )}
                {priced && priced.basket.nonVatTotal !== 0 && (
                  <div className="text-muted-foreground flex gap-2">
                    <dt>{t("register.deposit")}</dt>
                    <dd>{formatCents(priced.basket.nonVatTotal)}</dd>
                  </div>
                )}
                <div className="border-solid-border flex w-full items-baseline justify-between border-t-2 pt-2">
                  <dt className="text-heading font-display font-semibold">{t("register.total")}</dt>
                  <dd className="font-display text-amount font-semibold">{formatCents(due)}</dd>
                </div>
              </dl>
              {/* One row of actions; with a customer on the sale their name gets a row of its own.
                  Same parent both ways, so the Customer button keeps its focus. */}
              <div className="grid grid-cols-12 gap-2">
                <Button
                  size="tool"
                  variant="outline"
                  className={actionSpan}
                  disabled={cart.lines.length === 0}
                  onClick={park}
                >
                  <PauseIcon aria-hidden /> {t("register.park")}
                </Button>
                <Button
                  size="tool"
                  variant="outline"
                  className={actionSpan}
                  onClick={() => setDialog({ kind: "parked" })}
                >
                  <HistoryIcon aria-hidden />
                  {parkedCount > 0
                    ? t("register.recallCount", { count: parkedCount })
                    : t("register.recall")}
                </Button>
                <Button
                  size="tool"
                  variant="outline"
                  className={actionSpan}
                  disabled={cart.lines.length === 0}
                  onClick={() => setDialog({ kind: "discount", target: "basket" })}
                >
                  <PercentIcon aria-hidden /> {t("register.discount")}
                </Button>
                <Button
                  size="tool"
                  variant="outline"
                  className={
                    customer
                      ? "col-span-9 min-h-12 min-w-0 flex-row justify-start px-3"
                      : "col-span-3"
                  }
                  ref={customerButton}
                  aria-haspopup="dialog"
                  title={customer ? customer.name : undefined}
                  onClick={() => setDialog({ kind: "customer" })}
                >
                  <UserRoundIcon aria-hidden />
                  <span className="max-w-full truncate">
                    {customer
                      ? t("till.customer.buttonNamed", { name: customer.name })
                      : t("till.customer.button")}
                  </span>
                </Button>
                {customer ? (
                  <Button
                    size="tool"
                    variant="outline"
                    className="col-span-3 min-h-12"
                    onClick={() => {
                      setCustomer(null);
                      say(t("till.customer.cleared"));
                      customerButton.current?.focus(); // the Remove button is about to unmount
                    }}
                  >
                    {t("till.customer.remove")}
                  </Button>
                ) : null}
              </div>
              <Button
                size="pay"
                className="hidden lg:inline-flex"
                disabled={!canPay && !readOnly}
                aria-disabled={readOnly || undefined}
                aria-describedby={readOnly ? "read-only-notice" : undefined}
                onClick={pay}
              >
                {payLabel}
              </Button>
            </div>
          </>
        }
        bar={
          <>
            {/* The cart, with its message, may be off screen here: repeat it where the eye is
                (drawn by CSS, so the text itself is on the page once). */}
            {message.text && (
              <p
                aria-hidden
                data-message={message.text}
                className="w-full text-sm font-medium break-words before:content-[attr(data-message)]"
              />
            )}
            {/* Below 1024 px the lines are under the products: this jumps to them. */}
            <Button size="touch" variant="outline" className="shrink-0" onClick={focusCart}>
              {t("register.viewSale", { count: itemCount })}
            </Button>
            <Button
              size="pay"
              className="min-w-0 flex-1 basis-32 px-3"
              disabled={!canPay && !readOnly}
              aria-disabled={readOnly || undefined}
              aria-describedby={readOnly ? "read-only-notice" : undefined}
              onClick={pay}
            >
              {payLabel}
            </Button>
          </>
        }
      />
      {renderDialog()}
      {shift === undefined && dialog === null && !!till && (
        <OpenShiftDialog onOpen={(f) => void openShiftNow(f)} onLock={() => setCashier(null)} />
      )}
      <PrintArea job={printJob} cols={printer.cols} />
    </IdleWarningContext.Provider>
  );
}
