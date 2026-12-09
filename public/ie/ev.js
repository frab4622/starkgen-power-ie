// EV charging cost in Ireland: each dynamic plan (charging in the cheapest
// overnight half hours of every real day last year) vs your night rate vs public charging.
import { loadYear, dynamicUnits } from "./compare.js";
import { esc, store, longDay } from "./power.js";

const $ = (s) => document.querySelector(s);
const eur = (v) => "€" + Math.round(v).toLocaleString("en-IE");
const DEFAULTS = { km: 15000, eff: 17, home: 85, kw: 7.4, night: 20, pub: "standard" };
const inWindow = (i) => i >= 44 || i < 16; // 22:00 to 08:00

const form = $("#ev-form"), out = $("#ev-result");
restore();
form.addEventListener("input", () => { save(); render(); });
form.addEventListener("submit", (e) => e.preventDefault());
render();

function read() {
  const n = (k) => Number(form.elements[k].value);
  return { km: n("km"), eff: n("eff"), home: n("home"), kw: n("kw"), night: n("night"), pub: form.elements.pub.value || "standard" };
}

async function render() {
  const v = read();
  $("#ev-home-val").textContent = `${v.home}%`;
  if (!(v.km > 0 && v.eff > 0 && v.kw > 0 && v.night > 0)) {
    out.innerHTML = `<p class="cmp-wait">Fill in your driving and your night rate to see the costs.</p>`;
    return;
  }
  let data;
  try { data = await loadYear(); }
  catch (err) { out.innerHTML = `<p class="fine">${esc(err.message || "Prices couldn't load.")}</p>`; return; }
  const { days, plans } = data;
  const kwhYear = v.km * v.eff / 100;
  const homeKwh = kwhYear * v.home / 100, pubKwh = kwhYear - homeKwh;
  const pubRate = plans.public_charging[v.pub];
  const pubCost = pubKwh * pubRate / 100;
  const perNight = homeKwh / 365;
  const slots = Math.max(1, Math.ceil(perNight / v.kw * 2)); // half hours needed each night

  const rows = plans.plans.filter((p) => p.base_ex_vat).map((p) => {
    let cost = 0;
    for (const d of days) {
      const unit = dynamicUnits(d, p, plans).filter((_, k) => inWindow(d.slots[k].i)).sort((a, b) => a - b);
      const n = Math.min(slots, unit.length);
      const avg = unit.slice(0, n).reduce((a, b) => a + b, 0) / n;
      cost += perNight * avg / 100;
    }
    const home = cost * 365 / days.length;
    return { label: `${p.supplier} ${p.plan}`, href: `plans/${p.id}.html`, home, rate: home / homeKwh * 100 };
  });
  rows.push({ label: "Your night rate", home: homeKwh * v.night / 100, rate: v.night, mine: true });
  rows.forEach((r) => { r.total = r.home + pubCost; r.per100 = r.total / (v.km / 100); });
  rows.sort((a, b) => a.total - b.total);
  const allPublic = kwhYear * pubRate / 100;
  const best = rows[0], mine = rows.find((r) => r.mine);
  const gap = mine.total - best.total;

  out.innerHTML = `
    <h2 class="cmp-h">Your charging costs</h2>
    <p class="cmp-verdict ${best.mine ? "even" : "save"}">${best.mine
      ? `Your night rate is the cheapest way to charge: about ${eur(mine.total)} a year.`
      : `${esc(best.label)} would cost about ${eur(best.total)} a year, ${eur(gap)} less than your night rate.`}</p>
    <p class="cmp-range">That's about ${Math.round(kwhYear).toLocaleString("en-IE")} kWh a year: ${Math.round(homeKwh).toLocaleString("en-IE")} at home, about ${(perNight).toFixed(1)} kWh a night (${slots / 2} ${slots === 2 ? "hour" : "hours"} on your charger), and ${Math.round(pubKwh).toLocaleString("en-IE")} on public chargers.</p>
    <table class="cmp-table">
      <caption class="sr-only">Yearly charging cost on each option</caption>
      <thead><tr><th scope="col">Charging at home on</th><th scope="col">A year</th><th scope="col">Per 100 km</th></tr></thead>
      <tbody>
        ${rows.map((r) => `<tr${r.mine ? ' class="is-now"' : ""}><th scope="row">${r.href ? `<a href="${esc(r.href)}">${esc(r.label)}</a>` : esc(r.label)}<span>${r.rate.toFixed(1)}c/kWh at home${pubKwh ? `, plus ${eur(pubCost)} public` : ""}</span></th><td>${eur(r.total)}</td><td>€${r.per100.toFixed(2)}</td></tr>`).join("")}
        <tr><th scope="row">Public chargers only<span>${pubRate}c/kWh, ${esc(plans.public_charging.label)}</span></th><td>${eur(allPublic)}</td><td>€${(allPublic / (v.km / 100)).toFixed(2)}</td></tr>
      </tbody>
    </table>
    <details class="cmp-more">
      <summary>How we worked it out</summary>
      <p>For every day from ${esc(longDay(days[0].first))} to ${esc(longDay(days.at(-1).first))} we charged your car in the cheapest half hours between 22:00 and 08:00 on each dynamic plan, using the real market price plus the supplier's base rate and 9% VAT. Smart chargers and most car apps can do this automatically.</p>
      <p>This is the cost of charging only. Standing charges and the PSO levy are left out because you pay them anyway. Public charging uses ${esc(plans.public_charging.label)} prices (<a href="${esc(plans.public_charging.source)}" target="_blank" rel="noopener">source</a>), standard ${plans.public_charging.standard}c and fast ${plans.public_charging.fast}c per kWh.</p>
      <p>To see whether a dynamic plan suits your whole home, not just the car, use the <a href="calculator.html">plan comparison</a>.</p>
    </details>
    <p class="fine">An estimate, not financial advice. Check current rates before you switch.</p>`;
}

function restore() {
  let saved = {};
  try { saved = JSON.parse(store.get("ie-ev") || "{}"); } catch {}
  const v = { ...DEFAULTS, ...saved };
  for (const [k, val] of Object.entries(v)) {
    if (k === "pub") { for (const r of form.querySelectorAll('input[name="pub"]')) r.checked = r.value === val; continue; }
    if (form.elements[k]) form.elements[k].value = val;
  }
}
function save() { store.set("ie-ev", JSON.stringify(read())); }
