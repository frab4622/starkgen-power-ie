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
        (f"What are {sup}'s rates?", rates_sentence(p) + " " + avg_sentence(p) + f" Rates checked {checked_long()}."),
        (f"Is {sup}'s dynamic plan cheaper than a fixed rate?", "It depends on when you use electricity. Homes that can run the dishwasher, washing machine or car charger at night or on windy days save most. Use the calculator on this page with your own usage or smart meter file to see your answer."),
        ("How much does it cost to charge an electric car on it?", "Charging overnight in the cheapest half hours is usually the cheapest way. Our EV charging calculator works it out for your car and mileage on every plan."),
    ]

# ---- shared navigation for Ireland pages (href relative to /ie/) ------------
IE_NAV = [("index.html", "Today"), ("calculator.html", "Compare plans"), ("plans/", "Suppliers"),
          ("ev.html", "EV charging"), ("news.html", "Energy news"), ("about.html", "About")]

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
      <nav aria-label="More"><a href="{prefix}about.html#terms">Terms</a><a href="{prefix}about.html#privacy">Privacy</a><a href="{prefix}plans/">Suppliers</a></nav>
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
      <h2 id="avg-h">What you actually paid per kWh, last 30 days</h2>
      <div class="avg-tiles">{tiles}</div>
      <p class="fine">Average of every half hour, market price included, incl. VAT. Updated {UPDATED_LONG}.</p>
    </section>
"""

def explainer_link(p):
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
    <h1 class="page-title">{esc(name)}</h1>
    <p class="lede">What {esc(p['supplier'])}'s dynamic tariff costs, how its price is built, and whether it would save you money compared with what you pay now. Rates checked {checked_long()}.</p>
{avg_card(p)}{explainer_link(p)}

    <div class="plan-top">
      <section class="pw-card" aria-labelledby="rates-h">
        <h2 id="rates-h">Rates, including VAT</h2>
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
        rows.append(f'          <tr><th scope="row">{names[k]}</th><td>{fmt(v["standard_42_4"])}</td><td>{fmt(v["discount_28_49"])}</td><td>{fmt(cost)}<span>{esc(sup)}</span></td></tr>')
    t = r["typical"]; e = r["ev"]
    save_std = t["standard_42_4"] - best["typical"][1]; gap_disc = best["typical"][1] - t["discount_28_49"]
    ev_save = e["standard_42_4"] - best["ev"][1]
    qa = [
        ("Can you still get a fixed-rate electricity plan in Ireland?", "Hardly. Most suppliers withdrew fixed-price plans by early 2026 and moved to variable, smart and dynamic tariffs. What's still sold as 'fixed term' usually fixes the contract length and discount, not the price itself."),
        ("Is dynamic electricity cheaper than a fixed or standard rate?", f"Against a standard rate, yes for most homes: over the last 12 months a typical home would have saved about {fmt(save_std)} on the cheapest dynamic plan. But a 12-month new-customer discount at around 28.5c per kWh was cheaper still, by about {fmt(gap_disc)} a year."),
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
      <p>True fixed-price plans have almost disappeared in Ireland. Against a <b>standard rate</b>, a dynamic plan saved a typical home about <b>{fmt(save_std)} a year</b>. But a <b>12-month new-customer discount</b> was cheaper still: {fmt(t["discount_28_49"])} a year against {fmt(best["typical"][1])}. With an electric car, dynamic saved about <b>{fmt(ev_save)}</b> against a standard rate.</p>
    </div>

    <h2 class="sub">What three homes would have paid in a year</h2>
    <div class="card plan-table-wrap">
      <table class="cmp-table fvd-table">
        <thead><tr><th scope="col">Home</th><th scope="col">Standard rate (42.4c)</th><th scope="col">12-month discount (28.49c)</th><th scope="col">Cheapest dynamic plan</th></tr></thead>
        <tbody>
{chr(10).join(rows)}
        </tbody>
      </table>
    </div>
    <p class="fine">Real day-ahead prices from {span}, urban standing charges, 9% VAT and the PSO levy. Each home moves 15% of its use to the cheapest hours (25% with a car, which charges overnight). The standard rate is the Irish average 24-hour rate in November 2026; the discount is Electric Ireland's advertised new-customer rate. Both use a €262 standing charge as an example. Dynamic plan rates checked {checked_long()}.</p>

    <h2 class="sub">Your home will be different</h2>
    <p>When you use electricity matters more than how much. <a href="calculator.html">Put in your own rates or your smart meter file</a> to get your answer, or see <a href="ev.html">what charging your car would cost</a> on each plan.</p>

    <section class="plan-faq" aria-labelledby="faq-h">
      <h2 id="faq-h" class="sub">Common questions</h2>
{faq_html}
    </section>
    <p class="fine">Sources: <a href="https://selectra.ie/energy/guides/prices/fixed-rate-electricity-plans" target="_blank" rel="noopener">Selectra</a> (fixed plans withdrawn), <a href="https://www.electricireland.ie/switch" target="_blank" rel="noopener">Electric Ireland</a> (new-customer rate), supplier price lists on our <a href="plans/">suppliers page</a>. An estimate, not financial advice.</p>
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
    cost = (f"<p>For a typical home using 4,200 kWh a year, that works out at about <b>€{yr:,}</b> a year, including the service charge and PSO levy, worked out on every half hour of the last 12 months. PrepayPower doesn't publish a standing charge for this plan, so add that if your top-up screen shows one.</p>" if yr else "")
    qa = [
        ("What is PrepayPower?", "PrepayPower is an Irish pay-as-you-go electricity and gas supplier. Instead of getting a bill, you top up credit in advance and your meter uses it up as you go. It's run by Yuno Ltd, the same Irish company behind the bill-pay supplier Yuno Energy."),
        ("How do I top up PrepayPower?", "In the PrepayPower app, online on its website, or in any shop with a Payzone terminal. You can also set up automatic top-ups in the app so your balance never runs low."),
        ("What happens if my PrepayPower credit runs out?", "Your power is cut off until you top up. If you can't top up straight away, you can turn on Emergency Credit, a €20 advance that's paid back from your next top-ups."),
        ("How much does PrepayPower cost?", (avg_sentence(pp) + " " if a else "") + f"On top of that comes a service charge of {service*100:.2f}c a day and the PSO levy."),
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
    (IE / "what-is-prepaypower.html").write_text(prepaypower_page())
    for f, cur in [("index.html", "index.html"), ("calculator.html", "calculator.html"), ("news.html", "news.html"), ("about.html", "about.html"), ("ev.html", "ev.html")]:
        if (IE / f).exists():
            update_nav(IE / f, cur)
    import sys; sys.path.insert(0, str(Path(__file__).resolve().parent))
    import build_uk
    uk_urls = build_uk.build()
    sitemap(["", "ie/", "ie/calculator.html", "ie/plans/", *[f"ie/plans/{p['id']}.html" for p in data["plans"]],
             "ie/ev.html", "ie/fixed-vs-dynamic.html", "ie/what-is-prepaypower.html", "ie/news.html", "ie/about.html", *uk_urls])
    print("built", len(data["plans"]) + 1, "supplier pages and sitemap.xml")
