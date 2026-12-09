import { loadPrices, loadSuppliers, localDay, hhmm, longDay, endOf, pay, cents, euro, tiers, cheapestWindow, esc, store } from "./power.js";

const $ = (s) => document.querySelector(s);
const APPLIANCES = [
  { name: "Washing machine", kwh: 1.0, hours: 2 },
  { name: "Dishwasher", kwh: 1.2, hours: 2 },
  { name: "Tumble dryer", kwh: 2.5, hours: 1.5 },
  { name: "Immersion, 1 hour", kwh: 3.0, hours: 1 },
  { name: "Car charge, 7 kW for 4 hours", kwh: 28, hours: 4 },
];

const state = { all: [], suppliers: [], supplier: null, day: "today", selected: null };

async function init() {
  const now = new Date();
  const from = new Date(now.getTime() - 30 * 3600e3);
  const to = new Date(now.getTime() + 54 * 3600e3);
  try {
    [state.all, state.suppliers] = await Promise.all([loadPrices(from, to), loadSuppliers()]);
  } catch (err) {
    $("#hero-kicker").textContent = "Prices couldn't load.";
    $("#hero-verdict").textContent = "Try again in a minute.";
    $("#hero-now").textContent = err.message;
    return;
  }
  const sel = $("#plan");
  for (const s of state.suppliers) {
    sel.insertAdjacentHTML("beforeend", `<option value="${esc(s.slug)}">${esc(s.name)}${s.plan_name ? " " + esc(s.plan_name) : ""} (incl. VAT)</option>`);
  }
  const saved = new URLSearchParams(location.search).get("plan") || store.get("ie-plan");
  if (saved && state.suppliers.some(s => s.slug === saved)) { sel.value = saved; state.supplier = state.suppliers.find(s => s.slug === saved); }
  sel.addEventListener("change", () => {
    state.supplier = state.suppliers.find(s => s.slug === sel.value) || null;
    store.set("ie-plan", sel.value);
    render();
  });
  document.querySelectorAll("[data-day]").forEach(b => b.addEventListener("click", () => {
    state.day = b.dataset.day; state.selected = null;
    document.querySelectorAll("[data-day]").forEach(x => x.setAttribute("aria-pressed", x === b));
    render();
  }));
  render();
  setInterval(render, 5 * 60e3); // keep "now" fresh
  let lastW = innerWidth;
  addEventListener("resize", () => { if (Math.abs(innerWidth - lastW) > 80) { lastW = innerWidth; render(); } });
}

function days() {
  const now = new Date();
  const today = localDay(now);
  const tomorrow = localDay(new Date(now.getTime() + 24 * 3600e3));
  return {
    now, today, tomorrow,
    todayList: state.all.filter(p => localDay(p.t) === today),
    tomorrowList: state.all.filter(p => localDay(p.t) === tomorrow),
  };
}

const price = (p) => pay(p.c, state.supplier, p.t);

function render() {
  const d = days();
  const current = state.all.find(p => p.t <= d.now && endOf(p) > d.now);
  const upcoming = state.all.filter(p => endOf(p) > d.now); // now onwards, incl. tomorrow if published
  const list = state.day === "today" ? d.todayList : d.tomorrowList;
  const unit = state.supplier ? "per kWh incl. VAT" : "per kWh, market price ex VAT";

  // Hero: the cheapest 3 hours still ahead
  const win = cheapestWindow(upcoming, 6, price);
  if (win) {
    const a = upcoming[win.i], b = upcoming[win.i + 5];
    const sameDay = localDay(a.t) === d.today;
    $("#hero-kicker").textContent = `Cheapest 3 hours ${sameDay ? "left today" : "coming up"}, ${longDay(a.t)}`;
    $("#hero-verdict").textContent = `${hhmm(a.t)} to ${hhmm(endOf(b))}${sameDay ? "" : " tomorrow"}`;
  } else {
    $("#hero-kicker").textContent = "Today's prices";
    $("#hero-verdict").textContent = "Prices arrive around 2pm";
  }
  if (current) {
    const tierOf = tiers(d.todayList.map(price));
    const t = tierOf(price(current));
    const word = { cheap: "cheap", normal: "average", pricey: "expensive" }[t];
    $("#hero-now").innerHTML = `Right now: <b class="t-${t}">${cents(price(current))}</b> ${unit}. That's <b>${word}</b> for today.` +
      (d.tomorrowList.length ? "" : " Tomorrow's prices aren't out yet; they're usually published around 2pm.");
  } else {
    $("#hero-now").textContent = "The current price isn't available yet.";
  }

  // Chart
  const tomorrowBtn = document.querySelector('[data-day="tomorrow"]');
  tomorrowBtn.disabled = !d.tomorrowList.length;
  tomorrowBtn.title = d.tomorrowList.length ? "" : "Published around 2pm";
  if (state.day === "tomorrow" && !d.tomorrowList.length) state.day = "today";
  drawChart(state.day === "today" ? d.todayList : d.tomorrowList, current, unit);

  // Appliances
  const ahead = upcoming;
  $("#appliances").innerHTML = APPLIANCES.map(a => {
    const n = Math.round(a.hours * 2);
    const w = cheapestWindow(ahead, n, price);
    if (!w || ahead.length < n) return `<li><b>${a.name}</b><span class="fine">Not enough prices published yet.</span></li>`;
    const perSlot = a.kwh / n;
    const best = w.avg * n * perSlot / 100;
    const nowCost = ahead.slice(0, n).reduce((s, p) => s + price(p), 0) * perSlot / 100;
    const start = ahead[w.i].t;
    const isNow = w.i === 0;
    const startLabel = isNow ? "now" : `${hhmm(start)}${localDay(start) === d.today ? "" : " tomorrow"}`;
    return `<li>
      <b>${a.name}</b>
      <span class="pw-when">Start ${startLabel}</span>
      <span class="fine">${state.supplier ? `Costs about ${euro(best)}. ` : ""}${isNow ? "Now is the cheapest time." : `Saves about ${euro(nowCost - best)} compared with now.`}</span>
    </li>`;
  }).join("");
  $("#best-note").textContent = state.supplier
    ? "Typical appliance use, at your plan's price incl. VAT. Standing charge not included."
    : "Typical appliance use. Savings use the market part of the price, before VAT; pick your plan above for full costs.";

  // Table
  $("#table").innerHTML = list.length ? `<table><thead><tr><th>Time</th><th>Price</th></tr></thead><tbody>${
    list.map(p => `<tr${p === current ? ' class="is-now"' : ""}><td>${hhmm(p.t)} to ${hhmm(endOf(p))}</td><td>${cents(price(p))}</td></tr>`).join("")
  }</tbody></table>` : `<p class="fine">No prices for this day yet.</p>`;
}

function drawChart(list, current, unit) {
  const box = $("#chart");
  if (!list.length) { box.innerHTML = `<p class="pw-empty">No prices for this day yet. Tomorrow's prices are usually published around 2pm.</p>`; return; }
  const vals = list.map(price);
  const tierOf = tiers(vals);
  const narrow = box.clientWidth < 600;
  const W = narrow ? 480 : 960, H = narrow ? 340 : 300, padL = narrow ? 40 : 44, padB = 28, padT = 12;
  const every = narrow ? 6 : 3;
  const max = Math.max(...vals, 1), min = Math.min(0, ...vals);
  const y = (v) => padT + (max - v) / (max - min) * (H - padT - padB);
  const bw = (W - padL) / list.length;
  const zero = y(0);
  const ticks = niceTicks(min, max);
  const grid = ticks.map(t => `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="g"/><text x="${padL - 8}" y="${y(t) + 4}" class="ax" text-anchor="end">${t}c</text>`).join("");
  const bars = list.map((p, i) => {
    const v = vals[i], top = Math.min(y(v), zero), h = Math.max(Math.abs(y(v) - zero), 1.5);
    const cls = p === current ? "now" : tierOf(v);
    return `<rect x="${padL + i * bw + 1}" y="${top}" width="${Math.max(bw - 2, 1)}" height="${h}" class="b ${cls}${state.selected === i ? " sel" : ""}" data-i="${i}" tabindex="0" role="button" aria-label="${hhmm(p.t)}: ${cents(v)}"><title>${hhmm(p.t)} to ${hhmm(endOf(p))}: ${cents(v)}</title></rect>`;
  }).join("");
  const labels = list.map((p, i) => (hhmm(p.t).endsWith(":00") && Number(hhmm(p.t).slice(0, 2)) % every === 0)
    ? `<text x="${padL + i * bw}" y="${H - 8}" class="ax">${hhmm(p.t)}</text>` : "").join("");
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart of half-hourly prices, ${unit}">${grid}${bars}${labels}</svg>`;
  const show = (i) => {
    state.selected = i; const p = list[i];
    $("#readout").innerHTML = `<b>${hhmm(p.t)} to ${hhmm(endOf(p))}</b>: ${cents(vals[i])} ${unit}`;
    box.querySelectorAll("rect.sel").forEach(r => r.classList.remove("sel"));
    box.querySelector(`rect[data-i="${i}"]`)?.classList.add("sel");
  };
  box.querySelectorAll("rect.b").forEach(r => {
    r.addEventListener("click", () => show(Number(r.dataset.i)));
    r.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show(Number(r.dataset.i)); } });
  });
  if (state.selected != null && list[state.selected]) show(state.selected);
  else $("#readout").textContent = "Tap a bar to see its price.";
}

function niceTicks(min, max) {
  const span = max - min, step = span > 40 ? 10 : span > 20 ? 5 : span > 8 ? 2 : 1;
  const out = [];
  for (let t = Math.ceil(min / step) * step; t <= max; t += step) out.push(t);
  return out;
}

init();
