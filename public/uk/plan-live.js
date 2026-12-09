// UK tariff page: this tariff's current rates for your area.
import { loadRegion, pence, esc, hhmm } from "./uk.js";

export async function showRates(el, id, region) {
  el.innerHTML = `<p class="fine">Loading rates for your area…</p>`;
  try {
    const { tariffs, days, cfg } = await loadRegion(region);
    const t = tariffs.find((x) => x.id === id);
    if (!t) { el.innerHTML = `<p class="fine">This tariff isn't available in your area right now.</p>`; return; }
    const vat = 1 + cfg.vat, d = days.findLast((x) => x.slots.length >= 46) || days.at(-1), units = t.unitsFor(d).map((u) => u * vat);
    const sc = (t.standingFor ? t.standingFor(d) : t.standing) * vat;
    let rows = "";
    if (id === "agile-octopus") {
      const recent = days.slice(-30).flatMap((x) => x.slots.map((s) => s.p * vat));
      rows = `<tr><th scope="row">Average over the last 30 days</th><td>${pence(recent.reduce((a, b) => a + b, 0) / recent.length)}</td></tr>
              <tr><th scope="row">Lowest half hour, last 30 days</th><td>${pence(Math.min(...recent))}</td></tr>
              <tr><th scope="row">Highest half hour, last 30 days</th><td>${pence(Math.max(...recent))}</td></tr>`;
    } else {
      // group consecutive half hours with the same rate
      const blocks = [];
      d.slots.forEach((s, k) => { const u = units[k]; const last = blocks.at(-1); if (last && Math.abs(last.u - u) < 1e-6) last.to = s.t + 1800e3; else blocks.push({ u, from: s.t, to: s.t + 1800e3 }); });
      rows = blocks.length === 1 ? `<tr><th scope="row">Unit rate, all day</th><td>${pence(blocks[0].u)}</td></tr>`
        : blocks.map((b) => `<tr><th scope="row">${hhmm(new Date(b.from))} to ${hhmm(new Date(b.to))}</th><td>${pence(b.u)}</td></tr>`).join("");
      if (t.evRate != null && id === "intelligent-octopus-go") rows += `<tr><th scope="row">Smart car charging, any time Octopus schedules it</th><td>${pence(t.evRate * vat)}</td></tr>`;
    }
    rows += `<tr><th scope="row">Standing charge</th><td>${pence(sc)} a day</td></tr>`;
    el.innerHTML = `<table class="plan-rates">${rows}</table><p class="fine">${t.national ? "National rates as published in August 2026, 5% VAT taken off. " : "Octopus's current rates for your area. "}${esc(cfg.vat_note)}</p>`;
  } catch (e) { el.innerHTML = `<p class="fine">${esc(e.message)}</p>`; }
}
