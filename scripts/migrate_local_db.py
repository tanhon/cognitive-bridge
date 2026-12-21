#!/usr/bin/env python3
"""Migrate local ~/.cognitive-bridge/knowledge.db into a deployed Cognitive Bridge Cloud MCP Worker."""
import argparse
import json
import os
import sqlite3
import urllib.request
from contextlib import closing
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True, help="Worker base URL, e.g. https://cognitive-bridge-mcp.<subd>.workers.dev")
    parser.add_argument("--token", required=True, help="Worker API_TOKEN")
    parser.add_argument("--db", type=Path, default=Path(os.getenv("COGNITIVE_BRIDGE_DB") or "~/.cognitive-bridge/knowledge.db"))
    args = parser.parse_args()

    db_path = args.db.expanduser().resolve()
    with closing(sqlite3.connect(db_path.as_uri() + "?mode=ro", uri=True)) as db:
        db.row_factory = sqlite3.Row
        snapshot = {
            "targets": [dict(r) for r in db.execute("SELECT * FROM targets ORDER BY id")],
            "events": [dict(r) for r in db.execute("SELECT * FROM events ORDER BY rowid")],
            "routes": [dict(r) for r in db.execute("SELECT * FROM routes ORDER BY name")],
        }

    url = args.url.rstrip("/") + "/api/import"
    req = urllib.request.Request(
        url,
        data=json.dumps(snapshot, ensure_ascii=False).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {args.token}",
            "User-Agent": "cognitive-bridge-migrator/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        print(resp.read().decode("utf-8"))


if __name__ == "__main__":
    main()
