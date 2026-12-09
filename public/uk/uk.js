// StarkGen UK: data and engine. Prices come from Octopus Energy's open API and
// NESO's carbon intensity API, through our small cached pass-through at /uk/api/.
// Great Britain uses the same clock as Ireland, so the Irish time helpers apply.
import { localDay, hhmm, longDay, slotIndex, esc, store } from "../ie/power.js";
export { localDay, hhmm, longDay, slotIndex, esc, store };

const API = "/uk/api/octo/v1";
const json = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Couldn't load prices (error ${r.status}). Try again in a minute.`);
  return r.json();
};
export const pence = (v) => `${v.toFixed(1)}p`;
export const pounds = (v) => "£" + Math.round(Math.abs(v)).toLocaleString("en-GB");

let cfgCache = null;
export const loadConfig = () => (cfgCache ||= json(new URL("./plans.json", import.meta.url)));

// ---- region -------------------------------------------------------------------
export function savedRegion() { const r = store.get("uk-region"); return /^[A-P]$/.test(r || "") ? r : null; }
export async function regionFromPostcode(pc) {
  const clean = String(pc || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.length < 5) throw new Error("Enter your full postcode, for example SW1A 1AA.");
  const d = await json(`${API}/industry/grid-supply-points/?postcode=${encodeURIComponent(clean)}`);
  const g = d.results && d.results[0] && d.results[0].group_id;
  if (!g) throw new Error("We couldn't find that postcode. Check it and try again.");
  const region = g.replace("_", "");
  store.set("uk-region", region);
  store.set("uk-outward", clean.slice(0, -3)); // first half only, for the carbon forecast
  return region;
}

// Small "Your area" bar with a postcode form. Calls onRegion(region) when known.
export async function mountRegionBar(el, onRegion) {
  const cfg = await loadConfig();
  const show = (region) => {
    el.innerHTML = `<p class="uk-area">Your area: <b>${esc(cfg.regions[region])}</b> <button type="button" class="linkish">Change</button></p>`;
    el.querySelector("button").addEventListener("click", ask);
  };
  const ask = () => {
    el.innerHTML = `<form class="uk-pc" novalidate>
        <label for="uk-pc">Your postcode, to show prices for your area</label>
        <div class="uk-pc-row"><input id="uk-pc" name="pc" autocomplete="postal-code" inputmode="text" placeholder="e.g. SW1A 1AA"><button class="btn btn-primary" type="submit">Show prices</button></div>
        <p class="hint">We only keep your area on this device, never your postcode.</p>
        <p class="uk-pc-err" aria-live="polite"></p>
      </form>`;
    const f = el.querySelector("form");
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = f.querySelector(".uk-pc-err");
      err.textContent = "Finding your area…";
      try { const r = await regionFromPostcode(f.elements.pc.value); show(r); onRegion(r); }
      catch (x) { err.textContent = x.message; }
    });
  };
  const r = savedRegion();
  if (r) { show(r); onRegion(r); } else ask();
}

// ---- Octopus products ------------------------------------------------------------
let productsCache = null;
async function products() {
  return (productsCache ||= json(`${API}/products/?brand=OCTOPUS_ENERGY&is_business=false&page_size=100`).then((d) => d.results));
}
async function findProduct(displayName) {
  const list = (await products()).filter((p) => p.direction === "IMPORT" && !p.is_prepay && p.display_name === displayName);
  list.sort((a, b) => b.available_from.localeCompare(a.available_from));
  if (!list[0]) throw new Error(`${displayName} isn't available right now.`);
  return list[0].code;
}
async function tariffFor(code, region) {
  const d = await json(`${API}/products/${code}/`);
  for (const k of ["single_register_electricity_tariffs", "four_rate_ev_electricity_tariffs"]) {
    const byPay = d[k] && d[k]["_" + region];
    const t = byPay && (byPay.direct_debit_monthly || byPay.varying || Object.values(byPay)[0]);
    if (t) return { code, tariff: t.code, t, name: d.display_name };
  }
  throw new Error(`No tariff for this area on ${code}.`);
}
// All pages of a rates endpoint between two times, fetched side by side.
async function rates(code, tariff, kind, from, to) {
  const base = `${API}/products/${code}/electricity-tariffs/${tariff}/${kind}/?page_size=1500&period_from=${from}&period_to=${to}`;
  const first = await json(base);
  const pages = Math.ceil(first.count / 1500);
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, k) => json(`${base}&page=${k + 2}`)));
  return [first, ...rest].flatMap((p) => p.results).filter((r) => r.payment_method !== "NON_DIRECT_DEBIT");
}
const at = (segments, t) => { // value of the segment covering time t
  for (const s of segments) if (new Date(s.valid_from) <= t && (!s.valid_to || new Date(s.valid_to) > t)) return s.value_exc_vat;
  return null;
};

// Today and tomorrow on Agile, plus the standard variable rate for comparison (light: for the Today page).
export async function agileRecent(region) {
  const now = new Date();
  const from = new Date(startOfLocalDay(now).getTime() - 3600e3).toISOString().slice(0, 16) + ":00Z";
  const to = new Date(now.getTime() + 2 * 864e5).toISOString().slice(0, 13) + ":00:00Z";
  const code = await findProduct("Agile Octopus");
  const t = await tariffFor(code, region);
  const r = (await rates(code, t.tariff, "standard-unit-rates", from, to))
    .map((x) => ({ t: new Date(x.valid_from), end: new Date(x.valid_to), p: x.value_exc_vat })).sort((a, b) => a.t - b.t);
  let svt = null;
  try {
    const fc = await findProduct("Flexible Octopus"), ft = await tariffFor(fc, region);
    const seg = await rates(fc, ft.tariff, "standard-unit-rates", from, to);
    svt = at(seg, now);
  } catch {}
  return { rates: r, standing: t.t.standing_charge_exc_vat, svt };
}

// ---- everything for one region ------------------------------------------------------
const cacheByRegion = new Map();
export function loadRegion(region) {
  if (!cacheByRegion.has(region)) cacheByRegion.set(region, build(region));
  return cacheByRegion.get(region);
}

async function build(region) {
  const cfg = await loadConfig();
  const now = new Date();
  const from = `${cfg.history_from}T00:00:00Z`;
  const to = new Date(now.getTime() + 2 * 864e5).toISOString().slice(0, 13) + ":00:00Z";
  const recentFrom = new Date(now.getTime() - 3 * 864e5).toISOString().slice(0, 10) + "T00:00:00Z";

  // Agile: the half-hourly history that drives everything.
  const agileCode = await findProduct("Agile Octopus");
  const agile = await tariffFor(agileCode, region);
  const agileRates = await rates(agileCode, agile.tariff, "standard-unit-rates", from, to);
  const days = groupDays(agileRates);

  const tariffs = [];
  tariffs.push({ id: "agile-octopus", supplier: "Octopus Energy", name: "Agile Octopus", kind: "agile",
    standing: agile.t.standing_charge_exc_vat, unitsFor: (d) => d.slots.map((s) => s.p) });

  const jobs = cfg.octopus.filter((o) => o.kind !== "agile").map(async (o) => {
    try {
      const code = await findProduct(o.match);
      const t = await tariffFor(code, region);
      const base = { id: o.id, supplier: "Octopus Energy", name: o.name, needs: o.needs, standing: t.t.standing_charge_exc_vat };
      if (o.kind === "history") {
        const seg = await rates(code, t.tariff, "standard-unit-rates", from, to);
        const sc = await rates(code, t.tariff, "standing-charges", from, to);
        const flat = (d) => at(seg, d.mid) ?? seg[0].value_exc_vat;
        return { ...base, standingFor: (d) => at(sc, d.mid) ?? base.standing, unitsFor: (d) => d.slots.map(() => flat(d)) };
      }
      if (o.kind === "flat") {
        return { ...base, unitsFor: (d) => d.slots.map(() => t.t.standard_unit_rate_exc_vat) };
      }
      if (o.kind === "iog") {
        const [a, b] = o.window.map(toSlot);
        const night = t.t.night_unit_rate_exc_vat, day = t.t.day_unit_rate_exc_vat;
        return { ...base, evRate: night, unitsFor: (d) => d.slots.map((s) => inWindow(s.i, a, b) ? night : day) };
      }
      // profile: today's pattern of half-hour rates (Go, Cosy), applied to every day
      const seg = await rates(code, t.tariff, "standard-unit-rates", recentFrom, to);
      const ref = startOfLocalDay(new Date(now.getTime() - 864e5));
      const prof = Array.from({ length: 48 }, (_, i) => at(seg, new Date(ref.getTime() + i * 30 * 60e3 + 15 * 60e3)));
      const fill = prof.find((v) => v != null) ?? t.t.standard_unit_rate_exc_vat;
      return { ...base, unitsFor: (d) => d.slots.map((s) => prof[s.i] ?? fill) };
    } catch { return null; }
  });
  for (const t of await Promise.all(jobs)) if (t) tariffs.push(t);

  // Other suppliers' EV tariffs: national rates, published with 5% VAT.
  const ex = 1 + cfg.others_vat_included;
  for (const o of cfg.others) {
    tariffs.push({ id: o.id, supplier: o.supplier, name: o.name, needs: o.needs, note: o.note, national: true,
      standing: o.standing / ex, evRate: o.off / ex,
      unitsFor: (d) => d.slots.map((s) => (inWindowAt(s, o) ? o.off : o.peak) / ex) });
  }
  return { region, days, tariffs, cfg, agileRates };
}

const toSlot = (hm) => { const [h, m] = hm.split(":").map(Number); return h * 2 + (m >= 30 ? 1 : 0); };
const inWindow = (i, a, b) => (a < b ? i >= a && i < b : i >= a || i < b);
function inWindowAt(s, o) {
  const [a, b] = o.window.map(toSlot);
  if (!o.gmt) return inWindow(s.i, a, b);
  const t = new Date(s.t); const i = t.getUTCHours() * 2 + (t.getUTCMinutes() >= 30 ? 1 : 0);
  return inWindow(i, a, b);
}
function startOfLocalDay(t) {
  const day = localDay(t);
  let x = new Date(`${day}T00:00:00Z`);
  for (let k = 0; k < 3 && localDay(x) !== day; k++) x = new Date(x.getTime() - 3600e3);
  while (localDay(new Date(x.getTime() - 1800e3)) === day) x = new Date(x.getTime() - 1800e3);
  return x;
}

function groupDays(agileRates) {
  const map = new Map();
  for (const r of agileRates) {
    const t = new Date(r.valid_from);
    const d = localDay(t);
    if (!map.has(d)) map.set(d, { day: d, month: Number(d.slice(5, 7)) - 1, slots: [] });
    map.get(d).slots.push({ t: t.getTime(), i: slotIndex(t), p: r.value_exc_vat });
  }
  const days = [...map.values()].filter((d) => d.slots.length >= 40);
  for (const d of days) { d.slots.sort((a, b) => a.t - b.t); d.mid = new Date(d.slots[Math.floor(d.slots.length / 2)].t); d.first = new Date(d.slots[0].t); }
  days.sort((a, b) => a.day.localeCompare(b.day));
  return days;
}

// ---- household costing (same model as Ireland) --------------------------------------------------
const RAW = [12,11,10,10,10,10,10,11,12,13,14,16,20,25,30,32,29,24,20,18,17,17,17,18,19,19,18,18,18,19,21,24,28,33,39,42,41,38,35,32,28,25,22,19,17,15,14,13];
const PROFILE = RAW.map((v) => v / RAW.reduce((a, b) => a + b, 0));
const HP_MONTH = [1.9, 1.7, 1.4, 1.0, 0.6, 0.35, 0.3, 0.3, 0.45, 0.9, 1.4, 1.7];
const SHIFT_SLOTS = 6, EV_SLOTS = 4;
export const isCarWindow = (i) => i >= 44 || i < 16; // 22:00 to 08:00
export const avgCheapest = (list, n) => {
  const s = [...list].sort((a, b) => a - b).slice(0, Math.min(n, list.length));
  return s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0;
};

// h = { kwh, evUse, hpUse, shift, meter (Map ms->kWh) | null }
export function householdDays(h, days) {
  if (h.meter) {
    return days.map((d) => {
      const use = d.slots.map((s) => h.meter.get(s.t));
      if (use.filter((u) => u !== undefined).length < 40) return null;
      return { d, fixed: use.map((u) => u || 0), ev: 0 };
    }).filter(Boolean);
  }
  const hpMean = days.reduce((s, d) => s + HP_MONTH[d.month], 0) / days.length;
  const home = Math.max(h.kwh - h.evUse - h.hpUse, 0) / 365;
  return days.map((d) => {
    const wsum = d.slots.reduce((s, x) => s + PROFILE[x.i], 0);
    const hp = (h.hpUse / 365) * (HP_MONTH[d.month] / hpMean);
    return { d, fixed: d.slots.map((s) => home * PROFILE[s.i] / wsum + hp / d.slots.length), ev: h.evUse / 365 };
  });
}

// Yearly cost in £ (VAT added at cfg.vat). EV charging uses the tariff's EV rate if it has one.
export function yearly(tariff, hdays, h, cfg) {
  const vat = 1 + cfg.vat;
  let cost = 0, used = 0, standing = 0;
  const months = new Map();
  for (const x of hdays) {
    const unit = tariff.unitsFor(x.d);
    const total = x.fixed.reduce((a, b) => a + b, 0);
    let c = 0;
    x.fixed.forEach((u, k) => { c += u * (1 - h.shift) * unit[k]; });
    c += total * h.shift * avgCheapest(unit, SHIFT_SLOTS);
    if (x.ev) c += x.ev * (tariff.evRate ?? avgCheapest(unit.filter((_, k) => isCarWindow(x.d.slots[k].i)), EV_SLOTS));
    const sc = tariff.standingFor ? tariff.standingFor(x.d) : tariff.standing;
    cost += c; standing += sc; used += total + x.ev;
    const key = x.d.day.slice(0, 7), m = months.get(key) || { c: 0, n: 0 };
    m.c += (c + sc) / 100 * vat; m.n++; months.set(key, m);
  }
  const scale = 365 / hdays.length;
  return { total: (cost + standing) / 100 * vat * scale, energy: cost / 100 * vat * scale, kwh: used * scale,
    avgRate: used ? cost / used * vat : 0, months };
}

// Your own plan: flat rate or day/night with a night window, in pence incl. VAT as on the bill.
export function ownTariff(v) {
  const [a, b] = [toSlot(v.nightFrom || "00:00"), toSlot(v.nightTo || "07:00")];
  return { id: "yours", name: "What you pay now", standing: v.standing, own: true,
    unitsFor: (d) => d.slots.map((s) => (v.cur === "flat" ? v.rate : inWindow(s.i, a, b) ? v.night : v.day)) };
}

// ---- usage file ----------------------------------------------------------------------
// Octopus dashboard export: "Consumption (kWh), Estimated Cost Inc. Tax (p), Standing Charge Inc. Tax (p), Start, End"
// Also accepts any CSV with a start time column and a kWh column.
export function parseUsageCSV(text) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error("That file is empty.");
  const head = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const iv = head.findIndex((h) => h.includes("consumption") || h === "kwh" || h.includes("(kwh)"));
  const it = head.findIndex((h) => h === "start" || h.startsWith("start") || h.includes("timestamp") || h.includes("interval start") || h === "date");
  if (iv < 0 || it < 0) throw new Error("We need a file with a start time and a kWh column, like the half-hourly export from your Octopus account.");
  const out = new Map();
  for (let n = 1; n < lines.length; n++) {
    const cells = lines[n].split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    const v = Number(cells[iv]); const t = Date.parse(cells[it]);
    if (!isFinite(v) || isNaN(t)) continue;
    out.set(t - (t % 1800e3), (out.get(t - (t % 1800e3)) || 0) + Math.max(v, 0));
  }
  if (out.size < 48 * 7) throw new Error("We need at least a week of half-hourly readings.");
  return out;
}

// ---- carbon -----------------------------------------------------------------------------
export async function carbonForecast() {
  const outward = store.get("uk-outward");
  const from = new Date().toISOString().slice(0, 16) + "Z";
  const url = outward ? `/uk/api/carbon/regional/intensity/${from}/fw48h/postcode/${encodeURIComponent(outward)}` : `/uk/api/carbon/intensity/${from}/fw48h`;
  const d = await json(url);
  const rows = outward ? (d.data && d.data.data) || [] : d.data || [];
  return rows.map((r) => ({ t: new Date(r.from), g: r.intensity && (r.intensity.forecast ?? r.intensity.actual) })).filter((r) => r.g != null);
}
