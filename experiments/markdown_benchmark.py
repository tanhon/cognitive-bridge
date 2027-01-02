"""Compare SQL lite, Markdown, and hybrid reads over actual local MCP transports."""
from __future__ import annotations

import json
import pathlib
import statistics
import tempfile
from contextlib import ExitStack

from lite_benchmark import BUNDLE, ROOT, Client, count, load_cases

NOTES = ROOT / "examples" / "markdown"
INDEX = NOTES / "personal" / "Index.md"
# Every case expects exactly these headings in addition to the global preference.
CASES = [
    ("Atlas", "接着上次的 Atlas 继续", ["接续", "交接"]),
    ("Atlas", "最后一个名额，两人都想要，怎么防止超卖？", ["从信号量想到临界区", "预约容量的约束"]),
    ("Atlas", "多个进程扣减库存能否共用一把锁", ["从信号量想到临界区", "预约容量的约束"]),
    ("Atlas", "通知失败后，订单还在吗？", ["我对回滚的疑问", "通知投递"]),
    ("Atlas", "继续分析消息重试", ["通知投递"]),
    ("Atlas", "事务回滚的边界", ["我对回滚的疑问"]),
    ("Atlas", "如何让使用者调整按钮的颜色？", []),
    ("Atlas", "分页游标回退", []),
    ("Lantern", "继续", ["接续", "交接"]),
    ("Lantern", "最后一席怎么避免超卖？", ["从信号量想到临界区", "库存同步"]),
    ("", "使用者怎么知道是否错过了值得使用的旧知识？", ["区分接触过和会使用"]),
    ("", "消息重试", []),
]


def doc_size(project):
    files = [NOTES / "personal" / "Thinking.md"]
    if project:
        files.extend([NOTES / "personal" / (project + ".md"),
                      NOTES / (project.lower() + "-repo") / "HANDOFF.md"])
    return sum(count(file.read_text(encoding="utf-8")) for file in files)


def note_query(client, args):
    result = client.rpc("tools/call", {"name": "cognitive_notes", "arguments": args})
    return result["content"][0]["text"]


def growth_test(tmp):
    """Hold the relevant note constant while appending unrelated sections."""
    index = tmp / "Index.md"
    note = tmp / "concepts.md"
    index.write_text("## 全局\n- [个人](concepts.md)\n", encoding="utf-8")
    initial = "## 临界区\n关键词：超卖\n两个执行者是否共享同一把锁？\n"
    rows = []
    reader = Client(BUNDLE, tmp / "unused.db")
    reader.command.extend(["--memory-index", str(index), "--markdown-only"])
    with reader:
        reader.start()
        for n in (0, 10, 100, 500):
            body = initial + "".join(
                f"\n## 归档笔记 {i}\n整理图书馆的借阅编号与封面配色。\n" for i in range(n))
            note.write_text(body, encoding="utf-8")
            response = note_query(reader, {"topic": "如何避免超卖？"})
            if [c["title"] for c in json.loads(response)["cards"]] != ["临界区"]:
                raise AssertionError("growth test lost the original card")
            rows.append({"other_sections": n, "raw": count(body), "returned": count(response)})
    if (tmp / "unused.db").exists():
        raise AssertionError("Unexpected database during growth test")
    return rows


def measure(tmp):
    db = tmp / "trial.db"
    list(load_cases(db))
    with ExitStack() as stack:
        clients = {}
        discovery = {}
        for mode in ["sql_lite", "markdown", "hybrid"]:
            client = Client(BUNDLE, tmp / "unused.db" if mode == "markdown" else db)
            if mode != "sql_lite":
                client.command.extend(["--memory-index", str(INDEX)])
            if mode == "markdown":
                client.command.append("--markdown-only")
            clients[mode] = stack.enter_context(client)
            discovery[mode] = client.start()
        rows = []
        expansions = []
        for n, (project, topic, expected) in enumerate(CASES, 1):
            args = {"topic": topic}
            if project:
                args["project"] = project
            base = clients["sql_lite"].query(args, "lite")
            pure = note_query(clients["markdown"], args)
            both = clients["hybrid"].query(args, "lite")
            docs = json.loads(pure)
            merged = json.loads(both[0])
            titles = [c["title"] for c in docs["cards"]]
            if titles != ["偏好", *expected] or merged["markdown"]["cards"] != docs["cards"]:
                raise AssertionError((n, titles, expected))
            if n in (2, 10):
                card = next(c for c in docs["cards"] if c.get("more"))
                detail = {"project": project, "ref": card["ref"]}
                block = note_query(clients["hybrid"], detail)
                if "两个进程" not in block:
                    raise AssertionError("lost expansion")
                expansions.append(count(block))
            rows.append({"case": n, "sql_lite": sum(map(count, base)),
                         "raw_md": doc_size(project), "markdown": count(pure),
                         "hybrid": sum(map(count, both))})
        if (tmp / "unused.db").exists():
            raise AssertionError("Markdown-only mode touched SQLite")
    means = {k: round(statistics.mean(row[k] for row in rows), 1) for k in rows[0] if k != "case"}
    with_expansions = (sum(row["hybrid"] for row in rows) + sum(expansions)) / len(rows)
    return {"discovery": discovery, "rows": rows, "mean": means, "growth": growth_test(tmp), "expansion_tokens": expansions,
            "hybrid_plus_two_expansions_mean": round(with_expansions, 1)}


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="cb-notes-") as tmp:
        print(json.dumps(measure(pathlib.Path(tmp)), indent=2))
