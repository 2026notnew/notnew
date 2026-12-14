#!/usr/bin/env -S uv run --script
# /// script
# dependencies = ["curl-cffi"]
# ///
"""GET one URL the way Chrome would (TLS fingerprint included) and print
{status, finalUrl, body} as JSON. Some shops' firewalls refuse Node's fetch
outright but serve this; the importer falls back to it on a refusal."""
import json, sys
from curl_cffi import requests

url, accept = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "*/*"
try:
    r = requests.get(url, impersonate="chrome", timeout=20, headers={"Accept": accept})
    print(json.dumps({"status": r.status_code, "finalUrl": r.url, "body": r.text[:4_000_000]}))
except Exception:
    print("null")
