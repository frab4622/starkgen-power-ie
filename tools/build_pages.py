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
        (f"What are {sup}'s rates?", rates_sentence(p) + f" Rates checked {checked_long()}."),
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
    desc = (f"{p['supplier']} dynamic plan, {month_year()}: {short} incl. VAT, plus the market price. What is it, and would it save you money? Free calculator." if b else f"{p['supplier']} dynamic plan, {month_year()}: what it is, what we know so far, and how it compares with every other Irish dynamic tariff.")
    page = head(f"{p['supplier']} rates {month_year()}: dynamic plan explained | StarkGen",
                desc, f"ie/plans/{p['id']}.html", "../", ld) + body + foot("../") + script
    return page.replace("{NAV}", ie_nav("plans/", "../"))

def overview_page():
    rows = []
    for p in data["plans"]:
        b, s = p.get("base_ex_vat"), p.get("standing_ex_vat")
        base = ("Not published" if not b else c(b["day"]) if b["day"] == b["night"] == b["peak"]
                else f"{c(b['night'])} night, {c(b['day'])} day, {c(b['peak'])} peak")
        stand = "Not published" if not s else f"{eur(s['urban'])} urban, {eur(s['rural'])} rural"
        rows.append(f'          <tr><th scope="row"><a href="{esc(p["id"])}.html">{esc(p["supplier"])}</a><span>{esc(p["plan"])}</span></th><td>{esc(base)}</td><td>{esc(stand)}</td></tr>')
    body = f"""
  <main id="main" class="page">
    <h1 class="page-title">Dynamic electricity plans in Ireland</h1>
    <p class="lede">Every supplier's dynamic tariff side by side. Each one adds its base rate to the half-hourly market price. Rates include VAT and were checked {checked_long()}.</p>
    <div class="card plan-table-wrap">
      <table class="cmp-table plan-overview">
        <thead><tr><th scope="col">Supplier</th><th scope="col">Base rate on top of the market price</th><th scope="col">Standing charge a year</th></tr></thead>
        <tbody>
{chr(10).join(rows)}
        </tbody>
      </table>
    </div>
    <p class="fine">Plus the PSO levy, {eur(data['pso_ex_vat_month'] * 12)} a year on every plan. Base rates differ by time of day on some plans: night 23:00 to 08:00, peak 17:00 to 19:00.</p>
    <h2 class="sub">Which one is cheapest for you?</h2>
    <p>That depends on when you use electricity. <a href="../calculator.html">Compare the plans with your own usage</a>, or check what charging an electric car would cost on each one with the <a href="../ev.html">EV charging calculator</a>.</p>
  </main>
"""
    page = head(f"Electricity rates in Ireland compared, {month_year()}: every supplier's dynamic plan | StarkGen",
                "Electric Ireland, Bord Gáis, Energia, Yuno, PrepayPower and SSE side by side: base rates, standing charges and which is cheapest for your home.",
                "ie/plans/", "../") + body + foot("../") + "</body>\n</html>\n"
    return page.replace("{NAV}", ie_nav("plans/", "../"))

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
    for f, cur in [("index.html", "index.html"), ("calculator.html", "calculator.html"), ("news.html", "news.html"), ("about.html", "about.html"), ("ev.html", "ev.html")]:
        if (IE / f).exists():
            update_nav(IE / f, cur)
    import sys; sys.path.insert(0, str(Path(__file__).resolve().parent))
    import build_uk
    uk_urls = build_uk.build()
    sitemap(["", "ie/", "ie/calculator.html", "ie/plans/", *[f"ie/plans/{p['id']}.html" for p in data["plans"]],
             "ie/ev.html", "ie/news.html", "ie/about.html", *uk_urls])
    print("built", len(data["plans"]) + 1, "supplier pages and sitemap.xml")
