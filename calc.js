import { loadPrices, loadSuppliers, slotIndex, localDay, longDay, esc } from "./power.js";

const $ = (s) => document.querySelector(s);
const DAYS = 28;
const VAT_DEFAULT = 0.09;

// Typical Irish home: when electricity is used across the day (48 half-hours, sums to 1)
const RAW = [12,11,10,10,10,10,10,11,12,13,14,16,20,25,30,32,29,24,20,18,17,17,17,18,19,19,18,18,18,19,21,24,28,33,39,42,41,38,35,32,28,25,22,19,17,15,14,13];
const TOTAL = RAW.reduce((a, b) => a + b, 0);
const PROFILE = RAW.map(v => v / TOTAL);

let avgBySlot = null, range = null, suppliers = [];

async function init() {
  const to = new Date();
  const from = new Date(to.getTime() - DAYS * 24 * 3600e3);
  try {
    const [prices, sups] = await Promise.all([loadPrices(from, to), loadSuppliers()]);
    suppliers = sups;
    if (prices.length < 48) throw new Error("Not enough recent prices yet. Check back in a day or two.");
    const sum = Array(48).fill(0), n = Array(48).fill(0);
    for (const p of prices) { const i = slotIndex(p.t); sum[i] += p.c; n[i]++; }
    avgBySlot = sum.map((s, i) => (n[i] ? s / n[i] : null));
    // fill any gaps (DST days) with neighbours
    avgBySlot = avgBySlot.map((v, i) => v ?? avgBySlot[(i + 47) % 48] ?? avgBySlot[(i + 1) % 48] ?? 0);
    range = { from: prices[0].t, to: prices[prices.length - 1].t, days: new Set(prices.map(p => localDay(p.t))).size };
  } catch (err) {
    $("#result").innerHTML = `<p class="fine">${esc(err.message)}</p>`;
    return;
  }
  const sel = $("#sup");
  for (const s of suppliers) sel.insertAdjacentHTML("beforeend", `<option value="${esc(s.slug)}">${esc(s.name)}${s.plan_name ? " " + esc(s.plan_name) : ""}</option>`);
  sel.addEventListener("change", () => {
    const s = suppliers.find(x => x.slug === sel.value);
    if (s) $("#base").value = Number(s.base_rate_c_kwh);
    calc();
  });
  $("#calc").addEventListener("input", calc);
  $("#calc").addEventListener("submit", (e) => e.preventDefault());
  calc();
}

function calc() {
  $("#flex-val").textContent = `${$("#flex").value}%`;
  const kwh = Number($("#kwh").value), std = Number($("#std").value), base = Number($("#base").value);
  const flex = Number($("#flex").value) / 100, extra = Number($("#extra").value) || 0;
  const s = suppliers.find(x => x.slug === $("#sup").value);
  const vat = s ? Number(s.vat_rate) : VAT_DEFAULT;
  const box = $("#result");
  const eur = (v) => "€" + Math.round(v).toLocaleString("en-IE");
  if (!kwh || !std || !$("#base").value) {
    box.innerHTML = `<p class="calc-intro">Fill in your yearly use, your current unit rate and the dynamic plan's base rate to see the comparison.</p>${basis()}`;
    return;
  }
  const payAt = (i) => (avgBySlot[i] + base) * (1 + vat); // cent/kWh incl VAT
  const fixedUse = kwh * (1 - flex);
  const fixedCost = PROFILE.reduce((sum, w, i) => sum + fixedUse * w * payAt(i), 0) / 100;
  // moved use goes into the cheapest 3 hours of a typical day
  const cheapest = PROFILE.map((_, i) => payAt(i)).sort((a, b) => a - b).slice(0, 6);
  const movedCost = kwh * flex * (cheapest.reduce((a, b) => a + b, 0) / 6) / 100;
  const dynamic = fixedCost + movedCost + extra;
  const current = kwh * std / 100;
  const diff = current - dynamic;
  const avgDyn = (dynamic - extra) / kwh * 100;
  box.innerHTML = `
    <p class="fine">${diff >= 0 ? "A dynamic tariff could save you about" : "A dynamic tariff could cost you about"}</p>
    <p class="calc-big ${diff >= 0 ? "save" : "lose"}">${eur(Math.abs(diff))} a year</p>
    <dl class="calc-rows">
      <div><dt>Your plan now</dt><dd>${eur(current)}</dd></div>
      <div><dt>Dynamic plan</dt><dd>${eur(dynamic)}</dd></div>
      <div><dt>Average dynamic price you'd pay</dt><dd>${avgDyn.toFixed(1)}c/kWh</dd></div>
    </dl>
    ${basis()}`;
}

function basis() {
  return `<p class="fine" style="margin-top:16px">Based on ${range.days} days of real prices, ${longDay(range.from)} to ${longDay(range.to)}. Prices change with the seasons and the wind, so a full year can differ. Standing charges, PSO levy and discounts aren't included unless you add them.</p>`;
}

init();
