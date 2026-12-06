// StarkGen Power (Ireland): shared helpers for /ie pages
import { CONFIG } from "../config.js";

export const TZ = "Europe/Dublin";

// ---- data -------------------------------------------------------------
export async function q(path) {
  const key = CONFIG.SUPABASE_ANON_KEY;
  const headers = { apikey: key };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${CONFIG.SUPABASE_URL}/rest/v1/${path}`, { headers });
  if (!res.ok) throw new Error(`Couldn't load prices (error ${res.status})`);
  return res.json();
}

// Prices between two Dates, as [{ t: Date, c: cent/kWh ex VAT }], paged past the 1,000-row limit.
export async function loadPrices(from, to) {
  const out = [];
  for (let offset = 0; offset < 10000; offset += 1000) {
    const rows = await q(`ie_prices?select=start_utc,minutes,price_eur_mwh&start_utc=gte.${from.toISOString()}&start_utc=lt.${to.toISOString()}&order=start_utc&limit=1000&offset=${offset}`);
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out.map(r => ({ t: new Date(r.start_utc), min: r.minutes || 30, c: Number(r.price_eur_mwh) / 10 }));
}

// Dynamic plans (base rates, standing charges, sources) live in plans.json.
let plansCache = null;
export async function loadPlans() {
  if (!plansCache) {
    plansCache = fetch(new URL("./plans.json", import.meta.url)).then(r => {
      if (!r.ok) throw new Error("Couldn't load plans");
      return r.json();
    });
  }
  return plansCache;
}
// Plans with published base rates, in the shape the Today page uses.
export async function loadSuppliers() {
  try {
    const data = await loadPlans();
    return data.plans.filter(p => p.base_ex_vat).map(p => ({ ...p, slug: p.id, name: p.supplier, plan_name: p.plan, vat: data.vat, cap: data.cap_c_kwh }));
  } catch { return []; }
}

// ---- time -------------------------------------------------------------
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const longFmt = new Intl.DateTimeFormat("en-IE", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
export const localDay = (d) => dayFmt.format(d);
export const hhmm = (d) => timeFmt.format(d);
export const longDay = (d) => longFmt.format(d);
export const endOf = (p) => new Date(p.t.getTime() + p.min * 60000);
export const slotIndex = (d) => { const [h, m] = hhmm(d).split(":").map(Number); return h * 2 + (m >= 30 ? 1 : 0); };

// ---- money ------------------------------------------------------------
// Time band of a moment, Irish time: night 23:00-08:00, peak 17:00-19:00, day otherwise.
export function band(t) {
  const h = Number(hhmm(t).slice(0, 2));
  return h >= 23 || h < 8 ? "night" : h >= 17 && h < 19 ? "peak" : "day";
}
// Dynamic part of the price: market price, never below 0, capped (CRU cap, 50c ex VAT).
export const dynamicPart = (c, cap = 50) => Math.min(Math.max(c, 0), cap);
// Price you pay per kWh in cent at time t. Without a plan: the market part only (ex VAT).
export function pay(c, plan, t) {
  if (!plan) return c;
  return (dynamicPart(c, plan.cap) + plan.base_ex_vat[band(t)]) * (1 + plan.vat);
}
export const cents = (v) => `${v.toFixed(1)}c`;
export const euro = (v) => (Math.abs(v) < 1 ? `${Math.round(v * 100)}c` : `€${v.toFixed(2)}`);

// Three-way split of a day's prices into cheap / normal / pricey.
export function tiers(values) {
  const s = [...values].sort((a, b) => a - b);
  const lo = s[Math.floor(s.length / 3)], hi = s[Math.floor((s.length * 2) / 3)];
  return (v) => (v <= lo ? "cheap" : v >= hi ? "pricey" : "normal");
}

// Cheapest block of `n` consecutive slots in a list. Returns { i, avg } or null.
export function cheapestWindow(list, n, value = (p) => p.c) {
  if (list.length < n) return null;
  let best = null, sum = 0;
  for (let i = 0; i < list.length; i++) {
    sum += value(list[i]);
    if (i >= n) sum -= value(list[i - n]);
    if (i >= n - 1) {
      // only count truly consecutive slots
      const gap = list[i].t - list[i - n + 1].t;
      if (gap === (n - 1) * list[i].min * 60000 && (!best || sum < best.sum)) best = { i: i - n + 1, sum };
    }
  }
  return best && { i: best.i, avg: best.sum / n };
}

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

export function setYear() {
  document.querySelectorAll("[data-year]").forEach(el => (el.textContent = new Date().getFullYear()));
}
