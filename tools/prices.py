"""Read recent Irish market prices from Supabase (public read key) and work out
plan averages and yearly example costs. Used by build_pages.py."""
import json, urllib.request, datetime as dt
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Europe/Dublin")
URL = "https://osokltdozdvgcidsjpjq.supabase.co/rest/v1/ie_prices"
KEY = "sb_publishable_voMBAgntLaHj99TGkVyuwQ_lzblGhAS"

def _page(start, end, offset):
    q = (f"{URL}?select=start_utc,price_eur_mwh&start_utc=gte.{start}&start_utc=lt.{end}"
         f"&order=start_utc&limit=1000&offset={offset}")
    req = urllib.request.Request(q, headers={"apikey": KEY, "Authorization": f"Bearer {KEY}"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)

def load(days):
    """Half-hour prices for the last `days` full Irish days: {date: [(slot, c_per_kwh, band)]}."""
    today = dt.datetime.now(TZ).date()
    start = dt.datetime.combine(today - dt.timedelta(days=days + 1), dt.time(), TZ).astimezone(dt.timezone.utc)
    end = dt.datetime.combine(today, dt.time(), TZ).astimezone(dt.timezone.utc)
    s, e = start.strftime("%Y-%m-%dT%H:%M:%SZ"), end.strftime("%Y-%m-%dT%H:%M:%SZ")
    pages = (days + 1) * 48 // 1000 + 1
    with ThreadPoolExecutor(8) as ex:
        rows = [r for chunk in ex.map(lambda k: _page(s, e, k * 1000), range(pages)) for r in chunk]
    out = {}
    for r in rows:
        t = dt.datetime.fromisoformat(r["start_utc"]).astimezone(TZ)
        band = "night" if t.hour >= 23 or t.hour < 8 else "peak" if 17 <= t.hour < 19 else "day"
        out.setdefault(t.date(), []).append((t.hour * 2 + (t.minute >= 30), float(r["price_eur_mwh"]) / 10, band))
    out = {d: v for d, v in out.items() if len(v) >= 40}
    return dict(sorted(out.items())[-days:])

def averages(days, plans, vat, cap):
    """Average all-in unit price per band (c/kWh incl. VAT) for each plan with published base rates."""
    res = {}
    for p in plans:
        b = p.get("base_ex_vat")
        if not b: continue
        acc = {"day": [], "night": [], "peak": [], "all": []}
        for slots in days.values():
            for _, m, band in slots:
                v = (min(max(m, 0), cap) + b[band]) * vat
                acc[band].append(v); acc["all"].append(v)
        res[p["id"]] = {k: sum(v) / len(v) for k, v in acc.items() if v}
    return res

# ---- yearly cost model (same as compare.js) --------------------------------
RAW = [12,11,10,10,10,10,10,11,12,13,14,16,20,25,30,32,29,24,20,18,17,17,17,18,19,19,18,18,18,19,21,24,28,33,39,42,41,38,35,32,28,25,22,19,17,15,14,13]
PROFILE = [v / sum(RAW) for v in RAW]
HPM = [1.9,1.7,1.4,1.0,0.6,0.35,0.3,0.3,0.45,0.9,1.4,1.7]

def yearly(days, unit_fn, standing, pso, kwh, ev=0, hp=0, flex=.15):
    hpmean = sum(HPM[d.month - 1] for d in days) / len(days)
    tot = 0
    for d, slots in days.items():
        unit = unit_fn(slots)
        w = sum(PROFILE[i] for i, _, _ in slots)
        home = (kwh - ev - hp) / 365; hpd = hp / 365 * HPM[d.month - 1] / hpmean
        use = [home * PROFILE[i] / w + hpd / len(slots) for i, _, _ in slots]
        c = sum(u * (1 - flex) * un for u, un in zip(use, unit))
        c += sum(use) * flex * (sum(sorted(unit)[:6]) / 6)
        if ev:
            night = sorted(un for (i, _, _), un in zip(slots, unit) if i >= 44 or i < 16)[:4]
            c += ev / 365 * sum(night) / len(night)
        tot += c / 100
    return tot * 365 / len(days) + standing + pso

def plan_unit_fn(p, vat, cap):
    b = p["base_ex_vat"]
    return lambda slots: [(min(max(m, 0), cap) + b[band]) * vat for _, m, band in slots]

HOMES = {"typical": (4200, 0, 0, .15), "ev": (6700, 2500, 0, .25), "heatpump": (8200, 0, 4000, .15)}

def fixed_vs_dynamic(days, plans, vat, cap, pso):
    out = {}
    for name, (kwh, ev, hp, flex) in HOMES.items():
        dyn = {p["supplier"]: round(yearly(days, plan_unit_fn(p, vat, cap), p["standing_ex_vat"]["urban"] * vat, pso, kwh, ev, hp, flex))
               for p in plans if p.get("base_ex_vat") and p.get("standing_ex_vat")}
        out[name] = {"kwh": kwh, "dynamic": dyn,
                     "standard_42_4": round(yearly(days, lambda s: [42.4] * len(s), 262, pso, kwh, ev, hp, flex)),
                     "discount_28_49": round(yearly(days, lambda s: [28.49] * len(s), 262, pso, kwh, ev, hp, flex))}
    out["_from"], out["_to"] = str(min(days)), str(max(days))
    return out
