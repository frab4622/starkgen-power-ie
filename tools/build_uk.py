"""UK pages: Today, Compare, EV charging, tariffs overview and one page per tariff."""
import json, html
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "public"
UK = ROOT / "uk"
cfg = json.loads((UK / "plans.json").read_text())
esc = lambda s: html.escape(str(s), quote=True)
NAV = [("index.html", "Today"), ("compare.html", "Compare tariffs"), ("plans/", "Tariffs"), ("ev.html", "EV charging")]

def nav(current, prefix):
    out = [f'        <a href="{prefix}{"./" if h == "index.html" else h}"{" aria-current=\"page\"" if h == current else ""}>{l}</a>' for h, l in NAV]
    out.append(f'        <a href="{prefix}../ie/">Ireland</a>')
    return "\n".join(out)

def page(title, desc, canonical, prefix, current, main, script):
    return f"""<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{esc(title)}</title>
  <meta name="description" content="{esc(desc)}">
  <link rel="canonical" href="https://starkgen.app/{canonical}">
  <meta name="theme-color" content="#FFFFFF">
  <link rel="icon" href="{prefix}../favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://api.fontshare.com" crossorigin>
  <link href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="{prefix}../styles.css">
  <link rel="stylesheet" href="{prefix}../ie/power.css">
  <link rel="stylesheet" href="{prefix}uk.css">
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="masthead">
    <div class="masthead-inner">
      <div class="brand"><a class="wordmark" href="{prefix}../">StarkGen</a><span class="uk-flag">UK</span></div>
      <nav class="nav" aria-label="Main">
{nav(current, prefix)}
      </nav>
    </div>
  </header>
{main}
  <footer class="footer">
    <div class="footer-inner">
      <p class="footer-name">StarkGen</p>
      <p>A free, not-for-profit project. Octopus prices from the Octopus Energy public API. Carbon forecast: NESO Carbon Intensity API, CC BY 4.0. Price cap: Ofgem. Other suppliers' rates as published in August 2026. Estimates only, not financial advice.</p>
      <nav aria-label="More"><a href="{prefix}../ie/about.html#terms">Terms</a><a href="{prefix}../ie/about.html#privacy">Privacy</a><a href="{prefix}plans/">Tariffs</a></nav>
    </div>
  </footer>
{script}
</body>
</html>
"""

def today():
    main = """  <main id="main">
    <section class="pw-hero">
      <div class="pw-wrap">
        <div id="uk-region" class="uk-region uk-region-hero"></div>
        <p class="pw-kicker" id="kicker">Agile Octopus prices</p>
        <h1 class="pw-verdict" id="verdict">Enter your postcode to see today's cheapest hours</h1>
        <p class="pw-now" id="now"></p>
      </div>
    </section>
    <div class="pw-wrap pw-grid">
      <section class="pw-chart-card" aria-labelledby="chart-title">
        <div class="pw-chart-head">
          <h2 id="chart-title">Today, every half hour</h2>
          <div class="sort" role="group" aria-label="Day"><button type="button" data-view="today" aria-pressed="true">Today</button><button type="button" data-view="tomorrow" aria-pressed="false">Tomorrow</button></div>
        </div>
        <div class="pw-chart" id="chart"><p class="pw-empty">Waiting for your area…</p></div>
        <p class="pw-legend"><span class="sw cheap"></span> Cheapest third <span class="sw normal"></span> Middle <span class="sw pricey"></span> Priciest third <span class="sw now"></span> Now <span class="uk-dash"></span> Standard variable</p>
        <details class="pw-table"><summary>Every price as a table</summary><table id="table"></table></details>
      </section>
      <aside class="pw-side">
        <section class="pw-card"><h2>Greenest 3 hours</h2><p class="uk-stat" id="green"><span class="fine">Loading…</span></p></section>
        <section class="pw-card"><h2>Standard variable now</h2><p class="uk-stat" id="svt"></p></section>
        <section class="pw-card pw-card-quiet"><h2>Is Agile right for you?</h2><p>Agile is cheap when you can use power overnight or on windy days, and expensive from 4pm to 7pm. <a href="compare.html">Compare it with your current tariff</a> or see what your <a href="ev.html">car would cost to charge</a>.</p></section>
      </aside>
    </div>
  </main>"""
    return page("Agile Octopus prices today for your area, and the greenest hours | StarkGen",
                "Today's and tomorrow's Agile Octopus prices for your region, every half hour, with the cheapest and greenest times to use electricity.",
                "uk/", "", "index.html", main, '  <script type="module" src="today.js"></script>')

def compare():
    main = """  <main id="main" class="page">
    <h1 class="page-title">Would Agile or an EV tariff save you money?</h1>
    <p class="lede">We run your year through every half hour of real prices since April for your area, on Agile, Octopus's other tariffs and the main EV tariffs, and compare with what you pay now.</p>
    <div id="compare"></div>
  </main>"""
    return page("Agile Octopus vs the price cap vs EV tariffs: which is cheapest for you? | StarkGen",
                "Compare Agile Octopus, Octopus Go, Intelligent Octopus Go, Cosy and the main UK EV tariffs with your standard variable tariff, using real half-hourly prices for your area.",
                "uk/compare", "", "compare.html", main,
                '  <script type="module">import { mountCompare } from "./compare.js"; mountCompare(document.getElementById("compare"));</script>')

def ev():
    main = """  <main id="main" class="page">
    <div id="uk-region" class="uk-region"></div>
    <h1 class="page-title">What does charging your EV cost on each tariff?</h1>
    <p class="lede">Agile, Intelligent Octopus Go, E.ON Next Drive and more, against your current rate, worked out on real prices for your area since April.</p>
    <div class="calc">
      <form class="calc-form" id="ev-form" novalidate>
        <h2 class="cmp-h">Your driving</h2>
        <label for="ev-miles">Miles you drive a year</label>
        <p class="hint">Your MOT history or a year of odometer readings will tell you. 8,000 is only an example.</p>
        <input id="ev-miles" name="miles" type="number" inputmode="numeric" min="500" max="60000" step="500">
        <label for="ev-eff">Miles per kWh</label>
        <p class="hint">In your car's trip computer. Most electric cars do 3 to 4.</p>
        <input id="ev-eff" name="eff" type="number" inputmode="decimal" min="1" max="8" step="0.1">
        <label for="ev-home">Charged at home: <b id="ev-home-val"></b></label>
        <input id="ev-home" name="home" type="range" min="0" max="100" step="5">
        <label for="ev-kw">Your home charger, kW</label>
        <p class="hint">Most wall chargers are 7 kW. A 3-pin plug is about 2.3 kW.</p>
        <input id="ev-kw" name="kw" type="number" inputmode="decimal" min="1" max="22" step="0.1">
        <h2 class="cmp-h cmp-h-gap">What you pay now</h2>
        <label for="ev-rate">The rate you charge at now, p/kWh</label>
        <p class="hint">On your bill. Filled in with the current price cap (GB average).</p>
        <input id="ev-rate" name="rate" type="number" inputmode="decimal" min="1" max="99" step="0.01">
      </form>
      <section class="calc-result cmp-result" id="ev-result" aria-live="polite"><p class="cmp-wait">Enter your postcode above to see the costs.</p></section>
    </div>
  </main>"""
    return page("EV charging cost on Agile, Intelligent Octopus Go and other UK EV tariffs | StarkGen",
                "What it costs to charge an electric car at home on Agile Octopus, Intelligent Octopus Go, E.ON Next Drive, EDF GoElectric and more, for your region.",
                "uk/ev", "", "ev.html", main, '  <script type="module" src="ev.js"></script>')

def all_tariffs():
    out = [dict(o, supplier="Octopus Energy") for o in cfg["octopus"]]
    for o in cfg["others"]:
        out.append(dict(o, about=f"An EV tariff with a cheap rate from {o['window'][0]} to {o['window'][1]}{' (GMT, so an hour later in summer)' if o.get('gmt') else ''} and a standard rate the rest of the day."))
    return out

def tariff_page(t, all_t):
    needs = {"ev": "an electric car", "heatpump": "a heat pump"}.get(t.get("needs"))
    others = "\n".join(f'        <li><a href="{esc(o["id"])}.html">{esc("" if o["supplier"] == "Octopus Energy" else o["supplier"] + " ")}{esc(o["name"])}</a></li>' for o in all_t if o["id"] != t["id"])
    title_name = t["name"] if t["supplier"] == "Octopus Energy" else f"{t['supplier']} {t['name']}"
    note = f'<p class="fine">{esc(t["note"])}</p>' if t.get("note") else ""
    main = f"""  <main id="main" class="page">
    <div id="uk-region" class="uk-region"></div>
    <p class="crumbs"><a href="./">Tariffs</a> / {esc(title_name)}</p>
    <h1 class="page-title">{esc(title_name)}</h1>
    <p class="lede">{esc(t["about"])}{f" You need {needs}." if needs else ""}</p>
    <div class="plan-top">
      <section class="pw-card" aria-labelledby="rates-h">
        <h2 id="rates-h">Rates for your area</h2>
        <div id="rates"><p class="fine">Enter your postcode above to see rates for your area.</p></div>
        {note}
      </section>
    </div>
    <section aria-labelledby="cmp-h">
      <h2 id="cmp-h" class="sub">Would {esc(title_name)} save you money?</h2>
      <p class="lede">It's highlighted below{f" when you tick {needs}" if needs else ""}. We use every half hour of real prices since April for your area.</p>
      <div id="compare"></div>
    </section>
    <section aria-labelledby="others-h">
      <h2 id="others-h" class="sub">Other tariffs</h2>
      <ul class="plan-list">
{others}
      </ul>
    </section>
  </main>"""
    script = f"""  <script type="module">
    import {{ mountCompare }} from "../compare.js";
    import {{ showRates }} from "../plan-live.js";
    const rates = document.getElementById("rates");
    mountCompare(document.getElementById("compare"), {{ base: "../", highlight: {json.dumps(t["id"])}, regionEl: document.getElementById("uk-region"),
      onRegion: (r) => showRates(rates, {json.dumps(t["id"])}, r) }});
  </script>"""
    return page(f"{title_name}: rates for your area and whether it's worth it | StarkGen",
                f"{title_name} explained: rates for your region, how it works and whether it would save you money, using real half-hourly prices.",
                f"uk/plans/{t['id']}", "../", "plans/", main, script)

def overview(all_t):
    rows = []
    for t in all_t:
        if t["supplier"] == "Octopus Energy":
            rates = "Live rates for your area"
        else:
            ex = 1 + cfg["others_vat_included"]
            rates = f"{t['off']/ex:.2f}p {t['window'][0]} to {t['window'][1]}{' GMT' if t.get('gmt') else ''}, {t['peak']/ex:.2f}p otherwise, {t['standing']/ex:.2f}p a day"
        needs = {"ev": "Electric car", "heatpump": "Heat pump"}.get(t.get("needs"), "Any home")
        nm = t["name"] if t["supplier"] == "Octopus Energy" else f"{t['supplier']} {t['name']}"
        rows.append(f'          <tr><th scope="row"><a href="{esc(t["id"])}.html">{esc(nm)}</a></th><td>{esc(needs)}</td><td>{esc(rates)}</td></tr>')
    main = f"""  <main id="main" class="page">
    <h1 class="page-title">Smart and EV electricity tariffs in the UK</h1>
    <p class="lede">Agile, Octopus's time-of-use tariffs and the main EV tariffs from other suppliers. Octopus rates are loaded live for your area; other suppliers' are national rates published in August 2026, with 5% VAT taken off because household electricity has no VAT until 31 March 2027.</p>
    <div class="card plan-table-wrap">
      <table class="cmp-table plan-overview">
        <thead><tr><th scope="col">Tariff</th><th scope="col">For</th><th scope="col">Rates (before VAT)</th></tr></thead>
        <tbody>
{chr(10).join(rows)}
        </tbody>
      </table>
    </div>
    <h2 class="sub">Which one is cheapest for you?</h2>
    <p>That depends on when you use electricity. <a href="../compare.html">Compare them with your own usage</a>, or check the <a href="../ev.html">EV charging costs</a>.</p>
  </main>"""
    return page("Smart and EV electricity tariffs in the UK compared | StarkGen",
                "Agile Octopus, Octopus Go, Intelligent Octopus Go, Cosy, E.ON Next Drive, EDF GoElectric and more: what they cost and who they suit.",
                "uk/plans/", "../", "plans/", main, "")

def build():
    (UK / "index.html").write_text(today())
    (UK / "compare.html").write_text(compare())
    (UK / "ev.html").write_text(ev())
    (UK / "plans").mkdir(exist_ok=True)
    all_t = all_tariffs()
    (UK / "plans" / "index.html").write_text(overview(all_t))
    for t in all_t:
        (UK / "plans" / f"{t['id']}.html").write_text(tariff_page(t, all_t))
    return ["uk/", "uk/compare", "uk/plans/", *[f"uk/plans/{t['id']}" for t in all_t], "uk/ev"]
