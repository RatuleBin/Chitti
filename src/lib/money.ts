// Chitti keeps money as free text ("$850/mo", "1200 BDT") so nothing is ever blocked on a format.
// These helpers read the numbers back out for the reports page without changing how clients are stored.

const SYMBOLS = ["$", "€", "£", "৳", "₹", "¥"] as const;

export type ParsedMoney = {
  amount: number;
  symbol: string;
  monthly: boolean;
};

/** Pull the first number out of a free-text amount. Returns null when there is no usable figure. */
export function parseMoney(raw?: string | null): ParsedMoney | null {
  if (!raw) return null;
  const text = String(raw).toLowerCase().replace(/,/g, "").replace(/\s+/g, " ").trim();
  const match = text.match(/(\d+(?:\.\d+)?)\s*(k|m)?/);
  if (!match) return null;
  let amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = match[2];
  if (unit === "k") amount *= 1000;
  else if (unit === "m") amount *= 1_000_000;
  const symbol = SYMBOLS.find((s) => String(raw).includes(s)) ?? "";
  const monthly = /\/\s*mo|per month|monthly|a month|pcm|each month/.test(text);
  return { amount: Math.round(amount), symbol, monthly };
}

export function formatMoney(amount: number, symbol = ""): string {
  const rounded = Math.round(amount);
  return `${symbol}${rounded.toLocaleString("en-US")}`;
}

export type MoneyClient = {
  active: boolean;
  status: string;
  retainerAmount?: string | null;
  invoiceStatus?: string | null;
  invoiceAmount?: string | null;
  invoiceDueDate?: string | null;
};

export type MoneySummary = {
  /** Recurring revenue from retainer figures marked per month. */
  mrr: number;
  mrrClients: number;
  /** Retainers typed as a one-off (no "/mo") — counted separately, never mixed into MRR. */
  oneOffRetainers: number;
  /** Invoices still owed (pending or overdue). */
  openInvoiced: number;
  openInvoices: number;
  overdueAmount: number;
  overdueInvoices: number;
  /** Symbol to show next to totals, when every parsed figure agreed on one. */
  symbol: string;
  /** Counts of rows whose amount could not be read, so the numbers are never silently wrong. */
  retainerUnreadable: number;
  invoiceUnreadable: number;
};

export function summarizeMoney(clients: MoneyClient[], today: string): MoneySummary {
  let mrr = 0;
  let mrrClients = 0;
  let oneOffRetainers = 0;
  let openInvoiced = 0;
  let openInvoices = 0;
  let overdueAmount = 0;
  let overdueInvoices = 0;
  let retainerUnreadable = 0;
  let invoiceUnreadable = 0;
  const symbols = new Set<string>();

  for (const c of clients) {
    if (!c.active) continue;

    const retainer = parseMoney(c.retainerAmount);
    if (retainer) {
      symbols.add(retainer.symbol);
      if (retainer.monthly) {
        mrr += retainer.amount;
        mrrClients += 1;
      } else {
        oneOffRetainers += 1;
      }
    } else if (c.retainerAmount && c.retainerAmount.trim()) {
      retainerUnreadable += 1;
    }

    const owed = c.invoiceStatus === "pending" || c.invoiceStatus === "overdue";
    if (!owed) continue;
    const invoice = parseMoney(c.invoiceAmount);
    if (invoice) {
      symbols.add(invoice.symbol);
      openInvoiced += invoice.amount;
      openInvoices += 1;
      const late = c.invoiceStatus === "overdue" || (c.invoiceDueDate ? c.invoiceDueDate < today : false);
      if (late) {
        overdueAmount += invoice.amount;
        overdueInvoices += 1;
      }
    } else {
      invoiceUnreadable += 1;
      openInvoices += 1;
    }
  }

  const symbol = symbols.size === 1 ? [...symbols][0] : "";
  return {
    mrr,
    mrrClients,
    oneOffRetainers,
    openInvoiced,
    openInvoices,
    overdueAmount,
    overdueInvoices,
    symbol,
    retainerUnreadable,
    invoiceUnreadable,
  };
}

export type MoneyTotal = { symbol: string; amount: number; count: number };

/**
 * Totals never add different currencies together. Each symbol gets its own line,
 * largest first, so "$250" and "৳12,000" stay two honest numbers instead of one
 * meaningless one. Rows whose amount cannot be read are reported, not hidden.
 */
export function totalsBySymbol(amounts: Array<string | null | undefined>): { totals: MoneyTotal[]; unreadable: number } {
  const by = new Map<string, MoneyTotal>();
  let unreadable = 0;
  for (const raw of amounts) {
    const text = (raw ?? "").trim();
    if (!text) continue;
    const parsed = parseMoney(text);
    if (!parsed) {
      unreadable += 1;
      continue;
    }
    const entry = by.get(parsed.symbol) ?? { symbol: parsed.symbol, amount: 0, count: 0 };
    entry.amount += parsed.amount;
    entry.count += 1;
    by.set(parsed.symbol, entry);
  }
  return { totals: [...by.values()].sort((a, b) => b.amount - a.amount), unreadable };
}
