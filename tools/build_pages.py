#!/usr/bin/env python3
"""Build supplier pages, the suppliers overview, shared navigation and sitemap.xml
from public/ie/plans.json. Run after changing plans.json:  python3 tools/build_pages.py"""
import json, re, html
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "public"
IE = ROOT / "ie"
data = json.loads((IE / "plans.json").read_text())
VAT = 1 + data["vat"]
esc = lambda s: html.escape(str(s), quote=True)
c = lambda v: f"{v * VAT:.2f}c"
eur = lambda v: f"€{v * VAT:,.2f}"

import sys as _sys, datetime as _dt
_sys.path.insert(0, str(Path(__file__).resolve().parent))
import prices as P
TODAY = _dt.datetime.now(P.TZ).date()
UPDATED = f"{TODAY.day} {TODAY.strftime('%b')}"
UPDATED_LONG = f"{TODAY.day} {TODAY.strftime('%B %Y')}"
MONTH = TODAY.strftime("%B %Y")
PSO_YEAR = data["pso_ex_vat_month"] * 12 * VAT
try:
    YEAR = P.load(365)
    LAST30 = dict(list(YEAR.items())[-30:])
    AVG = P.averages(LAST30, data["plans"], VAT, data["cap_c_kwh"])
except Exception as e:  # keep building with the last known numbers if Supabase is down
    print("price data unavailable:", e); YEAR, AVG = None, {}
c1 = lambda v: f"{v:.1f}c"

def avg_short(pid):
    a = AVG.get(pid)
    if not a: return None
    return f"{c1(a['all'])} per kWh" if "night" not in a or abs(a["night"] - a["day"]) < 0.05 else f"{c1(a['night'])} night, {c1(a['day'])} day"

def avg_sentence(p):
    a = AVG.get(p["id"])
    if not a: return ""
    flat = abs(a["night"] - a["day"]) < 0.05
    parts = f"{c1(a['all'])} per kWh" if flat else f"{c1(a['night'])} at night, {c1(a['day'])} by day and {c1(a['peak'])} at peak"
    return f"Over the last 30 days, {p['supplier']}'s dynamic plan cost on average {parts}, including VAT and the market price."

UR = json.loads((IE / "unit-rates.json").read_text())
_ud = _dt.date.fromisoformat(UR["checked"])
UR_DATE = f"{_ud.day} {_ud.strftime('%B %Y')}"; UR_SHORT = f"{_ud.day} {_ud.strftime('%b')}"
UNIT = {u["id"]: u for u in UR["suppliers"] if u["id"]}
def bill(u, kwh=4200): return u["offer"] * kwh / 100 + u["standing"] + u.get("prepay", 0) + PSO_YEAR

def checked_long():
    from datetime import date
    d = date.fromisoformat(data["checked"])
    return f"{d.day} {d.strftime('%B %Y')}"

ABOUT = {
    "electric-ireland": "Electric Ireland is Ireland's largest household electricity supplier.",
    "bord-gais": "Bord Gáis Energy is an Irish gas and electricity supplier.",
    "energia": "Energia is an Irish electricity and gas supplier.",
    "yuno": "Yuno Energy is an Irish electricity and gas supplier.",
    "prepaypower": "PrepayPower is an Irish electricity supplier for pay-as-you-go homes: you top up credit in advance instead of getting a bill.",
    "sse": "SSE Airtricity is an Irish electricity and gas supplier.",
}
def month_year():
    from datetime import date
    d = date.fromisoformat(data["checked"]); return d.strftime("%B %Y")

def rates_sentence(p):
    b, s = p.get("base_ex_vat"), p.get("standing_ex_vat")
    if not b: return f"{p['supplier']} hasn't published its dynamic base rates yet."
    if b["day"] == b["night"] == b["peak"]: r = f"a base rate of {c(b['day'])} per kWh at all times"
    else: r = f"base rates of {c(b['night'])} at night, {c(b['day'])} by day and {c(b['peak'])} at peak (5pm to 7pm)"
    out = f"{p['supplier']}'s dynamic plan charges {r}, including VAT, plus the half-hourly market price"
    if p.get("service_ex_vat_day"): out += f", and a service charge of {eur(p['service_ex_vat_day'])} a day"
    if s: out += f". The standing charge is {eur(s['urban'])} a year in towns and {eur(s['rural'])} in rural areas"
    return out + "."

def faq(p):
    sup = p["supplier"]
    return [
        (f"What is {sup}?", ABOUT.get(p["id"], f"{sup} is an Irish electricity supplier.") + f" Its {p['plan']} plan is a dynamic tariff: the price changes every half hour with the wholesale market."),
        (f"What are {sup}'s rates?", normal_sentence(p) + rates_sentence(p) + " " + avg_sentence(p) + f" Rates checked {checked_long()}."),
        (f"Is {sup}'s dynamic plan cheaper than a fixed rate?", "It depends on when you use electricity. Homes that can run the dishwasher, washing machine or car charger at night or on windy days save most. Use the calculator on this page with your own usage or smart meter file to see your answer."),
        ("How much does it cost to charge an electric car on it?", "Charging overnight in the cheapest half hours is usually the cheapest way. Our EV charging calculator works it out for your car and mileage on every plan."),
    ]

# ---- shared navigation for Ireland pages (href relative to /ie/) ------------
IE_NAV = [("index.html", "Today"), ("calculator.html", "Compare plans"), ("plans/", "Suppliers"),
          ("electricity-unit-price.html", "Unit prices"), ("ev.html", "EV charging"), ("news.html", "Energy news")]

def ie_nav(current, prefix):
    out = []
    for href, label in IE_NAV:
        target = "./" if href == "index.html" else href
        cur = ' aria-current="page"' if href == current else ""
        out.append(f'        <a href="{prefix}{target}"{cur}>{label}</a>')
    return "\n".join(out)

def head(title, desc, canonical, prefix, ld=None):
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{esc(title)}</title>
  <meta name="description" content="{esc(desc)}">
  <link rel="canonical" href="https://starkgen.app/{canonical.removesuffix('.html')}">
  <meta name="theme-color" content="#FFFFFF">
  <link rel="icon" href="{prefix}../favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://api.fontshare.com" crossorigin>
  <link href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="{prefix}../styles.css">
  <link rel="stylesheet" href="{prefix}power.css">
{('  <script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False) + '</script>') if ld else ""}
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="masthead">
    <div class="masthead-inner">
      <div class="brand">
        <a class="wordmark" href="{prefix}../">StarkGen</a>
      </div>
      <nav class="nav" aria-label="Main">
{{NAV}}
      </nav>
    </div>
  </header>
"""

def foot(prefix):
    return f"""
  <footer class="footer">
    <div class="footer-inner">
      <p class="footer-name">StarkGen</p>
      <p>A free, not-for-profit project. Prices are day-ahead market results from SEMOpx; supplier rates are from their published price lists. Estimates only, not financial advice.</p>
      <nav aria-label="More"><a href="{prefix}about.html#terms">Terms</a><a href="{prefix}about.html#privacy">Privacy</a><a href="{prefix}about.html">About</a><a href="{prefix}electricity-unit-price.html">Electricity unit prices</a><a href="{prefix}night-rate-times.html">Night rate times</a><a href="{prefix}plans/">Suppliers</a></nav>
    </div>
  </footer>
"""

def rates_rows(p):
    b, s = p.get("base_ex_vat"), p.get("standing_ex_vat")
    rows = []
    if b:
        if b["day"] == b["night"] == b["peak"]:
            rows.append(("Base rate, every half hour", c(b["day"])))
        else:
            rows += [("Base rate, day (08:00 to 17:00, 19:00 to 23:00)", c(b["day"])),
                     ("Base rate, peak (17:00 to 19:00)", c(b["peak"])),
                     ("Base rate, night (23:00 to 08:00)", c(b["night"]))]
    else:
        rows.append(("Base rate", "Not published"))
    rows.append(("Plus the market price for that half hour", f"0c to {c(data['cap_c_kwh'])}"))
    if s:
        rows += [("Standing charge, urban", f"{eur(s['urban'])} a year"), ("Standing charge, rural", f"{eur(s['rural'])} a year")]
    else:
        rows.append(("Standing charge", "Not published"))
    if p.get("service_ex_vat_day"):
        rows.append(("Service charge", f"{eur(p['service_ex_vat_day'])} a day"))
    rows.append(("PSO levy (same on every plan)", f"{eur(data['pso_ex_vat_month'] * 12)} a year"))
    return "\n".join(f"          <tr><th scope=\"row\">{esc(a)}</th><td>{esc(v)}</td></tr>" for a, v in rows)

def avg_card(p):
    a = AVG.get(p["id"])
    if not a: return ""
    flat = abs(a["night"] - a["day"]) < 0.05
    cells = ([("Average, any time", a["all"])] if flat else [("Night", a["night"]), ("Day", a["day"]), ("Peak, 5–7pm", a["peak"])])
    tiles = "".join(f'<div><span>{k}</span><b>{c1(v)}</b></div>' for k, v in cells)
    return f"""    <section class="avg-card" aria-labelledby="avg-h">
      <h2 id="avg-h">The dynamic plan: average price per kWh, last 30 days</h2>
      <div class="avg-tiles">{tiles}</div>
      <p class="fine">Average of every half hour, market price included, incl. VAT. Updated {UPDATED_LONG}.</p>
    </section>
"""

def normal_card(p):
    u = UNIT.get(p["id"])
    if not u: return ""
    tiles = [("New customers" if u["off"] else "24-hour rate", f"{u['offer']:.2f}c")]
    if u["standard"]: tiles.append(("Standard rate, no discount", f"{u['standard']:.2f}c"))
    tiles.append(("Standing charge, a year", f"€{u['standing']:.2f}"))
    t = "".join(f"<div><span>{k}</span><b>{v}</b></div>" for k, v in tiles)
    pre = f" PrepayPower also adds a prepayment charge of €{u['prepay']:.2f} a year." if u.get("prepay") else ""
    off = f" The new-customer price is {u['off']}% off for 12 months." if u["off"] else ""
    return f"""    <section class="avg-card" aria-labelledby="norm-h">
      <h2 id="norm-h">{esc(p['supplier'])} price per kWh on a normal 24-hour plan</h2>
      <div class="avg-tiles">{t}</div>
      <p class="fine">Urban meter, incl. VAT, checked {UR_DATE}.{off}{pre} <a href="../electricity-unit-price.html">Compare every supplier's unit price</a>.</p>
    </section>
"""

def normal_sentence(p):
    u = UNIT.get(p["id"])
    if not u: return ""
    x = f"On a normal 24-hour plan, {p['supplier']} charges {u['offer']:.2f}c per kWh"
    if u["off"]: x += f" for new customers ({u['off']}% off for 12 months) and {u['standard']:.2f}c at the standard rate"
    return x + f", with a standing charge of €{u['standing']:.2f} a year, including VAT. "

def explainer_link(p):
    if p["id"] == "electric-ireland":
        return '    <p><a href="../night-rate-times.html">Electric Ireland night rate times: is it on right now?</a></p>\n'
    return ('    <p><a href="../what-is-prepaypower.html">New to PrepayPower? How it works, top-ups and what it costs</a></p>\n'
            if p["id"] == "prepaypower" else "")

def plan_page(p):
    name = f"{p['supplier']} {p['plan']}"
    ranked = bool(p.get("base_ex_vat") and p.get("standing_ex_vat"))
    others = "\n".join(f'          <li><a href="{esc(q["id"])}.html">{esc(q["supplier"])} {esc(q["plan"])}</a></li>'
                       for q in data["plans"] if q["id"] != p["id"])
    live = f"""
      <section class="pw-card plan-live" aria-labelledby="live-h">
        <h2 id="live-h">On this plan right now</h2>
        <p class="plan-now" id="plan-now">Loading…</p>
        <p class="fine" id="plan-best">&nbsp;</p>
        <p><a href="../?plan={esc(p['id'])}">See every half hour today</a></p>
      </section>""" if p.get("base_ex_vat") else ""
    body = f"""
  <main id="main" class="page">
    <p class="crumbs"><a href="./">Suppliers</a> / {esc(p['supplier'])}</p>
    <h1 class="page-title">{esc(p['supplier'])} electricity rates</h1>
    <p class="lede">What {esc(p['supplier'])} charges per kWh, on a normal plan and on its dynamic plan, and whether going dynamic would save you money.</p>
{normal_card(p)}{avg_card(p)}{explainer_link(p)}

    <div class="plan-top">
      <section class="pw-card" aria-labelledby="rates-h">
        <h2 id="rates-h">{esc(p['plan'])} rates, including VAT</h2>
        <table class="plan-rates">
{rates_rows(p)}
        </table>
        <p class="fine">{esc(p['note'])} Source: <a href="{esc(p['source'])}" target="_blank" rel="noopener">{esc(p['supplier'])}</a>.</p>
      </section>{live}
    </div>

    <section class="plan-how" aria-labelledby="how-h">
      <h2 id="how-h" class="sub">How the price works</h2>
      <p>Every half hour you pay {"the supplier's base rate for that time of day" if p.get("base_ex_vat") else "the supplier's base rate"} plus the day-ahead market price for that half hour, set the day before at the SEMOpx auction. The market part is never charged below 0c and is capped at {c(data['cap_c_kwh'])} including VAT. On top come the standing charge and the PSO levy, which are the same whatever you use.</p>
      <p>That means it pays to move big jobs like the dishwasher, washing machine or car charging into the cheapest hours, usually overnight and sometimes in the middle of windy days.</p>
    </section>

    <section aria-labelledby="cmp-h">
      <h2 id="cmp-h" class="sub">Would {esc(p['supplier'])} save you money?</h2>
      <p class="lede">{"This plan is highlighted below. " if ranked else "We can't rank this plan until its standing charge is published, but you can compare the others. "}We use a year of real half-hourly prices, and your own smart meter file if you have one.</p>
      <div id="compare"></div>
    </section>

    <section aria-labelledby="others-h">
      <h2 id="others-h" class="sub">Other dynamic plans in Ireland</h2>
      <ul class="plan-list">
{others}
      </ul>
    </section>
  </main>
"""
    script = f"""  <script type="module">
    import {{ mountCompare }} from "../compare.js";
    import {{ mountPlanLive }} from "../plan-live.js";
    mountCompare(document.getElementById("compare"), {{ base: "../", highlight: "{esc(p['id'])}" }});
    {"mountPlanLive(" + json.dumps(p['id']) + ");" if p.get("base_ex_vat") else ""}
  </script>
</body>
</html>
"""
    qa = faq(p)
    faq_html = "\n".join(f"      <h3>{esc(q)}</h3>\n      <p>{esc(a)}</p>" for q, a in qa)
    body = body.replace("    <section aria-labelledby=\"others-h\">", f"""    <section class="plan-faq" aria-labelledby="faq-h">
      <h2 id="faq-h" class="sub">{esc(p['supplier'])}: common questions</h2>
{faq_html}
    </section>

    <section aria-labelledby="others-h">""")
    ld = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in qa]}
    b = p.get("base_ex_vat")
    short = ("rates not published yet" if not b else f"{c(b['day'])} at all times" if b["day"] == b["night"] == b["peak"]
             else f"{c(b['night'])} night, {c(b['day'])} day, {c(b['peak'])} peak")
    a = AVG.get(p["id"])
    if a:
        flat = abs(a["night"] - a["day"]) < 0.05
        avg_txt = f"{c1(a['all'])} per kWh" if flat else f"{c1(a['night'])} night, {c1(a['day'])} day, {c1(a['peak'])} peak"
        desc = f"Updated {UPDATED}: {p['supplier']} cost {avg_txt} on average over the last 30 days, incl. VAT. See what you'd really pay a year, worked out on real prices. Free calculator."
        title = f"{p['supplier']} rates {MONTH}: {avg_short(p['id'])} | StarkGen"
    else:
        desc = (f"{p['supplier']} dynamic plan, {MONTH}: {short} incl. VAT, plus the market price. What is it, and would it save you money? Free calculator." if b else f"Updated {UPDATED}: {p['supplier']}'s dynamic plan, what we know so far, and how it compares with every other Irish dynamic tariff.")
        title = f"{p['supplier']} rates {MONTH}: dynamic plan explained | StarkGen"
    u = UNIT.get(p["id"])
    if u:
        title = f"{p['supplier']} electricity rates: {u['offer']:.2f}c per kWh | StarkGen"
        desc = (f"{p['supplier']} charges {u['offer']:.2f}c per kWh" + (f" for new customers, {u['standard']:.2f}c standard" if u["off"] else "")
                + (f". Its dynamic plan averaged {c1(a['all'])} over the last 30 days" if a else "") + ". See standing charges and what you'd pay in a year.")
    page = head(title,
                desc, f"ie/plans/{p['id']}.html", "../", ld) + body + foot("../") + script
    return page.replace("{NAV}", ie_nav("plans/", "../"))

def overview_page():
    rows = []
    for p in data["plans"]:
        b, s = p.get("base_ex_vat"), p.get("standing_ex_vat")
        base = ("Not published" if not b else c(b["day"]) if b["day"] == b["night"] == b["peak"]
                else f"{c(b['night'])} night, {c(b['day'])} day, {c(b['peak'])} peak")
        stand = "Not published" if not s else f"{eur(s['urban'])} urban, {eur(s['rural'])} rural"
        avg = esc(avg_short(p["id"]) or "–")
        rows.append(f'          <tr><th scope="row"><a href="{esc(p["id"])}.html">{esc(p["supplier"])}</a><span>{esc(p["plan"])}</span></th><td>{avg}</td><td>{esc(base)}</td><td>{esc(stand)}</td></tr>')
    body = f"""
  <main id="main" class="page">
    <h1 class="page-title">Dynamic electricity plans in Ireland</h1>
    <p class="lede">Every supplier's dynamic tariff side by side. Each one adds its base rate to the half-hourly market price. Rates include VAT and were checked {checked_long()}. Averages updated {UPDATED_LONG}.</p>
    <div class="card plan-table-wrap">
      <table class="cmp-table plan-overview">
        <thead><tr><th scope="col">Supplier</th><th scope="col">Average paid, last 30 days</th><th scope="col">Base rate on top of the market price</th><th scope="col">Standing charge a year</th></tr></thead>
        <tbody>
{chr(10).join(rows)}
        </tbody>
      </table>
    </div>
    <p class="fine">Plus the PSO levy, {eur(data['pso_ex_vat_month'] * 12)} a year on every plan. Base rates differ by time of day on some plans: night 23:00 to 08:00, peak 17:00 to 19:00.</p>
    <h2 class="sub">Which one is cheapest for you?</h2>
    <p>That depends on when you use electricity. <a href="../calculator.html">Compare the plans with your own usage</a>, or check what charging an electric car would cost on each one with the <a href="../ev.html">EV charging calculator</a>. Thinking of a fixed-rate plan instead? <a href="../fixed-vs-dynamic.html">See fixed or dynamic: which is cheaper</a>.</p>
  </main>
"""
    cheap = min(((q["supplier"], AVG[q["id"]]["all"]) for q in data["plans"] if q["id"] in AVG), key=lambda x: x[1], default=None)
    lead = f"Updated {UPDATED}: cheapest lately was {cheap[0]}, {c1(cheap[1])} per kWh on average over 30 days. " if cheap else ""
    page = head(f"Electricity rates in Ireland compared, {MONTH}: every supplier's dynamic plan | StarkGen",
                lead + "Every Irish supplier's dynamic plan side by side, worked out on real prices.",
                "ie/plans/", "../") + body + foot("../") + "</body>\n</html>\n"
    return page.replace("{NAV}", ie_nav("plans/", "../"))

def fixed_vs_dynamic_page():
    jf = Path(__file__).resolve().parent / "fixed_vs_dynamic.json"
    if YEAR:
        jf.write_text(json.dumps(P.fixed_vs_dynamic(YEAR, data["plans"], VAT, data["cap_c_kwh"], PSO_YEAR), indent=1))
    r = json.loads(jf.read_text())
    frm, to = (_dt.date.fromisoformat(r.pop("_from", "2025-12-14")), _dt.date.fromisoformat(r.pop("_to", "2026-12-13")))
    span = f"{frm.day} {frm.strftime('%B %Y')} to {to.day} {to.strftime('%B %Y')}"
    fmt = lambda v: f"€{v:,.0f}"
    names = {"typical": "Typical home, 4,200 kWh a year", "ev": "With an electric car, 6,700 kWh", "heatpump": "With a heat pump, 8,200 kWh"}
    rows, best = [], {}
    for k, v in r.items():
        sup, cost = min(v["dynamic"].items(), key=lambda x: x[1]); best[k] = (sup, cost)
        rows.append(f'          <tr><th scope="row">{names[k]}</th><td>{fmt(v["standard_42_4"])}</td><td>{fmt(v["discount"])}</td><td>{fmt(cost)}<span>{esc(sup)}</span></td></tr>')
    t = r["typical"]; e = r["ev"]
    save_std = t["standard_42_4"] - best["typical"][1]; gap_disc = best["typical"][1] - t["discount"]
    ev_save = e["standard_42_4"] - best["ev"][1]
    qa = [
        ("Can you still get a fixed-rate electricity plan in Ireland?", "Hardly. Most suppliers withdrew fixed-price plans by early 2026 and moved to variable, smart and dynamic tariffs. What's still sold as 'fixed term' usually fixes the contract length and discount, not the price itself."),
        ("Is dynamic electricity cheaper than a fixed or standard rate?", f"Against a standard rate, yes for most homes: over the last 12 months a typical home would have saved about {fmt(save_std)} on the cheapest dynamic plan. But a 12-month new-customer discount at 31.5c per kWh was cheaper still, by about {fmt(gap_disc)} a year."),
        ("Who should choose a dynamic tariff?", f"Homes that can move use to the night or to windy days, above all with an electric car: an EV home would have saved about {fmt(ev_save)} a year compared with a standard rate."),
        ("Who should stay on a fixed-term discount plan?", "Homes that use most of their electricity in the evening and can't shift it, and anyone who wants a predictable bill. Check when your discount ends: after that you move to the standard rate."),
    ]
    faq_html = "\n".join(f"      <h3>{esc(q)}</h3>\n      <p>{esc(a)}</p>" for q, a in qa)
    ld = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in qa]}
    body = f"""
  <main id="main" class="page narrow">
    <h1 class="page-title">Fixed rate or dynamic electricity in Ireland: which is cheaper?</h1>
    <p class="lede">We ran three typical Irish homes through every half hour of the last 12 months of real market prices. Here's what each would have paid. Updated {UPDATED_LONG}.</p>

    <div class="card fvd-answer">
      <h2>The short answer</h2>
      <p>True fixed-price plans have almost disappeared in Ireland. Against a <b>standard rate</b>, a dynamic plan saved a typical home about <b>{fmt(save_std)} a year</b>. But a <b>12-month new-customer discount</b> was cheaper still: {fmt(t["discount"])} a year against {fmt(best["typical"][1])}. With an electric car, dynamic saved about <b>{fmt(ev_save)}</b> against a standard rate.</p>
    </div>

    <h2 class="sub">What three homes would have paid in a year</h2>
    <div class="card plan-table-wrap">
      <table class="cmp-table fvd-table">
        <thead><tr><th scope="col">Home</th><th scope="col">Standard rate (42.4c)</th><th scope="col">12-month discount (31.50c)</th><th scope="col">Cheapest dynamic plan</th></tr></thead>
        <tbody>
{chr(10).join(rows)}
        </tbody>
      </table>
    </div>
    <p class="fine">Real day-ahead prices from {span}, urban standing charges, 9% VAT and the PSO levy. Each home moves 15% of its use to the cheapest hours (25% with a car, which charges overnight). The standard rate is the Irish average 24-hour rate in November 2026; the discount is SSE Airtricity's 30% new-customer offer, the cheapest we found on {UR_DATE}, with its €279.99 standing charge. The standard rate uses a €262 standing charge as an example. Dynamic plan rates checked {checked_long()}.</p>

    <h2 class="sub">Your home will be different</h2>
    <p>When you use electricity matters more than how much. <a href="calculator.html">Put in your own rates or your smart meter file</a> to get your answer, or see <a href="ev.html">what charging your car would cost</a> on each plan.</p>

    <section class="plan-faq" aria-labelledby="faq-h">
      <h2 id="faq-h" class="sub">Common questions</h2>
{faq_html}
    </section>
    <p class="fine">Sources: <a href="https://selectra.ie/energy/guides/prices/fixed-rate-electricity-plans" target="_blank" rel="noopener">Selectra</a> (fixed plans withdrawn), our <a href="electricity-unit-price.html">unit price table</a> (new-customer rate), supplier price lists on our <a href="plans/">suppliers page</a>. An estimate, not financial advice.</p>
  </main>
"""
    page = head("Fixed rate or dynamic electricity in Ireland: which is cheaper? (2026) | StarkGen",
                f"Updated {UPDATED}: fixed-price electricity plans have almost gone in Ireland. We compared standard, 12-month discount and dynamic plans on a year of real prices: dynamic saved a typical home about {fmt(save_std)}.",
                "ie/fixed-vs-dynamic.html", "", ld) + body + foot("") + "</body>\n</html>\n"
    return page.replace("{NAV}", ie_nav("calculator.html", ""))

def prepaypower_page():
    pp = next(q for q in data["plans"] if q["id"] == "prepaypower")
    a = AVG.get("prepaypower")
    service = pp["service_ex_vat_day"] * VAT
    yr = None
    if YEAR:
        yr = round(P.yearly(YEAR, P.plan_unit_fn(pp, VAT, data["cap_c_kwh"]), service * 365, PSO_YEAR, 4200))
    rates = (f"<b>{c1(a['night'])}</b> at night, <b>{c1(a['day'])}</b> by day and <b>{c1(a['peak'])}</b> at peak (5pm to 7pm)" if a
             else "a base rate plus the half-hourly market price")
    cost = (f"<p>For a typical home using 4,200 kWh a year, that works out at about <b>€{yr:,}</b> a year, including the service charge and PSO levy, worked out on every half hour of the last 12 months. We couldn't find a published standing charge for this plan, so it isn't included and the real total will be higher.</p>" if yr else "")
    qa = [
        ("What is PrepayPower?", "PrepayPower is an Irish pay-as-you-go electricity and gas supplier. Instead of getting a bill, you top up credit in advance and your meter uses it up as you go. It's run by Yuno Ltd, the same Irish company behind the bill-pay supplier Yuno Energy."),
        ("How do I top up PrepayPower?", "In the PrepayPower app, online on its website, or in any shop with a Payzone terminal. You can also set up automatic top-ups in the app so your balance never runs low."),
        ("What happens if my PrepayPower credit runs out?", "Your power is cut off until you top up. If you can't top up straight away, you can turn on Emergency Credit, a €20 advance that's paid back from your next top-ups."),
        ("How much does PrepayPower cost?", normal_sentence(pp) + (avg_sentence(pp) + " " if a else "") + f"On top of that comes a service charge of {service*100:.2f}c a day and the PSO levy."),
        ("Is PrepayPower more expensive than a bill-pay plan?", "Its unit prices are usually a little higher than the cheapest bill-pay plans, and you pay a daily service charge. The trade-off is no bills and full control of your spending. Use our calculator to compare it with your plan."),
        ("Is there a contract?", "PrepayPower's sign-up page lists a 12-month contract. Check the terms when you switch."),
    ]
    faq_html = "\n".join(f"      <h3>{esc(q)}</h3>\n      <p>{esc(x)}</p>" for q, x in qa)
    ld = [{"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": x}} for q, x in qa]},
          {"@context": "https://schema.org", "@type": "Article", "headline": "What is PrepayPower? How it works and what it costs",
           "dateModified": TODAY.isoformat(), "author": {"@type": "Organization", "name": "StarkGen"}}]
    body = f"""
  <main id="main" class="page narrow">
    <p class="crumbs"><a href="plans/">Suppliers</a> / <a href="plans/prepaypower.html">PrepayPower</a> / What is it</p>
    <h1 class="page-title">What is PrepayPower? How it works and what it costs</h1>
    <p class="lede">The short version, plus what its prices have actually been lately. Updated {UPDATED_LONG}.</p>

    <div class="card fvd-answer">
      <h2>In one minute</h2>
      <p>PrepayPower is Ireland's biggest pay-as-you-go energy supplier. You top up credit first, then use it. No bills, no direct debit, and the app shows your balance through the day. If your credit runs out, the power goes off until you top up, with a €20 emergency credit to tide you over.</p>
    </div>

    <h2 class="sub">How it works</h2>
    <ol class="steps">
      <li><b>Sign up</b> by phone or online with your MPRN, the 11-digit number on an electricity bill. PrepayPower sets up your meter.</li>
      <li><b>Top up</b> any amount in the app, online, or at a Payzone shop. You can turn on automatic top-ups.</li>
      <li><b>Use your credit.</b> The app shows your balance and your daily and weekly use, so you can see where the money goes.</li>
      <li><b>Low on credit?</b> Turn on Emergency Credit, a €20 advance paid back from your next top-ups.</li>
    </ol>

    <h2 class="sub">What it costs right now</h2>
    <p>On its normal 24-hour plan, PrepayPower charges <b>{UNIT["prepaypower"]["offer"]:.2f}c per kWh</b>, plus a standing charge of €{UNIT["prepaypower"]["standing"]:.2f} and a prepayment charge of €{UNIT["prepaypower"]["prepay"]:.2f} a year. For 4,200 kWh that's about <b>€{bill(UNIT["prepaypower"]):,.0f}</b> a year (checked {UR_DATE}). <a href="electricity-unit-price.html">See how that compares with every supplier</a>.</p>
    <p>On its Smart Dynamic plan, the price changes every half hour with the market. Over the last 30 days it cost on average {rates}, including VAT. Plus a service charge of {service*100:.2f}c a day.</p>
    {cost}
    <p><a class="btn btn-primary" href="plans/prepaypower.html">See PrepayPower's price right now</a></p>

    <h2 class="sub">Good to know</h2>
    <ul class="pros">
      <li><b>Good for:</b> renters, shared houses, anyone who wants to avoid bills or keep spending in check.</li>
      <li><b>Watch out for:</b> the daily service charge, and slightly higher unit prices than the cheapest bill-pay plans.</li>
      <li><b>Save on it:</b> run the washing machine, dishwasher and car charger at night, when the price is lowest.</li>
    </ul>
    <p>Want to know if bill-pay would be cheaper for you? <a href="calculator.html">Compare plans with your own usage</a>, or look at <a href="plans/yuno.html">Yuno Energy</a>, its bill-pay sister company.</p>

    <section class="plan-faq" aria-labelledby="faq-h">
      <h2 id="faq-h" class="sub">Common questions</h2>
{faq_html}
    </section>
    <p class="fine">Sources: PrepayPower's website, terms and app pages; prices from the SEMOpx day-ahead market. An estimate, not financial advice.</p>
  </main>
"""
    desc = (f"Updated {UPDATED}: PrepayPower is Ireland's pay-as-you-go energy supplier. How top-ups and emergency credit work, and what it cost lately: {avg_short('prepaypower')} on average."
            if a else "PrepayPower is Ireland's pay-as-you-go energy supplier. How top-ups and emergency credit work, and what it costs.")
    page = head("What is PrepayPower? How it works and what it costs (2026) | StarkGen", desc,
                "ie/what-is-prepaypower.html", "", ld) + body + foot("") + "</body>\n</html>\n"
    return page.replace("{NAV}", ie_nav("plans/", ""))

def hour_chart():
    """Average market price for each hour of the day, last 30 days: (svg, cheapest hour, priciest hour)."""
    by = {}
    for slots in LAST30.values():
        for i, m, _ in slots: by.setdefault(i // 2, []).append(m * VAT)
    v = [sum(by[h]) / len(by[h]) for h in range(24)]
    lo, hi = v.index(min(v)), v.index(max(v)); top = max(v); rank = sorted(v)
    bars = []
    for h, x in enumerate(v):
        bh = 170 * x / top; col = "#34A853" if x <= rank[7] else "#F08A5D" if x >= rank[16] else "#B9B0F5"
        bars.append(f'<rect x="{14 + h * 29}" y="{200 - bh:.1f}" width="23" height="{bh:.1f}" rx="4" fill="{col}"/>')
        if h in (lo, hi): bars.append(f'<text x="{25.5 + h * 29}" y="{(192 if h == hi else 176) - bh:.1f}" text-anchor="middle" font-size="14" font-weight="600" fill="#121215">{x:.1f}c</text>')
        if h % 3 == 0: bars.append(f'<text x="{25.5 + h * 29}" y="220" text-anchor="middle" font-size="13" fill="#52525E">{h:02d}:00</text>')
    svg = (f'<svg viewBox="0 0 720 228" role="img" aria-label="Average wholesale price by hour. Cheapest at {lo:02d}:00, {v[lo]:.1f} cent. Most expensive at {hi:02d}:00, {v[hi]:.1f} cent.">' + "".join(bars) + "</svg>")
    return svg, lo, hi, v

def unit_price_page():
    us = UR["suppliers"]; low = us[0]
    std = [u["standard"] for u in us if u["standard"]]; avg_std = sum(std) / len(std); top = max(std)
    scale = 50
    rows = []
    for u in us:
        nm = f'<a href="plans/{u["id"]}.html">{esc(u["supplier"])}</a>' if u["id"] else esc(u["supplier"])
        sub = f"{u['off']}% off for 12 months" if u["off"] else "Pay as you go" if u.get("prepay") else "No unit discount found"
        s_txt = f"{u['standard']:.2f}c" if u["standard"] else "Not found"
        rows.append(f'          <tr><th scope="row">{nm}<span>{sub}</span></th><td class="up-bar"><b>{u["offer"]:.2f}c</b><i style="width:{u["offer"] / scale * 100:.0f}%"></i></td><td>{s_txt}</td><td>€{u["standing"]:.0f}{" + €%.0f" % u["prepay"] if u.get("prepay") else ""}</td><td>€{bill(u):,.0f}</td></tr>')
    smart = "\n".join(f'          <tr><th scope="row">{esc(u["supplier"])}</th><td>{u["night"]:.2f}c</td><td>{u["day"]:.2f}c</td><td>{u["peak"]:.2f}c</td></tr>'
                      for u in sorted((u for u in us if u.get("night")), key=lambda u: u["night"]))
    uses = [("Boiling a full kettle", .17), ("Washing machine, 40°C", .8), ("Dishwasher", 1.1), ("Electric oven, 1 hour", 2), ("Tumble dryer", 3), ("Electric shower, 10 minutes", 1.5)]
    use_rows = "\n".join(f'          <tr><th scope="row">{n}</th><td>{k:g} kWh</td><td>{k * low["offer"] / 100:.2f}</td><td>{k * top / 100:.2f}</td></tr>' for n, k in uses).replace("<td>0.", "<td>€0.").replace("<td>1.", "<td>€1.")
    use_rows = re.sub(r"<td>€([\d.]+) kWh", r"<td>\1 kWh", use_rows)
    chg = "\n".join(f"      <li><b>{esc(d)}, {esc(n)}:</b> {esc(t)}</li>" for d, n, t in UR["changes"])
    chart = ""
    if YEAR:
        svg, lo, hi, v = hour_chart()
        chart = f"""
    <h2 class="sub">The cheapest hours to use electricity</h2>
    <p>This is what electricity cost on the Irish wholesale market at each hour, on average over the last 30 days. It was cheapest around <b>{lo:02d}:00</b> and most expensive around <b>{hi:02d}:00</b>, {v[hi] / v[lo]:.1f} times the price. On a normal 24-hour plan you pay the same at any hour. On a <a href="plans/">dynamic plan</a> your price follows this shape.</p>
    <div class="card up-chart">{svg}</div>
    <p class="fine">Market price only, incl. VAT, before the supplier's own charge. Updated {UPDATED_LONG} from day-ahead auction results. <a href="./">See today's prices, every half hour</a>.</p>"""
    qa = [
        ("What is the unit price of electricity in Ireland?", f"Between {low['offer']:.2f}c and {top:.2f}c per kWh including VAT on a 24-hour urban meter, checked {UR_DATE}. The lowest is a 12-month offer for new customers. Standard rates without a discount average {avg_std:.1f}c."),
        ("What is a unit of electricity?", "One unit is one kilowatt-hour (kWh): the energy a 1,000-watt appliance uses in an hour. Your bill multiplies the units you used by your unit price, then adds the standing charge and the PSO levy."),
        ("Which supplier has the cheapest unit price?", f"{low['supplier']}, at {low['offer']:.2f}c per kWh for new customers. Its rate goes to {low['standard']:.2f}c when the discount ends, so note the date and switch or ask for a new deal."),
        ("What is the cheapest pay-as-you-go electricity?", f"Of the two we compared, PrepayPower is cheaper: {UNIT['prepaypower']['offer']:.2f}c per kWh, about €{bill(UNIT['prepaypower']):,.0f} a year for 4,200 kWh. Pinergy comes to about €{bill(next(u for u in us if u['supplier'] == 'Pinergy')):,.0f}. Both cost more than the best bill-pay offers."),
        ("Why does my bill show a different price?", "Bills often show rates before VAT. Add 9% to compare them with the prices here. Your discount may also have ended, or you may be on a day, night and peak plan."),
    ]
    faq_html = "\n".join(f"      <h3>{esc(q)}</h3>\n      <p>{esc(x)}</p>" for q, x in qa)
    ld = [{"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": x}} for q, x in qa]},
          {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
              {"@type": "ListItem", "position": 1, "name": "Ireland", "item": "https://starkgen.app/ie/"},
              {"@type": "ListItem", "position": 2, "name": "Electricity unit prices", "item": "https://starkgen.app/ie/electricity-unit-price"}]}]
    body = f"""
  <main id="main" class="page">
    <h1 class="page-title">Electricity unit price in Ireland</h1>
    <p class="lede">What one kWh costs with every main supplier, including VAT. Rates checked {UR_DATE}.</p>

    <div class="up-top">
      <div class="card fvd-answer"><h2>Cheapest offer</h2><p class="up-big">{low['offer']:.2f}c</p><p>per kWh, {esc(low['supplier'])}, new customers, for 12 months</p></div>
      <div class="card"><h2>Average standard rate</h2><p class="up-big">{avg_std:.1f}c</p><p>per kWh once a discount ends, across {len(std)} suppliers</p></div>
      <div class="card"><h2>What are you paying?</h2>
        <label for="up-rate">Your unit price, in cent incl. VAT</label>
        <input id="up-rate" type="number" inputmode="decimal" min="5" max="120" step="0.01" placeholder="e.g. 42.40">
        <p id="up-out" aria-live="polite">It's on your bill, next to "unit rate".</p></div>
    </div>

    <h2 class="sub">Price per kWh by supplier</h2>
    <div class="card plan-table-wrap">
      <table class="cmp-table up-table">
        <thead><tr><th scope="col">Supplier</th><th scope="col">Best unit price now</th><th scope="col">Standard rate</th><th scope="col">Standing charge a year</th><th scope="col">Typical year, 4,200 kWh</th></tr></thead>
        <tbody>
{chr(10).join(rows)}
        </tbody>
      </table>
    </div>
    <p class="fine">24-hour urban meter, incl. 9% VAT. The yearly cost includes the standing charge, any prepayment charge and the €{PSO_YEAR:.2f} PSO levy, not welcome credits. Compared on {UR_DATE} using rates that comparison sites verified in October to December 2026. Discounted plans have exit fees. Confirm the price with the supplier before you switch.</p>

    <h2 class="sub">Day, night and peak prices on a smart meter</h2>
    <p>Not sure when night rate starts? <a href="night-rate-times.html">See night rate times by supplier</a>.</p>
    <div class="card plan-table-wrap">
      <table class="cmp-table up-smart">
        <thead><tr><th scope="col">Supplier</th><th scope="col">Night</th><th scope="col">Day</th><th scope="col">Peak, 5pm to 7pm</th></tr></thead>
        <tbody>
{smart}
        </tbody>
      </table>
    </div>
    <p class="fine">Per kWh incl. VAT, from comparison sites dated October and November 2026. All include a new-customer discount.</p>
{chart}

    <h2 class="sub">What everyday things cost</h2>
    <div class="card plan-table-wrap">
      <table class="cmp-table up-smart">
        <thead><tr><th scope="col">Use</th><th scope="col">Electricity</th><th scope="col">At {low['offer']:.2f}c</th><th scope="col">At {top:.2f}c</th></tr></thead>
        <tbody>
{use_rows}
        </tbody>
      </table>
    </div>
    <p class="fine">Typical figures. Yours depend on the appliance and the programme. Charging a car? <a href="ev.html">Use the EV calculator</a>.</p>

    <h2 class="sub">Recent price changes</h2>
    <ul class="pros">
{chg}
    </ul>
    <p>Irish homes paid 38.7c per kWh on average in the first half of 2026, the highest in the EU, against an EU average of 28.3c, according to Eurostat.</p>

    <h2 class="sub">Would a dynamic plan beat your unit price?</h2>
    <p>It depends on when you use electricity. <a href="calculator.html">Compare it with your own plan</a> on a year of real prices, or read <a href="fixed-vs-dynamic.html">fixed or dynamic: which is cheaper</a>.</p>

    <section class="plan-faq" aria-labelledby="faq-h">
      <h2 id="faq-h" class="sub">Common questions</h2>
{faq_html}
    </section>
    <p class="fine">Sources: rates compiled from <a href="https://www.solarinfo.ie/cheapest-electricity-ireland" target="_blank" rel="noopener">SolarInfo</a>, <a href="https://saveonheat.ie/electricity-cost-per-kwh-ireland/" target="_blank" rel="noopener">SaveOnHeat</a> and <a href="https://selectra.ie/energy/guides/electricity-prices-ireland" target="_blank" rel="noopener">Selectra</a>, not directly from every supplier. EU comparison: Eurostat, reported by <a href="https://www.euronews.com/2026/11/12/eu-household-electricity-and-gas-prices-fell-in-the-first-half-of-2026-who-pays-the-most" target="_blank" rel="noopener">Euronews</a>. Estimates, not financial advice.</p>
  </main>
"""
    script = """  <script>
    (function () {
      var LOW = %s, NAME = %s, i = document.getElementById("up-rate"), o = document.getElementById("up-out"), first = o.textContent;
      i.addEventListener("input", function () {
        var r = parseFloat(i.value);
        if (!(r >= 5 && r <= 120)) { o.textContent = first; return; }
        var d = Math.round((r - LOW) * 42);
        o.textContent = d > 0 ? "That's about \\u20ac" + d.toLocaleString("en-IE") + " a year more than " + NAME + "'s offer for 4,200 kWh, before standing charges." : "That's as low as the best offer we found.";
      });
    })();
  </script>
""" % (low["offer"], json.dumps(low["supplier"]))
    pg = head(f"Electricity unit price Ireland: {low['offer']:.1f}c to {top:.1f}c per kWh | StarkGen",
              f"The kWh price from {len(us)} Irish suppliers, incl. VAT, checked {UR_SHORT}. Cheapest: {low['supplier']}, {low['offer']:.2f}c. See standing charges, night rates and what you'd pay a year.",
              "ie/electricity-unit-price.html", "", ld) + body + foot("") + script + "</body>\n</html>\n"
    return pg.replace("{NAV}", ie_nav("electricity-unit-price.html", ""))

NIGHT = [  # supplier, plan, bands [(start, end, kind)], night, day, peak, EV rate, EV window
    ("Electric Ireland", "Home Electric+ SST", [(0, 8, "n"), (17, 19, "p"), (23, 24, "n")], "20.13c", None, None),
    ("Electric Ireland", "Home Electric+ Night Boost", [(0, 2, "n"), (2, 4, "b"), (4, 8, "n"), (23, 24, "n")], "18.54c", "10.88c", "2am to 4am"),
    ("SSE Airtricity", "Top Discount Smart", [(0, 8, "n"), (17, 19, "p"), (23, 24, "n")], "20.56c", None, None),
    ("SSE Airtricity", "Smart EV Max", [(0, 5, "b"), (23, 24, "b")], "–", "14.56c", "11pm to 5am"),
    ("Bord Gáis Energy", "Smart EV Plus", [(0, 2, "n"), (2, 5, "b"), (5, 8, "n"), (17, 19, "p"), (23, 24, "n")], "26.40c", "13.66c", "2am to 5am"),
    ("Energia", "EV Smart Drive", [(2, 6, "b")], "–", "12.25c", "2am to 6am"),
    ("Yuno Energy", "EV Standard", [(2, 6, "b")], "–", "13.30c", "2am to 6am"),
]

def strip(bands):
    words = {"n": "night rate", "p": "peak rate", "b": "cheapest window"}
    label = ", ".join(f"{words[k]} {a:02d}:00 to {b:02d}:00" for a, b, k in bands)
    return f'<div class="nr-strip" role="img" aria-label="{label}">' + "".join(
        f'<i class="nr-{k}" style="left:{a / 24 * 100:.2f}%;width:{(b - a) / 24 * 100:.2f}%"></i>' for a, b, k in bands) + "</div>"

def night_rate_page():
    rows = "\n".join(f"""      <li><div class="nr-name"><b>{esc(s)}</b><span>{esc(pl)}</span></div>{strip(b)}<div class="nr-rate">{f'<b>{ev}</b><span>{win}</span>' if ev else f'<b>{n}</b><span>11pm to 8am</span>'}</div></li>"""
                     for s, pl, b, n, ev, win in NIGHT)
    ei = UNIT["electric-ireland"]
    qa = [
        ("What are Electric Ireland's night rate times?", "On an Electric Ireland smart plan, night rate runs from 11pm to 8am. Peak is 5pm to 7pm and day rate covers the rest. The Night Boost plan has an extra-cheap window from 2am to 4am and no separate peak price."),
        ("Do night rate hours change in summer?", "Only on older day and night (NightSaver) meters and on day/night plans. They run 11pm to 8am in winter and midnight to 9am in summer. Smart plan night hours stay at 11pm to 8am."),
        ("What time is peak rate?", "5pm to 7pm on smart plans with a peak rate. It's the most expensive time to use electricity."),
        ("How much is Electric Ireland's night rate?", f"{ei['night']:.2f}c per kWh including VAT on Home Electric+ SST with the 5.5% discount, against {ei['day']:.2f}c by day and {ei['peak']:.2f}c at peak. Night Boost is 10.88c from 2am to 4am and 18.54c for the rest of the night."),
        ("Is it worth having a night rate?", "Usually only if you can move a good share of your use after 11pm, such as charging a car, running a dishwasher or heating water. Day rates on these plans are often higher than a 24-hour offer, and some have a higher standing charge."),
        ("Can I run appliances overnight?", "Use a timer so they finish when you're up. Fire services advise against leaving washing machines, dryers and dishwashers running while you sleep. Car charging and hot water timers suit the night better."),
    ]
    faq_html = "\n".join(f"      <h3>{esc(q)}</h3>\n      <p>{esc(x)}</p>" for q, x in qa)
    ld = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": x}} for q, x in qa]}
    body = f"""
  <main id="main" class="page">
    <h1 class="page-title">Electric Ireland night rate times, and other suppliers</h1>
    <p class="lede">On an Electric Ireland smart plan, night rate is <b>11pm to 8am</b>, all year. Older day and night meters switch to midnight to 9am in summer.</p>

    <div class="up-top nr-top">
      <div class="card fvd-answer"><h2>Smart meter plan, right now</h2><p class="up-big" id="nr-smart">11pm to 8am</p><p id="nr-smart-next">Night rate hours, all year</p></div>
      <div class="card"><h2>Older day and night meter, right now</h2><p class="up-big" id="nr-old">11pm to 8am</p><p id="nr-old-next">Midnight to 9am in summer</p></div>
    </div>

    <h2 class="sub">When electricity is cheap, by plan</h2>
    <p class="nr-key"><span class="nr-b"></span> Cheapest window <span class="nr-n"></span> Night rate <span class="nr-d"></span> Day rate <span class="nr-p"></span> Peak</p>
    <ul class="card nr-list">
      <li class="nr-axis" aria-hidden="true"><div class="nr-name"></div><div class="nr-hours"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>12am</span></div><div class="nr-rate"></div></li>
{rows}
    </ul>
    <p class="fine">Per kWh incl. VAT, new-customer discounts included, from rates comparison sites verified in October and November 2026. Plans with a 2am or 11pm window need a smart meter. Confirm with the supplier before you switch.</p>

    <h2 class="sub">Which meter do you have?</h2>
    <ul class="pros">
      <li><b>Smart meter on a smart plan:</b> night is 11pm to 8am, winter and summer.</li>
      <li><b>Day and night meter (NightSaver):</b> 11pm to 8am from late October to late March, and midnight to 9am from late March to late October. A smart meter on a day/night plan keeps these same hours.</li>
      <li><b>24-hour meter or plan:</b> you pay one price at any time, so there's no night rate. <a href="electricity-unit-price.html">Check your unit price</a>.</li>
    </ul>

    <h2 class="sub">Is a night rate worth it for you?</h2>
    <p>Charging a car overnight is where it pays most: <a href="ev.html">see what your car would cost on each plan</a>. For everything else, <a href="calculator.html">compare with your own usage</a>. On a dynamic plan the cheap hours change daily: <a href="./">see today's cheapest hours</a>.</p>

    <section class="plan-faq" aria-labelledby="faq-h">
      <h2 id="faq-h" class="sub">Common questions</h2>
{faq_html}
    </section>
    <p class="fine">Sources: hours from <a href="https://www.electricireland.ie/smart-meter-plan" target="_blank" rel="noopener">Electric Ireland</a>, <a href="https://www.esbnetworks.ie/customer-support/customer-support-queries/meter-reading/smart-meters" target="_blank" rel="noopener">ESB Networks</a> and <a href="https://sseairtricity.com/ie/home/help-centre/understanding-your-bill/rates-and-charges/when-do-night-rates-apply" target="_blank" rel="noopener">SSE Airtricity</a>. Rates and EV windows from <a href="https://www.solarinfo.ie/ev-electricity-tariffs" target="_blank" rel="noopener">SolarInfo</a>. Not affiliated with any supplier.</p>
  </main>
  <script>
    (function () {{
      function show(id, name, left) {{
        var h = Math.floor(left / 60), m = left % 60;
        document.getElementById(id).textContent = name;
        document.getElementById(id + "-next").textContent = "Changes in " + (h ? h + " hr " : "") + m + " min";
      }}
      function tick() {{
        var now = new Date(), t = now.toLocaleTimeString("en-GB", {{ timeZone: "Europe/Dublin", hour: "2-digit", minute: "2-digit" }}).split(":");
        var s = (+t[0]) * 60 + (+t[1]), next = [480, 1020, 1140, 1380].filter(function (x) {{ return x > s; }})[0];
        show("nr-smart", s < 480 || s >= 1380 ? "Night rate" : s >= 1020 && s < 1140 ? "Peak rate" : "Day rate", next ? next - s : 1440 - s + 480);
        var u = now.getUTCHours() * 60 + now.getUTCMinutes(), night = u < 480 || u >= 1380;
        show("nr-old", night ? "Night rate" : "Day rate", night ? (u < 480 ? 480 - u : 1440 - u + 480) : 1380 - u);
      }}
      tick(); setInterval(tick, 20000);
    }})();
  </script>
"""
    pg = head("Electric Ireland night rate times: hours by plan and supplier | StarkGen",
              "Electric Ireland night rate is 11pm to 8am on smart plans. Older meters change in summer. Check if night rate is on right now, and which plans go as low as 10.88c.",
              "ie/night-rate-times.html", "", ld) + body + foot("") + "</body>\n</html>\n"
    return pg.replace("{NAV}", ie_nav("electricity-unit-price.html", ""))

def social_tags():
    """Give every page a preview card for X, WhatsApp, Facebook and so on."""
    for f in ROOT.rglob("*.html"):
        s = f.read_text(); s = re.sub(r'  <meta (?:property="og:|name="twitter:)[^\n]*\n', "", s)
        t = re.search(r"<title>(.*?)</title>", s); d = re.search(r'<meta name="description" content="([^"]*)"', s); c_ = re.search(r'<link rel="canonical" href="([^"]*)"', s)
        if not (t and d and c_): continue
        rel = f.relative_to(ROOT).as_posix()
        img = "night" if "night-rate" in rel else "price" if "unit-price" in rel or rel.startswith("ie/plans") or "prepay" in rel else "home"
        title = t[1].replace(" | StarkGen", "").replace('"', "&quot;")
        tags = "".join(f'  <meta property="og:{k}" content="{v}">\n' for k, v in [("type", "website"), ("site_name", "StarkGen"), ("title", title), ("description", d[1]), ("url", c_[1]),
                       ("image", f"https://starkgen.app/img/share-{img}.png"), ("image:width", "1200"), ("image:height", "630")]) + '  <meta name="twitter:card" content="summary_large_image">\n'
        f.write_text(s.replace('  <meta name="theme-color"', tags + '  <meta name="theme-color"', 1))

def update_nav(path, current, prefix=""):
    s = path.read_text()
    s = re.sub(r'(<nav class="nav" aria-label="Main">\n).*?(\n\s*</nav>)', lambda m: m.group(1) + ie_nav(current, prefix) + m.group(2), s, count=1, flags=re.S)
    path.write_text(s)

def sitemap(urls):
    items = "\n".join(f"  <url><loc>https://starkgen.app/{u.removesuffix('.html')}</loc></url>" for u in urls)
    (ROOT / "sitemap.xml").write_text(f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{items}\n</urlset>\n')

if __name__ == "__main__":
    out = IE / "plans"
    out.mkdir(exist_ok=True)
    (out / "index.html").write_text(overview_page())
    for p in data["plans"]:
        (out / f"{p['id']}.html").write_text(plan_page(p))
    (IE / "fixed-vs-dynamic.html").write_text(fixed_vs_dynamic_page())
    (IE / "electricity-unit-price.html").write_text(unit_price_page())
    (IE / "night-rate-times.html").write_text(night_rate_page())
    (IE / "what-is-prepaypower.html").write_text(prepaypower_page())
    for f, cur in [("index.html", "index.html"), ("calculator.html", "calculator.html"), ("news.html", "news.html"), ("about.html", "about.html"), ("ev.html", "ev.html")]:
        if (IE / f).exists():
            update_nav(IE / f, cur)
    import sys; sys.path.insert(0, str(Path(__file__).resolve().parent))
    import build_uk
    uk_urls = build_uk.build()
    sitemap(["", "ie/", "ie/calculator.html", "ie/electricity-unit-price.html", "ie/night-rate-times.html", "ie/plans/", *[f"ie/plans/{p['id']}.html" for p in data["plans"]],
             "ie/ev.html", "ie/fixed-vs-dynamic.html", "ie/what-is-prepaypower.html", "ie/news.html", "ie/about.html", *uk_urls])
    social_tags()
    print("built", len(data["plans"]) + 1, "supplier pages and sitemap.xml")
