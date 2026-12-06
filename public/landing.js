import { loadPrices, localDay, hhmm, endOf, cents, tiers, cheapestWindow } from "./ie/power.js";

const $ = (s) => document.querySelector(s);

(async () => {
  try {
    const now = new Date();
    const prices = await loadPrices(new Date(now - 26 * 3600e3), new Date(now.getTime() + 50 * 3600e3));
    const current = prices.find(p => p.t <= now && endOf(p) > now);
    if (!current) throw new Error("no current price");
    const today = localDay(now);
    const tierOf = tiers(prices.filter(p => localDay(p.t) === today).map(p => p.c));
    const word = { cheap: "cheap", normal: "average", pricey: "expensive" }[tierOf(current.c)];
    $("#live-price").innerHTML = `${cents(current.c)}<small>/kWh, ${word} for today</small>`;
    const ahead = prices.filter(p => endOf(p) > now);
    const w = cheapestWindow(ahead, 6);
    if (w) {
      const a = ahead[w.i], b = ahead[w.i + 5];
      $("#live-note").textContent = `Cheapest 3 hours: ${hhmm(a.t)} to ${hhmm(endOf(b))}${localDay(a.t) === today ? " today" : " tomorrow"}. Market price, before VAT and supplier charges.`;
    } else {
      $("#live-note").textContent = "Market price, before VAT and supplier charges.";
    }
  } catch {
    $("#live-price").textContent = "Today's prices";
    $("#live-note").textContent = "Half-hourly prices and the cheapest times to switch on.";
  }
})();
