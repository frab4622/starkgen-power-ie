// Supplier page: the price on this plan right now and its cheapest hours ahead.
import { loadPrices, loadSuppliers, pay, endOf, hhmm, localDay, cents, cheapestWindow } from "./power.js";

export async function mountPlanLive(id) {
  const now$ = document.getElementById("plan-now"), best$ = document.getElementById("plan-best");
  try {
    const plan = (await loadSuppliers()).find((s) => s.slug === id);
    const now = new Date();
    const prices = (await loadPrices(new Date(now - 3600e3), new Date(now.getTime() + 48 * 3600e3)))
      .map((p) => ({ ...p, c: pay(p.c, plan, p.t) }));
    const current = prices.find((p) => p.t <= now && endOf(p) > now);
    if (!current) throw new Error();
    now$.innerHTML = `${cents(current.c)}<small>per kWh incl. VAT, ${hhmm(current.t)} to ${hhmm(endOf(current))}</small>`;
    const ahead = prices.filter((p) => endOf(p) > now);
    const w = cheapestWindow(ahead, 6);
    if (w) {
      const a = ahead[w.i], b = ahead[w.i + 5];
      best$.textContent = `Cheapest 3 hours ahead: ${hhmm(a.t)} to ${hhmm(endOf(b))}${localDay(a.t) === localDay(now) ? " today" : " tomorrow"}.`;
    }
  } catch {
    now$.textContent = "Prices couldn't load right now.";
    best$.textContent = "";
  }
}
