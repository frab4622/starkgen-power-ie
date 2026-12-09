// "Would a dynamic tariff save you money, and which one?"
// Runs a household's year through real half-hourly Irish day-ahead prices for
// every dynamic plan with published rates, and compares with what they pay now.
// Usage comes from a typical profile, or from the household's own ESB Networks
// smart meter file (read in the browser, never uploaded).
import { CONFIG } from "../config.js";
import { loadPlans, localDay, longDay, slotIndex, band, dynamicPart, esc, store } from "./power.js";

const $ = (s, root = document) => root.querySelector(s);
const eur = (v) => "€" + Math.round(Math.abs(v)).toLocaleString("en-IE");
const HISTORY_DAYS = 366;
const MIN_DAY_SLOTS = 40; // skip days with missing data

// When a typical Irish home uses electricity (48 half-hours from midnight, sums to 1).
const RAW = [12,11,10,10,10,10,10,11,12,13,14,16,20,25,30,32,29,24,20,18,17,17,17,18,19,19,18,18,18,19,21,24,28,33,39,42,41,38,35,32,28,25,22,19,17,15,14,13];
const PROFILE = RAW.map((v) => v / RAW.reduce((a, b) => a + b, 0));
// Heat pump: mostly winter (Jan..Dec, average 1), spread evenly across the day.
const HP_MONTH = [1.9, 1.7, 1.4, 1.0, 0.6, 0.35, 0.3, 0.3, 0.45, 0.9, 1.4, 1.7];
const EV_SLOTS = 4;      // a typical night's top-up: 2 hours on a 7 kW charger
const SHIFT_SLOTS = 6;   // moved use goes into the day's cheapest 3 hours
const BATTERY_SHIFT = 0.3;
const isNight = (i) => i >= 46 || i < 16;          // 23:00 to 08:00
const isCarWindow = (i) => i >= 44 || i < 16;      // 22:00 to 08:00

const DEFAULTS = { kwh: 4200, area: "urban", ev: false, evKwh: 2500, hp: false, hpKwh: 4000, battery: false, flex: 15,
  cur: "flat", rate: 42.4, day: 48.49, night: 35.8, peak: 59.03, standing: 262 };

let shared = null;       // { days, plans } once loaded
let meter = null;        // Map start-ms -> kWh, from the household's file

// ---- shared data (also used by the EV calculator and supplier pages) ------
export async function loadYear() {
  if (!shared) shared = Promise.all([loadHistory(), loadPlans()]).then(([prices, plans]) => {
    const days = groupByDay(prices);
    if (!days.length) throw new Error("Prices are still loading into our database. Check back in an hour.");
    return { days, plans };
  });
  return shared;
}

async function loadHistory() {
  const to = new Date();
  const from = new Date(to.getTime() - HISTORY_DAYS * 864e5);
  const key = CONFIG.SUPABASE_ANON_KEY;
  const headers = { apikey: key };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  const base = `${CONFIG.SUPABASE_URL}/rest/v1/ie_prices?select=start_utc,price_eur_mwh&start_utc=gte.${from.toISOString()}&start_utc=lt.${to.toISOString()}&order=start_utc&limit=1000`;
  const pages = await Promise.all(Array.from({ length: 19 }, (_, k) =>
    fetch(`${base}&offset=${k * 1000}`, { headers }).then((r) => {
      if (!r.ok) throw new Error(`Couldn't load prices (error ${r.status})`);
      return r.json();
    })));
  return pages.flat().map((r) => ({ t: new Date(r.start_utc), c: Number(r.price_eur_mwh) / 10 }));
}

function groupByDay(prices) {
  const map = new Map();
  for (const p of prices) {
    const d = localDay(p.t);
    if (!map.has(d)) map.set(d, { day: d, month: Number(d.slice(5, 7)) - 1, first: p.t, slots: [] });
    map.get(d).slots.push({ t: p.t.getTime(), i: slotIndex(p.t), c: p.c, band: band(p.t) });
  }
  return [...map.values()].filter((d) => d.slots.length >= MIN_DAY_SLOTS);
}

// Unit price (c/kWh incl. VAT) for every half hour of a day, on a dynamic plan.
export function dynamicUnits(day, plan, plans) {
  const vat = 1 + plans.vat;
  return day.slots.map((s) => (dynamicPart(s.c, plans.cap_c_kwh) + plan.base_ex_vat[s.band]) * vat);
}
export const avgCheapest = (list, n) => {
  const s = [...list].sort((a, b) => a - b).slice(0, Math.min(n, list.length));
  return s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0;
};
export const psoYear = (plans) => plans.pso_ex_vat_month * 12 * (1 + plans.vat);

// ---- ESB Networks HDF file -------------------------------------------------
// Columns: MPRN, Meter Serial Number, Read Value, Read Type, Read Date and End Time
// e.g. 100012XYZ,33831590,0.006000,Active Import Interval (kW),07-06-2024 01:00
export function parseHDF(text) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error("That file is empty.");
  const head = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const col = (name) => head.findIndex((h) => h.startsWith(name));
  const iv = col("read value"), it = col("read type"), id = col("read date");
  if (iv < 0 || it < 0 || id < 0) throw new Error("That doesn't look like an ESB Networks smart meter file. Download the 30-minute data file (HDF) from your ESB Networks account.");
  const out = new Map();
  let exportRows = 0;
  for (let n = 1; n < lines.length; n++) {
    const cells = lines[n].split(",");
    const type = (cells[it] || "").toLowerCase();
    if (!type.includes("interval")) continue;
    if (type.includes("export")) { if (Number(cells[iv]) > 0) exportRows++; continue; }
    if (!type.includes("import")) continue;
    const v = Number(cells[iv]);
    const m = /^(\d{2})[-/](\d{2})[-/](\d{4})\s+(\d{2}):(\d{2})/.exec((cells[id] || "").trim());
    if (!m || !isFinite(v)) continue;
    const end = dublinToUTC(+m[3], +m[2], +m[1], +m[4], +m[5]);
    const kwh = type.includes("kwh") ? v : v / 2; // kW averaged over 30 minutes -> kWh
    out.set(end - 30 * 60e3, Math.max(kwh, 0));
  }
  if (out.size < 48 * 7) throw new Error("We need at least a week of 30-minute readings. Download the 30-minute data file (HDF), not daily totals.");
  return { readings: out, exportRows };
}

// Irish wall-clock time to a UTC timestamp.
function dublinToUTC(y, mo, d, h, mi) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Dublin", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(guess)).reduce((o, p) => (o[p.type] = p.value, o), {});
  const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return guess - (asLocal - guess);
}

// ---- model -----------------------------------------------------------------
function readForm(form) {
  const n = (name) => Number(form.elements[name].value);
  const v = {
    kwh: n("kwh"), area: form.elements.area.value || "urban",
    ev: form.elements.ev.checked, evKwh: n("evKwh"),
    hp: form.elements.hp.checked, hpKwh: n("hpKwh"),
    battery: form.elements.battery.checked, flex: n("flex"),
    cur: form.elements.cur.value || "flat", rate: n("rate"), day: n("day"), night: n("night"), peak: n("peak"),
    standing: n("standing"),
  };
  v.evUse = v.ev ? Math.max(v.evKwh, 0) : 0;
  v.hpUse = v.hp ? Math.max(v.hpKwh, 0) : 0;
  v.homeUse = v.kwh - v.evUse - v.hpUse;
  v.shift = Math.min(v.flex / 100 + (v.battery ? BATTERY_SHIFT : 0), 0.8);
  return v;
}

// The current plan's unit price for one half hour (incl. VAT).
function currentUnit(v, s) {
  if (v.cur === "flat") return v.rate;
  if (isNight(s.i)) return v.night;
  if (v.cur === "smart" && s.i >= 34 && s.i < 38) return v.peak; // 17:00 to 19:00
  return v.day;
}

// The days we can price, with this household's use in each half hour.
function householdDays(v, days) {
  if (meter) {
    return days.map((d) => {
      const use = d.slots.map((s) => meter.get(s.t));
      if (use.filter((u) => u !== undefined).length < MIN_DAY_SLOTS) return null;
      return { d, fixed: use.map((u) => u || 0), ev: 0 };
    }).filter(Boolean);
  }
  const hpMean = days.reduce((s, d) => s + HP_MONTH[d.month], 0) / days.length;
  return days.map((d) => {
    const wsum = d.slots.reduce((s, x) => s + PROFILE[x.i], 0);
    const home = v.homeUse / 365, hp = (v.hpUse / 365) * (HP_MONTH[d.month] / hpMean);
    return { d, fixed: d.slots.map((s) => home * PROFILE[s.i] / wsum + hp / d.slots.length), ev: v.evUse / 365 };
  });
}

// Energy cost (€ a year) for a set of household days, given unit prices per day.
function energyCost(hdays, v, unitsFor) {
  let cost = 0, used = 0;
  for (const h of hdays) {
    const unit = unitsFor(h.d);
    const total = h.fixed.reduce((a, b) => a + b, 0);
    const moved = total * v.shift;
    h.fixed.forEach((u, k) => { cost += u * (1 - v.shift) * unit[k]; });
    cost += moved * avgCheapest(unit, SHIFT_SLOTS);
    if (h.ev) cost += h.ev * avgCheapest(unit.filter((_, k) => isCarWindow(h.d.slots[k].i)), EV_SLOTS);
    used += total + h.ev;
  }
  const scale = 365 / hdays.length;
  return { energy: (cost / 100) * scale, kwh: used * scale, avgRate: used ? cost / used : 0 };
}

function compute(v, { days, plans }) {
  const hdays = householdDays(v, days);
  if (!hdays.length) return null;
  const pso = psoYear(plans);
  const now = energyCost(hdays, v, (d) => d.slots.map((s) => currentUnit(v, s)));
  now.total = now.energy + (v.standing || 0) + pso;
  const ranked = plans.plans.filter((p) => p.base_ex_vat && p.standing_ex_vat).map((p) => {
    const r = energyCost(hdays, v, (d) => dynamicUnits(d, p, plans));
    const standing = p.standing_ex_vat[v.area] * (1 + plans.vat) + (p.service_ex_vat_day || 0) * (1 + plans.vat) * 365;
    // month-by-month difference, to show the range
    const months = new Map();
    for (const h of hdays) {
      const key = h.d.day.slice(0, 7);
      const one = [h];
      const a = energyCost(one, v, (d) => dynamicUnits(d, p, plans)).energy / 365;
      const b = energyCost(one, v, (d) => d.slots.map((s) => currentUnit(v, s))).energy / 365;
      const m = months.get(key) || { diff: 0, n: 0 };
      m.diff += b - a; m.n++; months.set(key, m);
    }
    const dailyFixed = (standing - (v.standing || 0)) / 365;
    const monthly = [...months.entries()].filter(([, m]) => m.n >= 20).map(([k, m]) => ({ k, save: (m.diff - dailyFixed * m.n) / m.n * 30.4 }));
    return { p, ...r, standing, total: r.energy + standing + pso, monthly };
  }).sort((a, b) => a.total - b.total);
  return { hdays, now, ranked, pso };
}

// ---- view --------------------------------------------------------------------
export async function mountCompare(root, opts = {}) {
  root.innerHTML = template();
  const form = $("form", root), out = $(".cmp-result", root);
  restore(form);
  syncVisibility(form);
  const rerender = () => { syncVisibility(form); save(form); render(form, out, opts); };
  form.addEventListener("input", (e) => { if (e.target.type !== "file") rerender(); });
  form.addEventListener("submit", (e) => e.preventDefault());
  setupMeter(form, rerender);
  try { await loadYear(); }
  catch (err) {
    out.innerHTML = `<p class="fine">${esc(err.message || "Prices couldn't load. Try again in a minute.")}</p>`;
    return;
  }
  render(form, out, opts);
}

function setupMeter(form, rerender) {
  const input = form.elements.hdf, box = $(".meter", form);
  const status = $(".meter-status", box);
  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    status.textContent = "Reading your file…";
    try {
      const { readings, exportRows } = parseHDF(await file.text());
      meter = readings;
      const times = [...readings.keys()].sort((a, b) => a - b);
      const total = [...readings.values()].reduce((a, b) => a + b, 0);
      const spanDays = Math.max(1, Math.round((times.at(-1) - times[0]) / 864e5));
      box.classList.add("has-file");
      status.innerHTML = `<b>Using your smart meter data:</b> ${esc(longDay(new Date(times[0])))} to ${esc(longDay(new Date(times.at(-1))))}, about ${Math.round(total / spanDays * 365).toLocaleString("en-IE")} kWh a year.${exportRows ? " Solar export readings are left out." : ""} <button type="button" class="linkish meter-clear">Use a typical home instead</button>`;
      $(".meter-clear", box).addEventListener("click", () => {
        meter = null; input.value = ""; box.classList.remove("has-file");
        status.textContent = ""; rerender();
      });
    } catch (err) {
      meter = null; box.classList.remove("has-file");
      status.innerHTML = `<span class="meter-err">${esc(err.message)}</span>`;
    }
    rerender();
  });
}

async function render(form, out, opts) {
  let data;
  try { data = await loadYear(); } catch { return; }
  const v = readForm(form);
  const rateOk = v.cur === "flat" ? v.rate > 0 : v.day > 0 && v.night > 0 && (v.cur !== "smart" || v.peak > 0);
  if ((!meter && !(v.kwh >= 300)) || !rateOk) {
    out.innerHTML = `<p class="cmp-wait">Enter how much electricity you use a year and your unit rates to see your answer.</p>`;
    return;
  }
  if (!meter && v.homeUse < 300) {
    out.innerHTML = `<p class="cmp-wait">Your car and heat pump add up to more than your total yearly use. The total should include them.</p>`;
    return;
  }
  const r = compute(v, data);
  if (!r) {
    out.innerHTML = `<p class="cmp-wait">Your smart meter file doesn't overlap with the prices we have (the last 12 months). Download a more recent file.</p>`;
    return;
  }
  const { now, ranked, hdays, pso } = r, plans = data.plans;
  const best = ranked[0], diff = now.total - best.total;
  const name = (p) => `${esc(p.supplier)} ${esc(p.plan)}`;
  const link = (p) => `<a href="${opts.base || ""}plans/${esc(p.id)}.html">${name(p)}</a>`;

  let verdict, cls;
  if (diff >= 25) { cls = "save"; verdict = `Yes. ${name(best.p)} would save you about ${eur(diff)} a year.`; }
  else if (diff > -25) { cls = "even"; verdict = `Not really. The best dynamic plan, ${name(best.p)}, comes out about the same as what you pay now.`; }
  else { cls = "lose"; verdict = `No. Your current plan is cheaper than every dynamic plan, by at least ${eur(diff)} a year.`; }

  const months = best.monthly;
  let range = "";
  if (months.length >= 3) {
    const hi = months.reduce((a, b) => (b.save > a.save ? b : a)), lo = months.reduce((a, b) => (b.save < a.save ? b : a));
    const mname = (k) => new Date(k + "-15T12:00:00Z").toLocaleDateString("en-IE", { month: "long", year: "numeric" });
    const say = (m) => (m.save >= 0 ? `saving about ${eur(m.save)}` : `costing about ${eur(m.save)} more`);
    range = `<p class="cmp-range">It changes month to month: on ${name(best.p)} your best month was ${mname(hi.k)}, ${say(hi)}, and your worst was ${mname(lo.k)}, ${say(lo)}.</p>`;
  }

  const curLabel = v.cur === "flat" ? `${v.rate.toFixed(1)}c/kWh` : `${now.avgRate.toFixed(1)}c/kWh on average`;
  const unranked = plans.plans.filter((p) => !(p.base_ex_vat && p.standing_ex_vat));
  const first = hdays[0].d.first, last = hdays.at(-1).d.first;
  out.innerHTML = `
    <h2 class="cmp-h">Your answer</h2>
    ${meter ? `<p class="cmp-badge">Based on your own smart meter data</p>` : ""}
    <p class="cmp-verdict ${cls}">${verdict}</p>
    ${range}
    <table class="cmp-table">
      <caption class="sr-only">Estimated yearly cost on each dynamic plan</caption>
      <thead><tr><th scope="col">Plan</th><th scope="col">A year</th><th scope="col">Compared with now</th></tr></thead>
      <tbody>
        ${ranked.map((x) => {
          const d = now.total - x.total;
          return `<tr${opts.highlight === x.p.id ? ' class="is-pick"' : ""}><th scope="row">${link(x.p)}<span>${x.avgRate.toFixed(1)}c/kWh on average</span></th><td>${eur(x.total)}</td><td class="${d >= 0 ? "save" : "lose"}">${d >= 0 ? "saves" : "costs"} ${eur(d)}</td></tr>`;
        }).join("")}
        <tr class="is-now"><th scope="row">What you pay now<span>${curLabel}</span></th><td>${eur(now.total)}</td><td></td></tr>
      </tbody>
    </table>
    <details class="cmp-more">
      <summary>Plans we couldn't rank</summary>
      <ul>${unranked.map((p) => `<li><b>${link(p)}.</b> ${esc(p.note)}</li>`).join("")}</ul>
    </details>
    <details class="cmp-more">
      <summary>How we worked it out</summary>
      <p>We used ${hdays.length} days of real Irish day-ahead prices (${esc(longDay(first))} to ${esc(longDay(last))})${meter ? " where your smart meter file has readings" : ""} and ran ${meter ? "your actual" : "your"} usage through every half hour${hdays.length < 330 ? ", then scaled it to a year" : ""}. That's about ${Math.round(now.kwh).toLocaleString("en-IE")} kWh a year.</p>
      <p>Each plan's price is the market price (never below 0, capped at 50c) plus the supplier's base rate for that time of day, plus 9% VAT, plus its ${v.area === "rural" ? "rural" : "urban"} standing charge. Every option, including yours, also includes the PSO levy (${eur(pso)} a year). Use you can move, a home battery and car charging go into the cheapest half hours.${v.cur !== "flat" ? " On your plan, night is 23:00 to 08:00" + (v.cur === "smart" ? " and peak 17:00 to 19:00." : ".") : ""}</p>
      <p>Rates checked ${esc(longDay(new Date(plans.checked + "T12:00:00Z")))}. Sources: ${plans.plans.map((p) => `<a href="${esc(p.source)}" rel="noopener" target="_blank">${esc(p.supplier)}</a>`).join(", ")}, <a href="${esc(plans.pso_source)}" rel="noopener" target="_blank">CRU (PSO levy)</a>.</p>
    </details>
    <p class="fine">An estimate, not financial advice. Check the supplier's current rates before you switch.</p>`;
}

function template() {
  return `
  <div class="calc cmp">
    <form class="calc-form cmp-form" novalidate>
      <h2 class="cmp-h">Your home</h2>

      <div class="meter">
        <label for="cmp-hdf">Have a smart meter? Use your real usage</label>
        <p class="hint">Download your 30-minute data file (HDF) from your <a href="https://myaccount.esbnetworks.ie/" target="_blank" rel="noopener">ESB Networks account</a> and choose it here. It's read on your device and never uploaded.</p>
        <input id="cmp-hdf" name="hdf" type="file" accept=".csv,text/csv">
        <p class="meter-status" aria-live="polite"></p>
      </div>

      <div class="typical">
        <label for="cmp-kwh">Electricity you use a year, in kWh</label>
        <p class="hint">On your bill. A typical Irish home uses about 4,200 kWh.</p>
        <input id="cmp-kwh" name="kwh" type="number" inputmode="numeric" min="300" max="40000" step="100">
      </div>

      <fieldset class="seg">
        <legend>Where you live</legend>
        <label><input type="radio" name="area" value="urban"> Town or city</label>
        <label><input type="radio" name="area" value="rural"> Rural</label>
      </fieldset>

      <fieldset class="ticks">
        <legend>What you have</legend>
        <div class="typical-only">
          <label><input type="checkbox" name="ev"> Electric car</label>
          <div class="sub-field" data-for="ev">
            <label for="cmp-ev">Of your yearly use, car charging, in kWh</label>
            <input id="cmp-ev" name="evKwh" type="number" inputmode="numeric" min="0" max="20000" step="100">
          </div>
          <label><input type="checkbox" name="hp"> Heat pump</label>
          <div class="sub-field" data-for="hp">
            <label for="cmp-hp">Of your yearly use, the heat pump, in kWh</label>
            <input id="cmp-hp" name="hpKwh" type="number" inputmode="numeric" min="0" max="20000" step="100">
          </div>
        </div>
        <label><input type="checkbox" name="battery"> Home battery</label>
      </fieldset>

      <label for="cmp-flex">How much of your use you could move to cheap hours: <b class="cmp-flex-val"></b></label>
      <p class="hint">Laundry, dishwasher, immersion on a timer. Most homes manage 10 to 30%.</p>
      <input id="cmp-flex" name="flex" type="range" min="0" max="60" step="5">

      <h2 class="cmp-h cmp-h-gap">What you pay now</h2>
      <fieldset class="seg seg-3">
        <legend>Your plan</legend>
        <label><input type="radio" name="cur" value="flat"> 24-hour</label>
        <label><input type="radio" name="cur" value="daynight"> Day and night</label>
        <label><input type="radio" name="cur" value="smart"> Day, night, peak</label>
      </fieldset>
      <p class="hint">All rates in cent per kWh, including VAT, as on your bill.</p>
      <div class="rates">
        <div data-cur="flat"><label for="cmp-rate">Unit rate</label><input id="cmp-rate" name="rate" type="number" inputmode="decimal" min="5" max="90" step="0.01"></div>
        <div data-cur="tou"><label for="cmp-day">Day</label><input id="cmp-day" name="day" type="number" inputmode="decimal" min="5" max="90" step="0.01"></div>
        <div data-cur="tou"><label for="cmp-night">Night</label><input id="cmp-night" name="night" type="number" inputmode="decimal" min="1" max="90" step="0.01"></div>
        <div data-cur="smart"><label for="cmp-peak">Peak</label><input id="cmp-peak" name="peak" type="number" inputmode="decimal" min="5" max="99" step="0.01"></div>
      </div>
      <p class="hint rates-hint"></p>

      <label for="cmp-standing">Your standing charge, € a year incl. VAT</label>
      <p class="hint">On your bill. €262 is Bord Gáis Energy's standard charge, as an example.</p>
      <input id="cmp-standing" name="standing" type="number" inputmode="decimal" min="0" max="800" step="1">
    </form>

    <section class="calc-result cmp-result" aria-live="polite">
      <p class="cmp-wait">Loading a year of Irish electricity prices…</p>
    </section>
  </div>`;
}

function syncVisibility(form) {
  for (const el of form.querySelectorAll(".sub-field")) el.hidden = !form.elements[el.dataset.for].checked;
  form.querySelector(".cmp-flex-val").textContent = `${form.elements.flex.value}%`;
  for (const el of form.querySelectorAll(".typical, .typical-only")) el.hidden = !!meter;
  const cur = form.elements.cur.value || "flat";
  for (const el of form.querySelectorAll("[data-cur]")) {
    const k = el.dataset.cur;
    el.hidden = !(k === cur || (k === "tou" && cur !== "flat"));
  }
  form.querySelector(".rates-hint").textContent = cur === "flat"
    ? "42.4c is the average standard 24-hour rate in Ireland in November 2026."
    : "Filled in with Bord Gáis Energy's standard smart rates before discounts, as an example. Use yours.";
}

function restore(form) {
  let saved = {};
  try { saved = JSON.parse(store.get("ie-compare") || "{}"); } catch {}
  const v = { ...DEFAULTS, ...saved };
  for (const [k, val] of Object.entries(v)) {
    const el = form.elements[k];
    if (!el) continue;
    if (k === "area" || k === "cur") { for (const r of form.querySelectorAll(`input[name="${k}"]`)) r.checked = r.value === val; }
    else if (el.type === "checkbox") el.checked = !!val;
    else el.value = val;
  }
}

function save(form) {
  const v = readForm(form);
  const keep = ["kwh", "area", "ev", "evKwh", "hp", "hpKwh", "battery", "flex", "cur", "rate", "day", "night", "peak", "standing"];
  store.set("ie-compare", JSON.stringify(Object.fromEntries(keep.map((k) => [k, v[k]]))));
}
