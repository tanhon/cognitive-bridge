"""Probe the built MCP server against a disposable database. Requires tiktoken."""
from __future__ import annotations

import argparse
import json
import math
import pathlib
import shutil
import subprocess
import tempfile

import tiktoken

ROOT = pathlib.Path(__file__).resolve().parents[1]
BUNDLE = ROOT / "skills/cognitive-bridge/scripts/cb.mjs"
NODE = shutil.which("node") or "node"
ENC = tiktoken.get_encoding("o200k_base")


def pack(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def count(data):
    return len(ENC.encode_ordinary(data if isinstance(data, str) else pack(data)))


class Client:
    def __init__(self, bundle, db):
        self.command = [NODE, str(bundle), "mcp", "--db", str(db)]
        self.seq = 0

    def __enter__(self):
        self.proc = subprocess.Popen(self.command, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        return self

    def __exit__(self, *_):
        self.proc.stdin.close()
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.terminate()
            self.proc.wait(timeout=5)
        self.proc.stdout.close()

    def send(self, data):
        self.proc.stdin.write((pack({"jsonrpc": "2.0", **data}) + "\n").encode())
        self.proc.stdin.flush()

    def rpc(self, method, params):
        self.seq += 1
        self.send({"method": method, "params": params, "id": self.seq})
        for line in self.proc.stdout:
            msg = json.loads(line)
            if msg.get("id") != self.seq:
                continue
            if "error" in msg or msg["result"].get("isError"):
                raise RuntimeError(msg)
            return msg["result"]
        raise RuntimeError("Server stopped before responding")

    def start(self):
        init = self.rpc("initialize", {
            "protocolVersion": "2025-03-26", "capabilities": {},
            "clientInfo": {"name": "cb-test", "version": "1.0"},
        })
        self.send({"method": "notifications/initialized"})
        return {"instructions": count(init.get("instructions", "")),
                "tools": count(self.rpc("tools/list", {})["tools"])}

    def query(self, args, view):
        self.args = {**args, "view": view}
        result = self.rpc("tools/call", {"name": "cognitive_context", "arguments": self.args})
        blocks = [block["text"] for block in result["content"]]
        if len(blocks) != 2:
            raise ValueError("Expected one JSON block and one guide")
        return blocks


def load_cases(db):
    script = """import * as f from './experiments/lite_cases.mjs';
    console.log(JSON.stringify({...f,snapshot:f.fixture()}));"""
    data = json.loads(subprocess.check_output(
        [NODE, "--input-type=module", "-e", script], cwd=ROOT))
    subprocess.run([NODE, str(BUNDLE), "import", "--db", str(db)], check=True,
                   input=pack(data["snapshot"]).encode(), stdout=subprocess.DEVNULL)
    shared = {"project": data["project"]}
    for i, p in enumerate(data["positives"]):
        yield "hit", {**shared, "topic": p["topic"], "task": "decision" if i % 2 else "explain"}, p
    for topic in data["negatives"]:
        yield "negative", {**shared, "topic": topic}, {}
    for args in data["boundaries"]:
        yield "fallback", {**shared, "topic": data["positives"][0]["topic"], **args}, {}


def summarize(rows):
    result = {"tasks": len(rows)}
    for key in ("brief", "lite", "with_expansions"):
        values = sorted(row[key] for row in rows)
        result[key] = {"total": sum(values), "mean": round(sum(values)/len(values), 1),
                       "p95": values[math.ceil(.95*len(values))-1]}
    result["saving_pct"] = round(100*(1-result["with_expansions"]["total"]/result["brief"]["total"]), 1)
    return result


def measure(client, cases, baseline):
    output = {"discovery": client.start()}
    if baseline:
        output["baseline_discovery"] = baseline.start()
    rows = []
    first_hits = after_hits = target_hits = expansions = arg_tokens = 0
    for i, (kind, args, expected) in enumerate(cases):
        before = client.query(args, "brief")
        if baseline and baseline.query(args, "brief") != before:
            raise AssertionError(f"brief compatibility failed on case {i+1}")
        after = client.query(args, "lite")
        arg_tokens += count(client.args)
        first, last = json.loads(before[0]), json.loads(after[0])
        if kind == "fallback":
            if before != after:
                raise AssertionError(f"fallback changed case {i+1}")
        elif last.get("view") != "lite":
            raise AssertionError(f"lite skipped case {i+1}")
        elif kind == "hit":
            first_hits += any(n["event"] == expected["expected"] for n in first["notes"])
            after_hits += [n["event"] for n in last["notes"]] == [expected["expected"]]
            target_hits += expected["target"] in [h["id"] for h in last["topic_matches"][:3]]
        elif last["notes"]:
            raise AssertionError(f"unexpected background in negative case {i+1}")
        cost = sum(map(count, after))
        total = cost
        # Fixed stress test: execute a full brief follow-up for one in five
        # ordinary questions. Never count this as observed user behavior.
        if kind != "fallback" and i % 5 == 0:
            repeat = client.query(args, "brief")
            if repeat != before:
                raise AssertionError("read-only replay changed state")
            total += sum(map(count, repeat))
            arg_tokens += count(client.args)
            expansions += 1
        rows.append({"brief": sum(map(count, before)), "lite": cost, "with_expansions": total})
    if after_hits != 10 or target_hits != 10:
        raise AssertionError(f"unexpected hits: {after_hits} background, {target_hits} target")
    output.update(ordinary=summarize(rows[:20]), all=summarize(rows),
                  positive_notes=[first_hits,after_hits], targets_top3=target_hits,
                  expansions=expansions, lite_and_followup_argument_tokens=arg_tokens)
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=pathlib.Path, help="Optional trusted older cb.mjs")
    options = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="cb-lite-") as tmp:
        db = pathlib.Path(tmp) / "test.db"
        cases = list(load_cases(db))
        with Client(BUNDLE, db) as current:
            if options.baseline:
                with Client(options.baseline.resolve(), db) as baseline:
                    result = measure(current, cases, baseline)
            else:
                result = measure(current, cases, None)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
