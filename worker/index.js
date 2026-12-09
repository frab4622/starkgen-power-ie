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

const LIST_PREFIX = "MarketResult_SEM-DA_PWR-MRC-D";
const PER_PAGE = 6;          // days per page of the SEMO listing
const BACKFILL_PAGES = 61;   // 61 pages x 6 days = about 1 year of history

export default {
  // Every hour: the newest 6 days (includes today and tomorrow once published),
  // plus one older page of 6 days in rotation, so a full year fills in
  // within ~2.5 days and stays filled.
  async scheduled(event, env, ctx) {
    const hour = Math.floor((event.scheduledTime || Date.now()) / 3600000);
    ctx.waitUntil(run(env, [1, 2 + (hour % BACKFILL_PAGES)]));
  },

  // Manual run: https://starkgen.app/run?key=RUN_KEY            newest 6 days
  //             https://starkgen.app/run?key=RUN_KEY&page=5     an older batch (page 1 = newest)
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/run") {
      if (!env.RUN_KEY || url.searchParams.get("key") !== env.RUN_KEY) {
        return new Response("Wrong or missing key", { status: 403 });
      }
      const page = Math.min(Math.max(parseInt(url.searchParams.get("page"), 10) || 1, 1), 70);
      try {
        return Response.json(await run(env, [page]));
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
    if (url.pathname.startsWith("/uk/api/")) {
      return ukProxy(url);
    }
    if (url.pathname === "/run/check") {
      return Response.json(await check(env));
    }
    return new Response("Page not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  },
};

// One page of the day-ahead result list, newest first. Includes files SEMO
// has not yet moved to its public archive (that's how today/tomorrow appear).
async function listPage(page) {
  const params = new URLSearchParams({
    DPuG_ID: "EA-001",
    ResourceName: LIST_PREFIX,
    ExcludeDelayedPublication: "0",
    sort_by: "Date",
    order_by: "DESC",
    page_size: String(PER_PAGE),
    page: String(page),
  });
  const tried = [];
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/api/v1/documents/static-reports?${params}`, { headers: HEADERS });
      if (!res.ok) { tried.push(`${host}: HTTP ${res.status}`); continue; }
      const j = await res.json();
      return { host, items: (j.items || []).filter((i) => (i.ResourceName || "").startsWith(DA_PREFIX)), total: j.pagination && j.pagination.totalItems };
    } catch (err) {
      tried.push(`${host}: ${err.message || err}`);
    }
  }
  throw new Error(`SEMO not reachable. ${tried.join(" | ")}`);
}

// Download one result file as JSON and pull out the ROI half-hourly prices.
async function readFile(host, item) {
  const res = await fetch(`${host}/api/v1/documents/${item._id}`, { headers: HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseDayAheadJson(await res.json(), ZONE);
}

async function run(env, pages) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY in the Worker's Variables and Secrets");
  }
  const rows = new Map(); // start_utc -> row
  const report = [];
  for (const page of pages) {
    const { host, items } = await listPage(page);
    for (const item of items.slice().reverse()) { // oldest first, newer files overwrite
      try {
        const prices = await readFile(host, item);
        for (const p of prices) rows.set(p.start_utc, { ...p, source_file: item.ResourceName, fetched_at: new Date().toISOString() });
        report.push({ file: item.ResourceName, periods: prices.length });
      } catch (err) {
        report.push({ file: item.ResourceName, error: String(err.message || err) });
      }
    }
  }
  const payload = [...rows.values()];
  if (payload.length) await upsert(env, payload);
  return { ok: true, pages, saved: payload.length, files: report };
}

// Read-only self-test: SEMO reachable, newest file readable, Supabase usable,
// and what is stored so far. Shows no secrets and saves nothing.
async function check(env) {
  const out = {};
  try {
    const { host, items, total } = await listPage(1);
    out.semo = { host, filesAvailable: total, newest: items.slice(0, 3).map((i) => i.ResourceName) };
    if (items[0]) {
      let prices;
      try { prices = await readFile(host, items[0]); }
      catch (e) {
        const raw = await (await fetch(`${host}/api/v1/documents/${items[0]._id}`, { headers: HEADERS })).text();
        out.semo.parseError = String(e.message || e); out.semo.sample = raw.slice(0, 400);
        return out;
      }
      out.semo.newestFile = { periods: prices.length, from: prices[0] && prices[0].start_utc, to: prices.at(-1) && prices.at(-1).start_utc };
    }
  } catch (e) { out.semo = { error: String(e.message || e) }; }
  try {
    const key = env.SUPABASE_SECRET_KEY || "";
    const headers = { apikey: key };
    if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
    const q = (qs, extra = {}) => fetch(`${env.SUPABASE_URL}/rest/v1/ie_prices?${qs}`, { headers: { ...headers, ...extra } });
    const r1 = await q("select=start_utc&order=start_utc.desc&limit=1", { Prefer: "count=exact" });
    if (!r1.ok) throw new Error(`HTTP ${r1.status}: ${(await r1.text()).slice(0, 200)}`);
    const latest = (await r1.json())[0];
    const range = r1.headers.get("content-range") || "";
    const r2 = await q("select=start_utc&order=start_utc.asc&limit=1");
    const oldest = (await r2.json())[0];
    const count = Number(range.split("/")[1]) || 0;
    out.stored = { halfHours: count, days: Math.round(count / 48), oldest: oldest && oldest.start_utc, newest: latest && latest.start_utc };
  } catch (e) { out.stored = { error: String(e.message || e) }; }
  return out;
}

// SEMO result document (JSON): a list of blocks, each a list of rows, e.g.
//   [["Market","ROI-DA"], ["Index prices",30,"EUR"], ["2026-12-05T23:00:00Z", ...], [215.9, ...], ...]
function parseDayAheadJson(doc, zone) {
  // Find every list whose first row is ["Market", zone], however deeply nested.
  const blocks = [];
  const walk = (node, depth) => {
    if (depth > 6 || node === null || typeof node !== "object") return;
    if (Array.isArray(node) && Array.isArray(node[0]) && node[0][0] === "Market" && node[0][1] === zone) { blocks.push(node); return; }
    for (const v of Array.isArray(node) ? node : Object.values(node)) walk(v, depth + 1);
  };
  walk(doc, 0);
  for (const block of blocks) {
    for (let r = 1; r < block.length; r++) {
      const row = block[r];
      if (row && row[0] === "Index prices" && row[row.length - 1] === "EUR") {
        const minutes = Number(row[1]) || 30;
        const times = block[r + 1] || [], prices = block[r + 2] || [];
        if (times.length !== prices.length || !times.length) throw new Error(`${times.length} times but ${prices.length} prices`);
        return times.map((t, k) => {
          const d = new Date(t), v = Number(prices[k]);
          if (isNaN(d) || !isFinite(v)) throw new Error(`Bad value at ${t}`);
          return { start_utc: d.toISOString(), minutes, price_eur_mwh: Math.round(v * 100) / 100 };
        });
      }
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

// ---- UK: cached pass-through to open APIs (Octopus Energy, NESO carbon intensity) ----
// The browser does the parsing, so this stays well inside the free plan's CPU limit.
const UK_UPSTREAMS = {
  "/uk/api/octo/": { base: "https://api.octopus.energy/", allow: /^v1\/(products\/|industry\/grid-supply-points\/)/ },
  "/uk/api/carbon/": { base: "https://api.carbonintensity.org.uk/", allow: /^(regional|intensity)\// },
};
async function ukProxy(url) {
  const prefix = Object.keys(UK_UPSTREAMS).find((p) => url.pathname.startsWith(p));
  if (!prefix) return new Response("Not found", { status: 404 });
  const { base, allow } = UK_UPSTREAMS[prefix];
  const path = url.pathname.slice(prefix.length);
  if (!allow.test(path)) return new Response("Not allowed", { status: 400 });
  const target = base + path + url.search;
  // Recent prices change during the day; history and product details much less often.
  const ttl = /period_to=20(2[0-5]|26-0[4-9]|26-1[01])/.test(url.search) ? 86400 : 1800;
  const res = await fetch(target, { headers: { Accept: "application/json", "User-Agent": "starkgen.app (free, not-for-profit)" }, cf: { cacheTtl: ttl, cacheEverything: true } });
  const out = new Response(res.body, res);
  out.headers.set("Cache-Control", `public, max-age=${Math.min(ttl, 1800)}`);
  out.headers.set("Access-Control-Allow-Origin", "*");
  out.headers.delete("Set-Cookie");
  return out;
}
