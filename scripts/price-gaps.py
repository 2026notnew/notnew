#!/usr/bin/env -S uv run --script
# /// script
# dependencies = ["curl-cffi"]
# ///
"""Fill two price-research gaps in ~/notnew-server/prices/prices.tsv.

Fiesta Red 1960s Fender: Reverb's public listings API (asking prices; the API
ignores state=sold, so there are no sold rows from it).
Watches: vintage dealers on Shopify whose products.json is public.

Appends new rows only (dedupe by url). No LLM calls.
Usage: price-gaps.py [--dry-run] [--prices PATH]
"""
import argparse
import csv
import datetime
import os
import re
import sys
import time

from curl_cffi import requests

PRICES = os.path.expanduser("~/notnew-server/prices/prices.tsv")
COLS = ["category", "maker", "model", "condition_year", "price", "currency", "usd",
        "kind", "source", "url", "date_seen"]
TODAY = datetime.date.today().isoformat()

FENDER_MODELS = [
    ("Precision Bass", r"precision|p[- ]?bass"),
    ("Jazz Bass", r"jazz ?bass|j[- ]?bass"),
    ("Bass VI", r"bass ?vi\b"),
    ("Stratocaster", r"stratocaster|\bstrat\b"),
    ("Telecaster", r"telecaster|\btele\b"),
    ("Esquire", r"esquire"),
    ("Jazzmaster", r"jazzmaster"),
    ("Jaguar", r"jaguar"),
    ("Mustang", r"mustang"),
    ("Duo-Sonic", r"duo[- ]?sonic"),
    ("Musicmaster", r"musicmaster"),
    ("Coronado", r"coronado"),
    ("Electric XII", r"electric xii|xii"),
    ("Maverick", r"maverick"),
    ("Bronco", r"bronco"),
]
# Reissues and loose parts share the "Fiesta Red" + year wording with real 1960s guitars.
REISSUE = re.compile(r"american vintage|\bav ?ii\b|\bavri\b|reissue|custom shop|relic|"
                     r"\bmij\b|japan|mexic|\bclassic series|road worn|vintera|\b'?6\d s\b", re.I)
PART = re.compile(r"\b(body|neck|pickguard|loaded|parts?|headstock decal)\b(?!\s*(wood|binding))", re.I)
WHOLE_GUITAR_BODY = re.compile(r"(korina|alder|ash|one piece)\s+body", re.I)

WATCH_SHOPS = [
    # host, source name, product filter
    ("www.craftandtailored.com", "Craft & Tailored", lambda p: p["product_type"].lower() == "timepiece"),
    ("www.oliverandclarke.com", "Oliver & Clarke", lambda p: "watch" in p["product_type"].lower()
     or p["product_type"] == "Pre Owned"),
    # Not shop.hodinkee.com: its feed is ~16k mostly modern dropship items, every one flagged
    # unavailable, so asking vs sold can't be told apart.
]
EXTRA_BRANDS = ["Grand Seiko", "Heuer", "Gallet", "Universal Geneve", "Jaeger-LeCoultre", "LeCoultre",
                "Vacheron Constantin", "Audemars Piguet", "Patek Philippe", "A. Lange & Söhne", "Breguet",
                "Blancpain", "Panerai", "Tudor", "Omega", "Rolex", "Cartier", "Zenith", "Longines",
                "Breitling", "IWC", "Movado", "Hamilton", "Seiko", "Doxa", "Enicar", "Eberhard",
                "Wittnauer", "Bulova", "Tissot", "Nivada", "Yema", "Zodiac", "Favre-Leuba", "Mido",
                "Girard-Perregaux", "Ulysse Nardin", "Piaget", "Chopard", "Hermès", "Tiffany & Co."]


def get(url, **kw):
    for attempt in range(4):
        try:
            r = requests.get(url, impersonate="chrome", timeout=40, **kw)
            if r.status_code == 200:
                return r
            print(f"  {r.status_code} {url}", file=sys.stderr)
        except Exception as e:
            print(f"  error {url}: {e}", file=sys.stderr)
        time.sleep(2 * (attempt + 1))
    return None


def fiesta_rows():
    rows, url = [], ("https://api.reverb.com/api/listings?query=fiesta%20red&make=fender"
                     "&year_min=1959&year_max=1969&per_page=50")
    while url:
        r = get(url, headers={"Accept-Version": "3.0", "X-Display-Currency": "USD"})
        if not r:
            break
        d = r.json()
        for l in d["listings"]:
            title = l["title"]
            cond = (l.get("condition") or {}).get("display_name", "")
            if cond in ("Brand New", "Mint", "B-Stock") or REISSUE.search(title):
                continue
            if PART.search(title) and not WHOLE_GUITAR_BODY.search(title):
                continue
            if "fiesta" not in (title + " " + (l.get("finish") or "")).lower():
                continue
            year = re.search(r"\b(19[56]\d)\b", title) or re.search(r"\b(19[56]\d)\b", l.get("year") or "")
            if not year:
                continue
            model = next((m for m, pat in FENDER_MODELS if re.search(pat, title, re.I)), None)
            if not model:
                continue
            refin = " refin" if re.search(r"refin|refinish", title + " " + (l.get("finish") or ""), re.I) else ""
            price = float(l["price"]["amount"])
            rows.append({
                "category": "Guitars", "maker": "Fender", "model": f"{model} 1960s" if year.group(1) >= "1960" else f"{model} 1950s",
                "condition_year": f"{year.group(1)} Fiesta Red{refin}, {cond}".rstrip(", "),
                "price": f"{price:.2f}", "currency": "USD", "usd": str(round(price)),
                "kind": "asking", "source": f"Reverb ({l.get('shop_name', '').strip()})",
                "url": l["_links"]["web"]["href"].split("?")[0], "date_seen": TODAY,
            })
        url = d.get("_links", {}).get("next", {}).get("href")
    return rows


def brand_for(product, brands):
    hay = " ".join([product["vendor"], product["title"], " ".join(product["tags"])])
    for b in sorted(brands, key=len, reverse=True):
        if re.search(r"(?<![\w])" + re.escape(b) + r"(?![\w])", hay, re.I):
            return b
    return ""


def watch_rows(brands):
    rows = []
    for host, source, keep in WATCH_SHOPS:
        home = get(f"https://{host}/")
        cur = re.search(r'Shopify\.currency\s*=\s*\{"active":"(\w+)"', home.text if home else "")
        if not cur or cur.group(1) != "USD":
            print(f"  skip {host}: shop currency {cur and cur.group(1)}", file=sys.stderr)
            continue
        page = 1
        while True:
            r = get(f"https://{host}/products.json?limit=250&page={page}")
            ps = r.json().get("products", []) if r else []
            if not ps:
                break
            for p in ps:
                if not keep(p) or not p["variants"]:
                    continue
                v = p["variants"][0]
                price = float(v["price"] or 0)
                if price < 50:
                    continue
                maker = brand_for(p, brands)
                if not maker:
                    continue
                title = re.sub(r"\s+", " ", p["title"]).strip()
                year = re.search(r"\b(19[0-9]\d|20[0-2]\d)s?\b", title)
                model = re.sub(r"^\W*(unpolished|nos|rare)\W*", "", title, flags=re.I)
                model = re.sub(r"\b(19|20)\d\ds?\b", "", model)
                model = re.sub(re.escape(maker), "", model, count=1, flags=re.I)
                model = re.sub(r"\s+", " ", model).strip(" -–,")
                rows.append({
                    "category": "Watches", "maker": maker, "model": model,
                    "condition_year": (year.group(0) if year else "vintage/pre-owned"),
                    "price": f"{price:.2f}", "currency": "USD", "usd": str(round(price)),
                    "kind": "asking" if v.get("available") else "asking (sold out)",
                    "source": source, "url": f"https://{host}/products/{p['handle']}", "date_seen": TODAY,
                })
            page += 1
            time.sleep(1)
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--prices", default=PRICES)
    a = ap.parse_args()
    with open(a.prices, newline="") as f:
        existing = list(csv.DictReader(f, delimiter="\t"))
    seen = {r["url"] for r in existing}
    brands = {r["maker"] for r in existing if r["category"] == "Watches" and r["maker"]} | set(EXTRA_BRANDS)

    added = []
    for name, rows in (("fiesta", fiesta_rows()), ("watches", watch_rows(brands))):
        new = []
        for r in rows:
            if r["url"] not in seen:
                seen.add(r["url"])
                new.append(r)
        print(f"{name}: {len(rows)} found, {len(new)} new")
        added += new

    if added and not a.dry_run:
        with open(a.prices, "a", newline="") as f:
            w = csv.DictWriter(f, fieldnames=COLS, delimiter="\t", lineterminator="\n")
            w.writerows(added)
    for r in added:
        print("\t".join(r[c] for c in COLS))
    print(f"{'would add' if a.dry_run else 'added'} {len(added)} rows", file=sys.stderr)


if __name__ == "__main__":
    main()
