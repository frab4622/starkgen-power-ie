// UK EV charging: car-only cost on every tariff, for your area, from real prices since April.
import { loadRegion, mountRegionBar, isCarWindow, pounds, pence, esc, store, longDay } from "./uk.js";

const $ = (s) => document.querySelector(s);
const DEFAULTS = { miles: 8000, eff: 3.5, home: 90, kw: 7, rate: 26.32 };
const form = $("#ev-form"), out = $("#ev-result");
let region = null;
restore();
form.addEventListener("input", () => { save(); render(); });
form.addEventListener("submit", (e) => e.preventDefault());
mountRegionBar($("#uk-region"), (r) => { region = r; out.innerHTML = `<p class="cmp-wait">Loading every half hour since April for your area…</p>`; render(); });

const read = () => { const n = (k) => Number(form.elements[k].value); return { miles: n("miles"), eff: n("eff"), home: n("home"), kw: n("kw"), rate: n("rate") }; };

async function render() {
  const v = read();
  $("#ev-home-val").textContent = `${v.home}%`;
  if (!region) return;
  if (!(v.miles > 0 && v.eff > 0 && v.kw > 0 && v.rate > 0)) { out.innerHTML = `<p class="cmp-wait">Fill in your driving and your current rate.</p>`; return; }
  let data; try { data = await loadRegion(region); } catch (e) { out.innerHTML = `<p class="fine">${esc(e.message)}</p>`; return; }
  const { days, tariffs, cfg } = data, vat = 1 + cfg.vat;
  const kwh = v.miles / v.eff * v.home / 100, perNight = kwh / 365;
  const slots = Math.max(1, Math.ceil(perNight / v.kw * 2));
  const rows = tariffs.map((t) => {
    let cost = 0;
    for (const d of days) {
      if (t.evRate != null) { cost += perNight * t.evRate; continue; }
      const unit = t.unitsFor(d).filter((_, k) => isCarWindow(d.slots[k].i)).sort((a, b) => a - b);
      const n = Math.min(slots, unit.length);
      cost += perNight * unit.slice(0, n).reduce((a, b) => a + b, 0) / n;
    }
    const year = cost / 100 * vat * 365 / days.length;
    return { t, year, rate: year / kwh * 100 };
  });
  rows.push({ t: { id: "", name: "Your current rate", own: true }, year: kwh * v.rate / 100, rate: v.rate });
  rows.sort((a, b) => a.year - b.year);
  const best = rows[0], mine = rows.find((r) => r.t.own);
  const nm = (t) => `${t.supplier && t.supplier !== "Octopus Energy" ? esc(t.supplier) + " " : ""}${esc(t.name)}`;
  out.innerHTML = `
    <h2 class="cmp-h">Your charging costs</h2>
    <p class="cmp-verdict ${best.t.own ? "even" : "save"}">${best.t.own ? `Your current rate is the cheapest way to charge: about ${pounds(mine.year)} a year.` : `${nm(best.t)} would charge your car for about ${pounds(best.year)} a year, ${pounds(mine.year - best.year)} less than your current rate.`}</p>
    <p class="cmp-range">About ${Math.round(kwh).toLocaleString("en-GB")} kWh a year at home, ${perNight.toFixed(1)} kWh a night (${slots / 2} ${slots === 2 ? "hour" : "hours"} on your charger).</p>
    <table class="cmp-table"><caption class="sr-only">Yearly home charging cost on each tariff</caption>
      <thead><tr><th scope="col">Charging on</th><th scope="col">A year</th><th scope="col">Per 100 miles</th></tr></thead>
      <tbody>${rows.map((r) => `<tr${r.t.own ? ' class="is-now"' : ""}><th scope="row">${r.t.id ? `<a href="plans/${esc(r.t.id)}.html">${nm(r.t)}</a>` : nm(r.t)}<span>${pence(r.rate)}/kWh${r.t.national ? ", national rates" : ""}</span></th><td>${pounds(r.year)}</td><td>£${(r.year / (v.miles * v.home / 100 / 100)).toFixed(2)}</td></tr>`).join("")}</tbody>
    </table>
    <details class="cmp-more"><summary>How we worked it out</summary>
      <p>For every day from ${esc(longDay(days[0].first))} to ${esc(longDay(days.at(-1).first))} we charged your car in the cheapest half hours between 22:00 and 08:00 on each tariff, using real Agile prices and each tariff's current rates for your area. EV tariffs with a set off-peak rate charge at that rate.</p>
      <p>This is the car only. EV tariffs often charge more during the day, so check the whole home with the <a href="compare.html">tariff comparison</a>. ${esc(cfg.vat_note)} ${esc(cfg.others_note)}</p>
    </details>
    <p class="fine">An estimate, not financial advice.</p>`;
}
function restore() { let s = {}; try { s = JSON.parse(store.get("uk-ev") || "{}"); } catch {} for (const [k, v] of Object.entries({ ...DEFAULTS, ...s })) if (form.elements[k]) form.elements[k].value = v; }
function save() { store.set("uk-ev", JSON.stringify(read())); }
