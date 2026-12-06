// "Would a dynamic tariff save you money, and which one?"
// Runs a household's year through real half-hourly Irish day-ahead prices for
// every dynamic plan with published rates, and compares with what they pay now.
import { CONFIG } from "../config.js";
import { loadPlans, localDay, longDay, slotIndex, band, dynamicPart, esc, store } from "./power.js";

const $ = (s, root = document) => root.querySelector(s);
const eur = (v) => "€" + Math.round(Math.abs(v)).toLocaleString("en-IE");
const HISTORY_DAYS = 365;
const MIN_DAY_SLOTS = 40; // skip days with missing data

// When a typical Irish home uses electricity (48 half-hours from midnight, sums to 1).
const RAW = [12,11,10,10,10,10,10,11,12,13,14,16,20,25,30,32,29,24,20,18,17,17,17,18,19,19,18,18,18,19,21,24,28,33,39,42,41,38,35,32,28,25,22,19,17,15,14,13];
const PROFILE = RAW.map((v) => v / RAW.reduce((a, b) => a + b, 0));
// Heat pump: mostly winter (Jan..Dec, average 1), spread evenly across the day.
const HP_MONTH = [1.9, 1.7, 1.4, 1.0, 0.6, 0.35, 0.3, 0.3, 0.45, 0.9, 1.4, 1.7];
const EV_SLOTS = 4;      // a typical night's top-up: 2 hours on a 7 kW charger
const SHIFT_SLOTS = 6;   // moved appliance use goes into the day's cheapest 3 hours
const BATTERY_SHIFT = 0.3;

const DEFAULTS = { kwh: 4200, area: "urban", ev: false, evKwh: 2500, hp: false, hpKwh: 4000, battery: false, flex: 15, rate: 42.4, standing: 262 };

let days = null;   // [{ day, month, slots: [{ i, c, band }] }]
let plansData = null;

export async function mountCompare(root) {
  root.innerHTML = template();
  const form = $("form", root), out = $(".cmp-result", root);
  restore(form);
  syncVisibility(form);
  form.addEventListener("input", () => { syncVisibility(form); save(form); render(form, out); });
  form.addEventListener("submit", (e) => e.preventDefault());
  try {
    const [prices, plans] = await Promise.all([loadHistory(), loadPlans()]);
    plansData = plans;
    days = groupByDay(prices);
    if (!days.length) throw new Error("Prices are still loading into our database. Check back in an hour.");
  } catch (err) {
    out.innerHTML = `<p class="fine">${esc(err.message || "Prices couldn't load. Try again in a minute.")}</p>`;
    return;
  }
  render(form, out);
}

// ---- data ---------------------------------------------------------------
async function loadHistory() {
  const to = new Date();
  const from = new Date(to.getTime() - HISTORY_DAYS * 864e5);
  const key = CONFIG.SUPABASE_ANON_KEY;
  const headers = { apikey: key };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  const base = `${CONFIG.SUPABASE_URL}/rest/v1/ie_prices?select=start_utc,price_eur_mwh&start_utc=gte.${from.toISOString()}&start_utc=lt.${to.toISOString()}&order=start_utc&limit=1000`;
  // A year is about 17,500 half-hours: fetch the pages side by side.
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
    map.get(d).slots.push({ i: slotIndex(p.t), c: p.c, band: band(p.t) });
  }
  return [...map.values()].filter((d) => d.slots.length >= MIN_DAY_SLOTS);
}

// ---- model --------------------------------------------------------------
function readForm(form) {
  const n = (name) => Number(form.elements[name].value);
  const v = {
    kwh: n("kwh"), area: form.elements.area.value || "urban",
    ev: form.elements.ev.checked, evKwh: n("evKwh"),
    hp: form.elements.hp.checked, hpKwh: n("hpKwh"),
    battery: form.elements.battery.checked, flex: n("flex"),
    rate: n("rate"), standing: n("standing"),
  };
  v.evUse = v.ev ? Math.max(v.evKwh, 0) : 0;
  v.hpUse = v.hp ? Math.max(v.hpKwh, 0) : 0;
  v.homeUse = v.kwh - v.evUse - v.hpUse;
  v.shift = Math.min(v.flex / 100 + (v.battery ? BATTERY_SHIFT : 0), 0.8);
  return v;
}

// Yearly cost (€ incl. VAT) of one plan for this household, from the stored days.
function yearlyCost(plan, v) {
  const vat = 1 + plansData.vat, cap = plansData.cap_c_kwh;
  const hpMean = days.reduce((s, d) => s + HP_MONTH[d.month], 0) / days.length;
  let energy = 0, used = 0;
  for (const d of days) {
    const unit = d.slots.map((s) => (dynamicPart(s.c, cap) + plan.base_ex_vat[s.band]) * vat); // c/kWh incl. VAT
    const wsum = d.slots.reduce((s, x) => s + PROFILE[x.i], 0);
    const home = v.homeUse / 365, hp = (v.hpUse / 365) * (HP_MONTH[d.month] / hpMean), ev = v.evUse / 365;
    let cost = 0;
    // usual pattern for the part that can't move, heat pump spread through the day
    d.slots.forEach((s, k) => {
      cost += home * (1 - v.shift) * (PROFILE[s.i] / wsum) * unit[k];
      cost += (hp / d.slots.length) * unit[k];
    });
    // movable use: the day's cheapest half-hours
    cost += home * v.shift * avgCheapest(unit, SHIFT_SLOTS);
    // car: cheapest half-hours overnight (22:00 to 08:00)
    if (ev) cost += ev * avgCheapest(unit.filter((_, k) => d.slots[k].i >= 44 || d.slots[k].i < 16), EV_SLOTS);
    energy += cost / 100;
    used += home + hp + ev;
  }
  const scale = 365 / days.length;
  const standing = plan.standing_ex_vat[v.area] * vat + (plan.service_ex_vat_day || 0) * vat * 365;
  return { total: energy * scale + standing, energy: energy * scale, standing, avgRate: (energy / used) * 100 };
}

function avgCheapest(list, n) {
  const s = [...list].sort((a, b) => a - b).slice(0, Math.min(n, list.length));
  return s.reduce((a, b) => a + b, 0) / s.length;
}

// ---- view ---------------------------------------------------------------
function render(form, out) {
  if (!days) return;
  const v = readForm(form);
  if (!(v.kwh >= 300) || !(v.rate > 0)) {
    out.innerHTML = `<p class="cmp-wait">Enter how much electricity you use a year and your unit rate to see your answer.</p>`;
    return;
  }
  if (v.homeUse < 300) {
    out.innerHTML = `<p class="cmp-wait">Your car and heat pump add up to more than your total yearly use. Check the numbers on the left: the total should include them.</p>`;
    return;
  }
  const now = v.kwh * v.rate / 100 + (v.standing || 0);
  const ranked = plansData.plans
    .filter((p) => p.base_ex_vat && p.standing_ex_vat)
    .map((p) => ({ p, ...yearlyCost(p, v) }))
    .sort((a, b) => a.total - b.total);
  const unranked = plansData.plans.filter((p) => !(p.base_ex_vat && p.standing_ex_vat));
  const best = ranked[0], diff = now - best.total;
  const name = (p) => `${esc(p.supplier)} ${esc(p.plan)}`;

  let verdict, cls;
  if (diff >= 25) { cls = "save"; verdict = `Yes. ${name(best.p)} would save you about ${eur(diff)} a year.`; }
  else if (diff > -25) { cls = "even"; verdict = `Not really. The best dynamic plan, ${name(best.p)}, comes out about the same as what you pay now.`; }
  else { cls = "lose"; verdict = `No. Your current plan is cheaper than every dynamic plan, by at least ${eur(diff)} a year.`; }

  const first = days[0].first, last = days[days.length - 1].first;
  const partial = days.length < 300;
  out.innerHTML = `
    <h2 class="cmp-h">Your answer</h2>
    <p class="cmp-verdict ${cls}">${verdict}</p>
    <table class="cmp-table">
      <caption class="sr-only">Estimated yearly cost on each dynamic plan</caption>
      <thead><tr><th scope="col">Plan</th><th scope="col">A year</th><th scope="col">Compared with now</th></tr></thead>
      <tbody>
        ${ranked.map((r) => {
          const d = now - r.total;
          return `<tr><th scope="row">${name(r.p)}<span>${r.avgRate.toFixed(1)}c/kWh on average</span></th><td>${eur(r.total)}</td><td class="${d >= 0 ? "save" : "lose"}">${d >= 0 ? "saves" : "costs"} ${eur(d)}</td></tr>`;
        }).join("")}
        <tr class="is-now"><th scope="row">What you pay now<span>${v.rate.toFixed(1)}c/kWh</span></th><td>${eur(now)}</td><td></td></tr>
      </tbody>
    </table>
    <details class="cmp-more">
      <summary>Plans we couldn't rank</summary>
      <ul>${unranked.map((p) => `<li><b>${name(p)}.</b> ${esc(p.note)}</li>`).join("")}</ul>
    </details>
    <details class="cmp-more">
      <summary>How we worked it out</summary>
      <p>We took ${days.length} days of real Irish day-ahead prices (${esc(longDay(first))} to ${esc(longDay(last))}) and ran your usage through every half hour${partial ? ", then scaled it to a year. We're loading a full year of prices, so this gets more accurate over the next few days" : ""}.</p>
      <p>Each plan's price is the market price (never below 0, capped at 50c) plus the supplier's base rate for that time of day, plus 9% VAT, plus its standing charge${v.area === "rural" ? " for rural homes" : " for urban homes"}. Use you can move, a home battery and car charging go into the cheapest half hours. The PSO levy is the same on every plan, so we leave it out.</p>
      <p>Rates checked ${esc(longDay(new Date(plansData.checked + "T12:00:00Z")))}. Sources: ${plansData.plans.map((p) => `<a href="${esc(p.source)}" rel="noopener" target="_blank">${esc(p.supplier)}</a>`).join(", ")}.</p>
      <ul>${ranked.filter((r) => r.p.note).map((r) => `<li><b>${esc(r.p.supplier)}:</b> ${esc(r.p.note)}</li>`).join("")}</ul>
    </details>
    <p class="fine">An estimate, not financial advice. Check the supplier's current rates before you switch.</p>`;
}

function template() {
  return `
  <div class="calc cmp">
    <form class="calc-form cmp-form" novalidate>
      <h2 class="cmp-h">Your home</h2>
      <label for="cmp-kwh">Electricity you use a year, in kWh</label>
      <p class="hint">On your bill or your ESB Networks account. A typical Irish home uses about 4,200 kWh.</p>
      <input id="cmp-kwh" name="kwh" type="number" inputmode="numeric" min="300" max="40000" step="100">

      <fieldset class="seg">
        <legend>Where you live</legend>
        <label><input type="radio" name="area" value="urban"> Town or city</label>
        <label><input type="radio" name="area" value="rural"> Rural</label>
      </fieldset>

      <fieldset class="ticks">
        <legend>What you have</legend>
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
        <label><input type="checkbox" name="battery"> Home battery</label>
      </fieldset>

      <label for="cmp-flex">Of the rest, how much you could move to cheap hours: <b class="cmp-flex-val"></b></label>
      <p class="hint">Laundry, dishwasher, immersion on a timer. Most homes manage 10 to 30%.</p>
      <input id="cmp-flex" name="flex" type="range" min="0" max="60" step="5">

      <h2 class="cmp-h cmp-h-gap">What you pay now</h2>
      <label for="cmp-rate">Your unit rate, cent per kWh incl. VAT</label>
      <p class="hint">On your bill. 42.4c is the average standard 24-hour rate in Ireland in November 2026. On a day/night plan, enter roughly your average.</p>
      <input id="cmp-rate" name="rate" type="number" inputmode="decimal" min="5" max="90" step="0.1">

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
}

function restore(form) {
  let saved = {};
  try { saved = JSON.parse(store.get("ie-compare") || "{}"); } catch {}
  const v = { ...DEFAULTS, ...saved };
  for (const [k, val] of Object.entries(v)) {
    const el = form.elements[k];
    if (!el) continue;
    if (k === "area") { for (const r of form.querySelectorAll('input[name="area"]')) r.checked = r.value === val; }
    else if (el.type === "checkbox") el.checked = !!val;
    else el.value = val;
  }
}

function save(form) {
  const v = readForm(form);
  store.set("ie-compare", JSON.stringify({ kwh: v.kwh, area: v.area, ev: v.ev, evKwh: v.evKwh, hp: v.hp, hpKwh: v.hpKwh, battery: v.battery, flex: v.flex, rate: v.rate, standing: v.standing }));
}
