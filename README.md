# StarkGen website

Everything visitors see is in `public/`:

- `public/` — the news board (index.html, app.js, styles.css, terms.html…)
- `public/ie/` — StarkGen Power, Irish electricity prices
- `public/config.js` — Supabase keys and site switches

To change something: edit the file on GitHub and commit. Cloudflare redeploys automatically.

The hourly price fetcher lives in `worker/index.js`. Both deploy together as the Cloudflare Worker `starkgen-power-e`. Its secrets (SUPABASE_URL, SUPABASE_SECRET_KEY, RUN_KEY) are set in the Cloudflare dashboard, never in this repo.
