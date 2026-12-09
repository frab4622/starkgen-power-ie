// UK: "Would Agile, a fixed deal or an EV tariff beat what you pay now?"
import { loadConfig, loadRegion, mountRegionBar, householdDays, yearly, ownTariff, parseUsageCSV, pounds, esc, store, longDay } from "./uk.js";

const $ = (s, r = document) => r.querySelector(s);
const DEFAULTS = { kwh: 2700, ev: false, evKwh: 2500, hp: false, hpKwh: 4000, battery: false, flex: 15, cur: "svt", own: "flat", rate: 26.32, day: 28, night: 8, nightFrom: "00:00", nightTo: "05:00", standing: 54.83 };
let meter = null, region = null;

export async function mountCompare(root, opts = {}) {
  const cfg = await loadConfig();
  root.innerHTML = template(cfg);
  const form = $("form", root), out = $(".cmp-result", root);
  restore(form); sync(form);
  const rerender = () => { sync(form); save(form); render(form, out, opts); };
  form.addEventListener("input", (e) => {
    if (e.target.type === "file") return;
    // Ticking the car or heat pump adds its use to the yearly total if the total can't already include it.
    if ((e.target.name === "ev" || e.target.name === "hp") && e.target.checked && !meter) {
      const v = read(form), extra = e.target.name === "ev" ? v.evKwh : v.hpKwh;
      if (v.kwh - v.evUse - v.hpUse < 1500) form.elements.kwh.value = Math.round(v.kwh + extra);
    }
    rerender();
  });
  form.addEventListener("submit", (e) => e.preventDefault());
  setupFile(form, rerender);
  await mountRegionBar(opts.regionEl || $(".uk-region", root), (r) => { region = r; if (opts.onRegion) opts.onRegion(r); out.innerHTML = `<p class="cmp-wait">Loading every half hour since April for your area…</p>`; render(form, out, opts); });
  if (!region) out.innerHTML = `<p class="cmp-wait">Enter your postcode above to see your answer.</p>`;
}

function read(form) {
  const n = (k) => Number(form.elements[k].value);
  const v = { kwh: n("kwh"), ev: form.elements.ev.checked, evKwh: n("evKwh"), hp: form.elements.hp.checked, hpKwh: n("hpKwh"),
    battery: form.elements.battery.checked, flex: n("flex"), cur: form.elements.cur.value || "svt", own: form.elements.own.value || "flat",
    rate: n("rate"), day: n("day"), night: n("night"), nightFrom: form.elements.nightFrom.value, nightTo: form.elements.nightTo.value, standing: n("standing") };
  v.evUse = v.ev ? Math.max(v.evKwh, 0) : 0;
  v.hpUse = v.hp ? Math.max(v.hpKwh, 0) : 0;
  v.shift = Math.min(v.flex / 100 + (v.battery ? 0.3 : 0), 0.8);
  v.meter = meter;
  return v;
}

let seq = 0;
async function render(form, out, opts) {
  if (!region) return;
  const mine = ++seq;
  const v = read(form);
  let data;
  try { data = await loadRegion(region); }
  catch (e) { out.innerHTML = `<p class="fine">${esc(e.message)}</p>`; return; }
  if (mine !== seq) return;
  const { days, tariffs, cfg } = data;
  if (!meter && !(v.kwh >= 300)) { out.innerHTML = `<p class="cmp-wait">Enter how much electricity you use a year.</p>`; return; }
  if (!meter && v.kwh - v.evUse - v.hpUse < 300) { out.innerHTML = `<p class="cmp-wait">Your car and heat pump add up to more than your yearly use. The total should include them.</p>`; return; }
  const hdays = householdDays(v, days);
  if (!hdays.length) { out.innerHTML = `<p class="cmp-wait">Your usage file doesn't overlap with the prices we have (since April 2026). Download a more recent file.</p>`; return; }

  const svt = tariffs.find((t) => t.id === "flexible-octopus");
  const base = v.cur === "svt" ? (svt || ownTariff({ ...v, cur: "flat", rate: cfg.cap.now.unit, standing: cfg.cap.now.standing })) : ownTariff({ ...v, cur: v.own });
  const now = yearly(base, hdays, v, cfg);
  const eligible = (t) => !t.needs || (t.needs === "ev" && v.ev) || (t.needs === "heatpump" && v.hp);
  const ranked = tariffs.filter((t) => t !== base && eligible(t)).map((t) => ({ t, ...yearly(t, hdays, v, cfg) })).sort((a, b) => a.total - b.total);
  const locked = tariffs.filter((t) => !eligible(t));
  const best = ranked[0], diff = now.total - best.total;
  const name = (t) => `${esc(t.supplier === "Octopus Energy" ? "" : t.supplier + " ")}${esc(t.name)}`;
  const link = (t) => `<a href="${opts.base || ""}plans/${esc(t.id)}.html">${name(t)}</a>`;

  let verdict, cls;
  if (diff >= 20) { cls = "save"; verdict = `Yes. ${name(best.t)} would save you about ${pounds(diff)} a year.`; }
  else if (diff > -20) { cls = "even"; verdict = `Not really. The cheapest option, ${name(best.t)}, comes out about the same as what you pay now.`; }
  else { cls = "lose"; verdict = `No. What you pay now is cheaper than every other option, by at least ${pounds(diff)} a year.`; }

  let range = "";
  const ms = [...best.months.entries()].filter(([k, m]) => m.n >= 20 && now.months.get(k)).map(([k, m]) => ({ k, save: (now.months.get(k).c / now.months.get(k).n - m.c / m.n) * 30.4 }));
  if (ms.length >= 3) {
    const hi = ms.reduce((a, b) => (b.save > a.save ? b : a)), lo = ms.reduce((a, b) => (b.save < a.save ? b : a));
    const mn = (k) => new Date(k + "-15T12:00:00Z").toLocaleDateString("en-GB", { month: "long" });
    const say = (m) => (m.save >= 0 ? `saving about ${pounds(m.save)}` : `costing about ${pounds(m.save)} more`);
    range = `<p class="cmp-range">It changes month to month: on ${name(best.t)} your best month was ${mn(hi.k)}, ${say(hi)}, and your worst was ${mn(lo.k)}, ${say(lo)}.</p>`;
  }
  const first = hdays[0].d.first, last = hdays.at(-1).d.first;
  out.innerHTML = `
    <h2 class="cmp-h">Your answer</h2>
    ${meter ? `<p class="cmp-badge">Based on your own smart meter data</p>` : ""}
    <p class="cmp-verdict ${cls}">${verdict}</p>
    ${range}
    <table class="cmp-table">
      <caption class="sr-only">Estimated yearly cost on each tariff</caption>
      <thead><tr><th scope="col">Tariff</th><th scope="col">A year</th><th scope="col">Compared with now</th></tr></thead>
      <tbody>
        ${ranked.map((r) => { const d = now.total - r.total;
          return `<tr${opts.highlight === r.t.id ? ' class="is-pick"' : ""}><th scope="row">${link(r.t)}<span>${r.avgRate.toFixed(1)}p/kWh on average${r.t.national ? ", national rates" : ""}</span></th><td>${pounds(r.total)}</td><td class="${d >= 0 ? "save" : "lose"}">${d >= 0 ? "saves" : "costs"} ${pounds(d)}</td></tr>`; }).join("")}
        <tr class="is-now"><th scope="row">${v.cur === "svt" ? "Standard variable (Flexible Octopus, close to the price cap)" : "What you pay now"}<span>${now.avgRate.toFixed(1)}p/kWh on average</span></th><td>${pounds(now.total)}</td><td></td></tr>
      </tbody>
    </table>
    ${locked.length ? `<details class="cmp-more"><summary>Tariffs that need an electric car or heat pump</summary><ul>${locked.map((t) => `<li>${link(t)}: needs ${t.needs === "ev" ? "an electric car" : "a heat pump"}. Tick it on the left to include it.</li>`).join("")}</ul></details>` : ""}
    <details class="cmp-more">
      <summary>How we worked it out</summary>
      <p>We used ${hdays.length} days of real Agile prices for ${esc(cfg.regions[region])} (${esc(longDay(first))} to ${esc(longDay(last))}), from April 2026 when Agile's current pricing began, and scaled it to a year: about ${Math.round(now.kwh).toLocaleString("en-GB")} kWh. Other tariffs use their current rates for your area${v.cur === "svt" ? ", and the standard variable line uses Flexible Octopus's actual rates in each month" : ""}. Use you can move, a battery and car charging go into the cheapest half hours.</p>
      <p>${esc(cfg.vat_note)} Price cap now: ${cfg.cap.now.unit}p a kWh and ${cfg.cap.now.standing}p a day; from 1 January 2027: ${cfg.cap.next.unit}p and ${cfg.cap.next.standing}p (${esc(cfg.cap.label)}, <a href="${esc(cfg.cap.source)}" target="_blank" rel="noopener">Ofgem</a>).</p>
      <p>Octopus prices from the Octopus Energy public API. ${esc(cfg.others_note)} (<a href="${esc(cfg.others_source)}" target="_blank" rel="noopener">source</a>).</p>
    </details>
    <p class="fine">An estimate, not financial advice. Check the supplier's current rates before you switch.</p>`;
}

function template(cfg) {
  return `
  <div class="uk-region"></div>
  <div class="calc cmp">
    <form class="calc-form cmp-form" novalidate>
      <h2 class="cmp-h">Your home</h2>
      <div class="meter">
        <label for="uk-file">Have a smart meter? Use your real usage</label>
        <p class="hint">Download your half-hourly usage as a CSV from your supplier's account (on Octopus: Usage, then Download). It's read on your device and never uploaded.</p>
        <input id="uk-file" name="file" type="file" accept=".csv,text/csv">
        <p class="meter-status" aria-live="polite"></p>
      </div>
      <div class="typical">
        <label for="uk-kwh">Electricity you use a year, in kWh</label>
        <p class="hint">On your bill or annual statement. Ofgem's typical home uses ${cfg.typical_kwh.toLocaleString("en-GB")} kWh.</p>
        <input id="uk-kwh" name="kwh" type="number" inputmode="numeric" min="300" max="40000" step="100">
      </div>
      <fieldset class="ticks">
        <legend>What you have</legend>
        <label><input type="checkbox" name="ev"> Electric car</label>
        <div class="sub-field" data-for="ev"><label for="uk-ev">Of your yearly use, car charging, in kWh</label><input id="uk-ev" name="evKwh" type="number" inputmode="numeric" min="0" max="20000" step="100"></div>
        <label><input type="checkbox" name="hp"> Heat pump</label>
        <div class="sub-field" data-for="hp"><label for="uk-hp">Of your yearly use, the heat pump, in kWh</label><input id="uk-hp" name="hpKwh" type="number" inputmode="numeric" min="0" max="20000" step="100"></div>
        <label><input type="checkbox" name="battery"> Home battery</label>
      </fieldset>
      <label for="uk-flex">How much of your use you could move to cheap hours: <b class="cmp-flex-val"></b></label>
      <p class="hint">Laundry, dishwasher, immersion on a timer. Most homes manage 10 to 30%.</p>
      <input id="uk-flex" name="flex" type="range" min="0" max="60" step="5">

      <h2 class="cmp-h cmp-h-gap">What you pay now</h2>
      <fieldset class="seg">
        <legend>Your tariff</legend>
        <label><input type="radio" name="cur" value="svt"> Standard variable</label>
        <label><input type="radio" name="cur" value="own"> I'll enter my rates</label>
      </fieldset>
      <p class="hint" data-show="svt">Most homes are on a standard variable tariff at or near the Ofgem price cap. We use Flexible Octopus for your area, which tracks it.</p>
      <div data-show="own">
        <fieldset class="seg">
          <legend>Rates on your bill</legend>
          <label><input type="radio" name="own" value="flat"> One rate</label>
          <label><input type="radio" name="own" value="daynight"> Day and night</label>
        </fieldset>
        <div class="rates">
          <div data-own="flat"><label for="uk-rate">Unit rate, p/kWh</label><input id="uk-rate" name="rate" type="number" inputmode="decimal" step="0.01" min="1" max="99"></div>
          <div data-own="daynight"><label for="uk-day">Day, p/kWh</label><input id="uk-day" name="day" type="number" inputmode="decimal" step="0.01" min="1" max="99"></div>
          <div data-own="daynight"><label for="uk-night">Night, p/kWh</label><input id="uk-night" name="night" type="number" inputmode="decimal" step="0.01" min="0" max="99"></div>
          <div data-own="daynight"><label for="uk-nf">Night starts</label><input id="uk-nf" name="nightFrom" type="time" step="1800"></div>
          <div data-own="daynight"><label for="uk-nt">Night ends</label><input id="uk-nt" name="nightTo" type="time" step="1800"></div>
        </div>
        <label for="uk-sc">Standing charge, p a day</label>
        <input id="uk-sc" name="standing" type="number" inputmode="decimal" step="0.01" min="0" max="200">
        <p class="hint">Filled in with the current price cap (GB average, no VAT) as an example.</p>
      </div>
    </form>
    <section class="calc-result cmp-result" aria-live="polite"><p class="cmp-wait">Loading…</p></section>
  </div>`;
}

function sync(form) {
  for (const el of form.querySelectorAll(".sub-field")) el.hidden = !form.elements[el.dataset.for].checked;
  form.querySelector(".cmp-flex-val").textContent = `${form.elements.flex.value}%`;
  for (const el of form.querySelectorAll(".typical")) el.hidden = !!meter;
  const cur = form.elements.cur.value || "svt", own = form.elements.own.value || "flat";
  for (const el of form.querySelectorAll("[data-show]")) el.hidden = el.dataset.show !== cur;
  for (const el of form.querySelectorAll("[data-own]")) el.hidden = el.dataset.own !== own;
}

function setupFile(form, rerender) {
  const input = form.elements.file, box = form.querySelector(".meter"), status = box.querySelector(".meter-status");
  input.addEventListener("change", async () => {
    const f = input.files[0]; if (!f) return;
    status.textContent = "Reading your file…";
    try {
      meter = parseUsageCSV(await f.text());
      const ts = [...meter.keys()].sort((a, b) => a - b), total = [...meter.values()].reduce((a, b) => a + b, 0);
      const span = Math.max(1, Math.round((ts.at(-1) - ts[0]) / 864e5));
      box.classList.add("has-file");
      status.innerHTML = `<b>Using your smart meter data:</b> ${esc(longDay(new Date(ts[0])))} to ${esc(longDay(new Date(ts.at(-1))))}, about ${Math.round(total / span * 365).toLocaleString("en-GB")} kWh a year. <button type="button" class="linkish">Use a typical home instead</button>`;
      status.querySelector("button").addEventListener("click", () => { meter = null; input.value = ""; box.classList.remove("has-file"); status.textContent = ""; rerender(); });
    } catch (e) { meter = null; box.classList.remove("has-file"); status.innerHTML = `<span class="meter-err">${esc(e.message)}</span>`; }
    rerender();
  });
}

function restore(form) {
  let s = {}; try { s = JSON.parse(store.get("uk-compare") || "{}"); } catch {}
  const v = { ...DEFAULTS, ...s };
  for (const [k, val] of Object.entries(v)) {
    const el = form.elements[k]; if (!el) continue;
    if (k === "cur" || k === "own") { for (const r of form.querySelectorAll(`input[name="${k}"]`)) r.checked = r.value === val; }
    else if (el.type === "checkbox") el.checked = !!val; else el.value = val;
  }
}
function save(form) {
  const v = read(form);
  const keep = ["kwh", "ev", "evKwh", "hp", "hpKwh", "battery", "flex", "cur", "own", "rate", "day", "night", "nightFrom", "nightTo", "standing"];
  store.set("uk-compare", JSON.stringify(Object.fromEntries(keep.map((k) => [k, v[k]]))));
}
