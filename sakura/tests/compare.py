"""ブラウザ版（core.js）の計算が Python 版と同じ結果になるか確かめる。Node.js が必要。

    mw4\\.venv\\Scripts\\python.exe sakura\\tests\\compare.py

先に export_data.py を実行しておくこと。HAN 86 の全探索を含むので 1 分ほどかかる（ケースごとに並列で計算する）。
"""

import json
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "mw4", "src"))
from custom_score import rank_customs  # noqa: E402
from db import fetch_weapons  # noqa: E402
from killtime import kill_time  # noqa: E402
from standard_score import standard_scores  # noqa: E402
from stat_catalog import STAT_CATALOG, stat_value  # noqa: E402

RULES = {"unavailable": ["stock:3", "laser:5"], "incompatible": [["muzzle:2", "stock:1"], ["barrel:2", "underbarrel:4"]]}
ALL = list(STAT_CATALOG)
# (武器id, 最大セット数, 固定, 項目, ルール。None は incompatible.json のまま)
CASES = [
    (1, 5, {}, None, None),
    (1, 2, {}, ALL, None),
    (10, 5, {}, None, None),
    (10, 5, {"stock": 1}, [3, 21, 26], RULES),
    (10, 3, {}, ALL, RULES),
    (10, 0, {}, None, None),
    (11, 5, {}, [27, 28, 29, 30], None),
    (12, 10, {}, [44, 45], None),
    (13, 4, {}, ALL, None),
    (14, 5, {"laser": 2, "ammo": 1}, [6, 44], None),
    (15, 5, {}, None, None),
]


def run_case(case):
    """Python 版で 1 ケースを計算する。"""
    weapon_id, max_count, fixed, stats, rules = case
    with tempfile.TemporaryDirectory() as tmp:
        kwargs = {}
        if rules:
            path = os.path.join(tmp, "rules.json")
            unavailable = {}
            for item in rules["unavailable"]:
                slot, ident = item.split(":")
                unavailable.setdefault(slot, []).append(int(ident))
            with open(path, "w", encoding="utf-8") as f:
                json.dump({str(weapon_id): {**rules, "unavailable": unavailable}}, f)
            kwargs["rules_path"] = path
        r = rank_customs(weapon_id, max_count, fixed, stats, 20, **kwargs)
    return {
        "weapon": weapon_id, "max": max_count, "fixed": fixed, "stats": stats, "rules": rules,
        "total": r["total"],
        "results": [{"average": x["average"], "values": list(x["values"].values()),
                     "scores": list(x["scores"].values()), "attachments": x["attachments"]}
                    for x in r["results"]],
    }


def main():
    weapons = fetch_weapons()
    expected = {"customs": [], "scores": {}, "killtime": []}
    for n, (col, _, higher) in STAT_CATALOG.items():
        expected["scores"][n] = standard_scores([stat_value(w, col) for w in weapons], higher)
    for w in weapons:
        for d in (5, 10, 15, 20, 30, 40, 50):
            for hp in (100, 150):
                for mode in ("pure", "ads", "sprint"):
                    r = kill_time(w, d, hp=hp, include_ads=mode == "ads", include_sprint=mode == "sprint")
                    expected["killtime"].append({"id": w["id"], "d": d, "hp": hp, "mode": mode, **r})

    with tempfile.TemporaryDirectory() as tmp:
        with ProcessPoolExecutor(max_workers=min(4, os.cpu_count() or 1)) as pool:
            expected["customs"] = list(pool.map(run_case, CASES))
        path = os.path.join(tmp, "expected.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(expected, f)
        return subprocess.run(["node", os.path.join(HERE, "compare.mjs"), path]).returncode


if __name__ == "__main__":
    sys.exit(main())
