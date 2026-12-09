// UK Today: Agile prices for your area, cheapest and greenest hours.
import { loadConfig, mountRegionBar, agileRecent, carbonForecast, localDay, hhmm, longDay, pence, esc } from "./uk.js";

const $ = (s) => document.querySelector(s);
let state = { data: null, carbon: null, view: "today", sel: null };

mountRegionBar($("#uk-region"), async (region) => {
  const cfg = await loadConfig();
  $("#kicker").textContent = `Agile Octopus prices, ${cfg.regions[region]}`;
  $("#verdict").textContent = "Loading prices…";
  try {
    const [data, carbon] = await Promise.all([agileRecent(region), carbonForecast().catch(() => null)]);
    state.data = data; state.carbon = carbon; state.cfg = cfg;
    render();
  } catch (e) { $("#verdict").textContent = "Prices couldn't load right now."; $("#now").textContent = e.message; }
});

for (const b of document.querySelectorAll("[data-view]")) b.addEventListener("click", () => { state.view = b.dataset.view; state.sel = null; render(); });

function windowOf(list, n, key) {
  let best = null;
  for (let i = 0; i + n <= list.length; i++) {
    const slice = list.slice(i, i + n);
    if (slice.some((x, k) => k && x.t - slice[k - 1].t !== 1800e3)) continue;
    const avg = slice.reduce((s, x) => s + key(x), 0) / n;
    if (!best || avg < best.avg) best = { i, avg, a: slice[0], b: slice[n - 1] };
  }
  return best;
}

function render() {
  const { rates, svt } = state.data, now = new Date(), vat = 1 + state.cfg.vat;
  const today = localDay(now), tomorrow = localDay(new Date(now.getTime() + 864e5));
  const current = rates.find((r) => r.t <= now && r.end > now);
  const ahead = rates.filter((r) => r.end > now);
  const best = windowOf(ahead, 6, (x) => x.p);
  if (best) {
    $("#verdict").textContent = `Cheapest 3 hours: ${hhmm(best.a.t)} to ${hhmm(best.b.end)}${localDay(best.a.t) === today ? " today" : " tomorrow"}`;
  } else $("#verdict").textContent = "Tomorrow's prices come out around 4pm.";
  $("#now").innerHTML = current
    ? `Right now: <b>${pence(current.p * vat)}</b> a kWh${svt ? `, against ${pence(svt * vat)} on the standard variable tariff` : ""}. Average over those 3 hours: ${best ? pence(best.avg * vat) : "–"}.`
    : "";
  const hasTomorrow = rates.some((r) => localDay(r.t) === tomorrow);
  $("[data-view=tomorrow]").disabled = !hasTomorrow;
  if (!hasTomorrow && state.view === "tomorrow") state.view = "today";
  for (const b of document.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", String(b.dataset.view === state.view));
  const day = state.view === "today" ? today : tomorrow;
  const list = rates.filter((r) => localDay(r.t) === day);
  $("#chart-title").textContent = state.view === "today" ? "Today, every half hour" : "Tomorrow, every half hour";
  chart(list, current, svt);
  // greenest
  const g = state.carbon && windowOf(state.carbon.filter((c) => c.t > new Date(now - 1800e3)).slice(0, 48), 6, (x) => x.g);
  $("#green").innerHTML = g
    ? `<span class="pw-when">${hhmm(g.a.t)} to ${hhmm(new Date(g.b.t.getTime() + 1800e3))}${localDay(g.a.t) === today ? " today" : " tomorrow"}</span><span class="fine">Around ${Math.round(g.avg)} g of CO₂ per kWh, forecast by NESO for your area.</span>`
    : `<span class="fine">The carbon forecast isn't available right now.</span>`;
  $("#svt").innerHTML = svt ? `<span class="pw-when">${pence(svt * vat)} a kWh</span><span class="fine">Flexible Octopus in your area, one price all day. The price cap from 1 January is ${state.cfg.cap.next.unit}p (GB average).</span>` : "";
  const tbl = list.map((r) => `<tr${r === current ? ' class="is-now"' : ""}><td>${hhmm(r.t)}</td><td>${pence(r.p * vat)}</td></tr>`).join("");
  $("#table").innerHTML = `<thead><tr><th>Starts</th><th>Price a kWh</th></tr></thead><tbody>${tbl}</tbody>`;
}

function chart(list, current, svt) {
  const el = $("#chart");
  if (!list.length) { el.innerHTML = `<p class="pw-empty">No prices for this day yet.</p>`; return; }
  const vat = 1 + state.cfg.vat, vals = list.map((r) => r.p * vat);
  const sorted = [...vals].sort((a, b) => a - b), lo = sorted[Math.floor(vals.length / 3)], hi = sorted[Math.floor(vals.length * 2 / 3)];
  const max = Math.max(...vals, svt ? svt * vat : 0, 1), min = Math.min(0, ...vals);
  const W = 720, H = 260, pad = 30, bw = (W - pad) / list.length, y = (v) => 10 + (H - 40) * (1 - (v - min) / (max - min));
  const bars = list.map((r, k) => {
    const v = vals[k], cls = r === current ? "now" : v <= lo ? "cheap" : v >= hi ? "pricey" : "normal";
    const top = Math.min(y(v), y(0)), h = Math.max(Math.abs(y(0) - y(v)), 1.5);
    return `<rect class="b ${cls}" x="${(pad + k * bw + 1).toFixed(1)}" y="${top.toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="2"><title>${hhmm(r.t)}: ${pence(v)}</title></rect>`;
  }).join("");
  const ticks = [0, 12, 24, 36].filter((i) => i < list.length).map((i) => `<text class="ax" x="${pad + i * bw}" y="${H - 6}">${hhmm(list[i].t)}</text>`).join("");
  const grid = [0, max / 2, max].map((v) => `<line class="g" x1="${pad}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="0" y="${y(v) + 4}">${Math.round(v)}p</text>`).join("");
  const line = svt ? `<line x1="${pad}" x2="${W}" y1="${y(svt * vat)}" y2="${y(svt * vat)}" stroke="#121215" stroke-width="1.5" stroke-dasharray="5 4"/>` : "";
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Agile prices every half hour">${grid}${bars}${line}${ticks}</svg>`;
}
