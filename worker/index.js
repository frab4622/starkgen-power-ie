// StarkGen: this Worker serves the website (files in /public, handled by
// Cloudflare before this code runs) AND fetches Irish day-ahead electricity
// prices from SEMOpx every hour, saving them in Supabase.
//
// Settings (Worker > Settings > Variables and Secrets):
//   SUPABASE_URL         e.g. https://osokltdozdvgcidsjpjq.supabase.co   (Text)
//   SUPABASE_SECRET_KEY  your Supabase SECRET key (sb_secret_...)       (Secret)
//   RUN_KEY              any long random word, for the manual run link  (Secret)
// Hourly schedule is set in wrangler.jsonc (triggers.crons).

// SEMO publishes the same reports on two hosts; we try them in order.
const HOSTS = ["https://reports.sem-o.com", "https://reports.semopx.com"];
const DA_PREFIX = "MarketResult_SEM-DA_PWR-MRC-D+1";
const ZONE = "ROI-DA";
const HEADERS = {
  Accept: "*/*",
  Origin: "https://www.sem-o.com",
  Referer: "https://www.sem-o.com/market-data/static-reports/",
  "User-Agent": "Mozilla/5.0 (compatible; StarkGenPower/1.0; +https://starkgen.app/ie/)",
};

export default {
  // Every hour: newest 3 days, plus 3 older days in rotation, so the last
  // ~5 weeks fill in by themselves within half a day (and stay filled).
  async scheduled(event, env, ctx) {
    const slot = new Date(event.scheduledTime || Date.now()).getUTCHours() % 11; // 0..10
    ctx.waitUntil(run(env, 3, { extraFrom: 3 + slot * 3, extraCount: 3 }));
  },

  // Manual run: https://starkgen.app/run?key=RUN_KEY&days=10  (older: add &from=10, &from=20)
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/run") {
      if (!env.RUN_KEY || url.searchParams.get("key") !== env.RUN_KEY) {
        return new Response("Wrong or missing key", { status: 403 });
      }
      // Free plan: max 50 outside requests per run, so at most 10 days per manual run.
      // Use &from=10, &from=20 … to load older days.
      const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 3, 1), 10);
      const from = Math.min(Math.max(Number(url.searchParams.get("from")) || 0, 0), 60);
      try {
        return Response.json(from ? await run(env, 0, { extraFrom: from, extraCount: days }) : await run(env, days));
      } catch (err) {
        return Response.json({ ok: false, error: String(err.message || err) }, { status: 500 });
      }
    }
    if (url.pathname === "/run/status") {
      const ok = (v) => (v ? "set" : "MISSING");
      return new Response(
        `StarkGen Power price fetcher is running.\nSUPABASE_URL: ${ok(env.SUPABASE_URL)}\nSUPABASE_SECRET_KEY: ${ok(env.SUPABASE_SECRET_KEY)}\nRUN_KEY: ${ok(env.RUN_KEY)}\n`,
        { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    if (url.pathname === "/run/probe") {
      const out = {};
      const variants = {
        ec: "@https://api.energy-charts.info/v2/price?bzn=IE(SEM)&start=2026-12-06&end=2026-12-07",
        dateFilter: "DPuG_ID=EA-001&ResourceName=MarketResult_SEM-DA_PWR-MRC-D%2B1&Date=%3E=2026-03-01%3C=2026-03-04&page_size=10&sort_by=PublishTime&order_by=ASC",
      };
      for (const [k, qs] of Object.entries(variants)) {
        try {
          const res = await fetch(qs.startsWith("@") ? qs.slice(1) : `${HOSTS[0]}/api/v1/documents/static-reports?${qs}`, { headers: HEADERS });
          const t = await res.text();
          let j = null; try { j = JSON.parse(t); } catch {}
          if (k === "ec") { out[k] = { http: res.status, raw: t.slice(0, 600), keys: j && Object.keys(j), n: j && (j.unix_seconds || j.data || []).length, lic: j && (j.license || j.license_info), last: j && j.unix_seconds && new Date(j.unix_seconds.slice(-1)[0]*1000).toISOString(), first: j && j.unix_seconds && new Date(j.unix_seconds[0]*1000).toISOString(), step: j && j.unix_seconds && (j.unix_seconds[1]-j.unix_seconds[0]) }; continue; }
          const items = (j && j.items) || [];
          out[k] = { http: res.status, pagination: j ? j.pagination && j.pagination.totalItems : t.slice(0, 150),
            n: items.length, names: items.slice(0, 5).map(i => [i.ResourceName, i.Date, i.PublishTime]),
            daCount: items.filter(i => (i.ResourceName || "").startsWith(DA_PREFIX)).length,
            lastDA: items.filter(i => (i.ResourceName || "").startsWith(DA_PREFIX)).slice(-1).map(i => i.ResourceName)[0] };
        } catch (e) { out[k] = String(e); }
      }
      return Response.json(out);
    }
    if (url.pathname === "/run/check") {
      return Response.json(await check(env));
    }
    return new Response("Page not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  },
};

// Fetch the latest `days` day-ahead result files and upsert their ROI prices.
async function run(env, days, { extraFrom = 0, extraCount = 0 } = {}) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY in the Worker's Variables and Secrets");
  }
  const params = new URLSearchParams({
    DPuG_ID: "EA-001",
    sort_by: "PublishTime",
    order_by: "DESC",
    page_size: String(Math.min(Math.max(days, extraFrom + extraCount) * 6, 300)),
  });
  // Find a host that answers
  let listing = null, base = null;
  const tried = [];
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/api/v1/documents/static-reports?${params}`, { headers: HEADERS });
      if (!res.ok) { tried.push(`${host}: HTTP ${res.status} ${(await res.text()).slice(0, 120)}`); continue; }
      listing = await res.json();
      base = (listing.resourceBaseUri || `${host}/documents`).replace(/\/$/, "");
      break;
    } catch (err) {
      tried.push(`${host}: ${err.message || err}`);
    }
  }
  if (!listing) throw new Error(`SEMO not reachable. ${tried.join(" | ")}`);
  const all = (listing.items || []).filter((i) => i.ResourceName && i.ResourceName.startsWith(DA_PREFIX));
  const files = all.slice(0, days);
  if (extraCount) files.push(...all.slice(Math.max(extraFrom, days), extraFrom + extraCount));
  if (!files.length) throw new Error("No day-ahead result files found");

  const rows = new Map(); // start_utc -> row (newest file wins)
  const report = [];
  for (const f of files.reverse()) { // oldest first, so newer files overwrite
    const res = await fetch(`${base}/${f.ResourceName}`, { headers: HEADERS });
    if (!res.ok) { report.push({ file: f.ResourceName, error: `HTTP ${res.status}` }); continue; }
    try {
      const prices = parseDayAhead(await res.text(), ZONE);
      for (const p of prices) {
        rows.set(p.start_utc, { ...p, source_file: f.ResourceName, fetched_at: new Date().toISOString() });
      }
      report.push({ file: f.ResourceName, periods: prices.length });
    } catch (err) {
      report.push({ file: f.ResourceName, error: String(err.message || err) });
    }
  }

  const payload = [...rows.values()];
  if (payload.length) await upsert(env, payload);
  return { ok: true, saved: payload.length, files: report };
}

// Read-only self-test: can we reach SEMO, read one file, and use the Supabase key?
// Shows no secrets and saves nothing.
async function check(env) {
  const out = {};
  const params = new URLSearchParams({ DPuG_ID: "EA-001", sort_by: "PublishTime", order_by: "DESC", page_size: "12" });
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/api/v1/documents/static-reports?${params}`, { headers: HEADERS });
      const text = await res.text();
      const r = { http: res.status };
      if (res.ok) {
        const j = JSON.parse(text);
        const names = (j.items || []).map((i) => i.ResourceName);
        r.items = names.length;
        r.sample = names.slice(0, 4);
        r.base = j.resourceBaseUri;
        const da = names.find((n) => n && n.startsWith(DA_PREFIX));
        r.dayAheadFile = da || null;
        if (da) {
          const f = await fetch(`${(j.resourceBaseUri || `${host}/documents`).replace(/\/$/, "")}/${da}`, { headers: HEADERS });
          const body = await f.text();
          r.fileHttp = f.status;
          try { r.periods = parseDayAhead(body, ZONE).length; } catch (e) { r.parseError = String(e.message || e); r.fileStart = body.slice(0, 300); }
        }
      } else r.body = text.slice(0, 200);
      out[host] = r;
      if (r.periods) break;
    } catch (e) { out[host] = { error: String(e.message || e) }; }
  }
  try {
    const key = env.SUPABASE_SECRET_KEY || "";
    const headers = { apikey: key };
    if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
    out.keyType = key.startsWith("sb_secret_") ? "secret (good)" : key.startsWith("sb_publishable_") ? "publishable (WRONG, cannot write)" : key.startsWith("eyJ") ? "legacy JWT" : key ? "unknown format" : "missing";
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/ie_prices?select=start_utc&limit=1`, { headers });
    out.supabase = { http: res.status, body: res.ok ? "ok" : (await res.text()).slice(0, 200) };
  } catch (e) { out.supabase = { error: String(e.message || e) }; }
  return out;
}

// Parse a SEMOpx EA-001 day-ahead results file.
// Semicolon separated, decimal commas. Relevant block:
//   Market;ROI-DA
//   Index prices;30;EUR
//   2026-11-30T23:00:00Z;2026-11-30T23:30:00Z;...
//   180,00;175,00;...
function parseDayAhead(text, zone) {
  const lines = text.split(/\r?\n/);
  const cells = (line) => line.trim().replace(/;$/, "").split(";").map((c) => c.trim());
  const num = (s) => Number(String(s).replace(",", "."));
  let market = null;
  for (let i = 0; i < lines.length; i++) {
    const c = cells(lines[i]);
    if (!c[0]) continue;
    if (c[0] === "Market" && c.length > 1) market = c[1];
    else if (c[0] === "Index prices" && c[c.length - 1] === "EUR" && market === zone) {
      const minutes = parseInt(c[1], 10) || 30;
      const times = cells(lines[i + 1] || "");
      const prices = cells(lines[i + 2] || "").map(num);
      if (times.length !== prices.length) throw new Error(`${times.length} times but ${prices.length} prices`);
      return times.map((t, k) => {
        const d = new Date(t);
        if (isNaN(d) || !isFinite(prices[k])) throw new Error(`Bad value at ${t}`);
        return { start_utc: d.toISOString(), minutes, price_eur_mwh: Math.round(prices[k] * 100) / 100 };
      });
    }
  }
  throw new Error(`No EUR index prices for ${zone}`);
}

async function upsert(env, rows) {
  const key = env.SUPABASE_SECRET_KEY;
  const headers = {
    apikey: key,
    "Content-Type": "application/json",
    Prefer: "resolution=merge-duplicates,return=minimal",
  };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`; // legacy service_role key
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/ie_prices?on_conflict=start_utc`, {
    method: "POST",
    headers,
    body: JSON.stringify(rows),
  });
  if (!res.ok) throw new Error(`Supabase HTTP ${res.status}: ${await res.text()}`);
}
