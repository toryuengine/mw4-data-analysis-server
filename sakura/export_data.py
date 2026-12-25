"""手元の DB と incompatible.json から、公開サイト用のデータ public/cod/mw4/data/mw4.json を作る。

    mw4\\.venv\\Scripts\\python.exe sakura\\export_data.py

書き出すのは武器・アタッチメント・カテゴリー・除外ルール・項目の一覧だけ。
学習画面の戦績（loadout / match_record など）と DB の接続情報は読まない・書き出さない。
"""

import json
import os
import sys
from datetime import date
from decimal import Decimal

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "mw4", "src"))
from brute_force import SLOTS, format_item, load_rules  # noqa: E402
from custom_score import DEFAULT_MAX_COUNT, DEFAULT_TOP, DELTA_COLUMNS, RULES_PATH  # noqa: E402
from db import fetch_attachments, fetch_categories, fetch_weapons  # noqa: E402
from killtime import DEFAULT_HP  # noqa: E402
from stat_catalog import DEFAULT_SELECTED, KILLTIME_DISTANCE, STAT_CATALOG  # noqa: E402

OUT_PATH = os.path.join(HERE, "public", "cod", "mw4", "data", "mw4.json")
NOT_STATS = {"id", "weapon_id", "ident", "name"}


def number(v):
    return float(v) if isinstance(v, Decimal) else v


def export_attachments(weapon_id):
    """{スロット名: [{ident, name, mods: {カラム名: 0 以外の増減値}}, ...]}"""
    return {
        slot: [
            {"ident": ident, "name": row["name"],
             "mods": {k: number(v) for k, v in row.items() if k not in NOT_STATS and v}}
            for ident, row in rows.items()
        ]
        for slot, rows in fetch_attachments(weapon_id).items()
    }


def export_rules(weapon_id):
    unavailable, incompatible = load_rules(RULES_PATH, weapon_id)
    order = lambda item: (SLOTS.index(item[0]), item[1])  # noqa: E731
    return {
        "unavailable": sorted(format_item(s, i) for s, idents in unavailable.items() for i in idents),
        "incompatible": sorted([format_item(*item) for item in sorted(pair, key=order)] for pair in incompatible),
    }


def main():
    weapons = [
        {**{k: number(v) for k, v in w.items()},
         "attachments": export_attachments(w["id"]), "rules": export_rules(w["id"])}
        for w in fetch_weapons()
    ]
    data = {
        "updated": date.today().isoformat(),
        "slots": SLOTS,
        "stats": [{"n": n, "col": col, "label": label, "higher": higher}
                  for n, (col, label, higher) in STAT_CATALOG.items()],
        "defaultSelected": DEFAULT_SELECTED,
        "deltaColumns": sorted(DELTA_COLUMNS),
        "killtimeDistance": KILLTIME_DISTANCE,
        "defaultHp": DEFAULT_HP,
        "defaultMaxCount": DEFAULT_MAX_COUNT,
        "defaultTop": DEFAULT_TOP,
        "categories": fetch_categories(),
        "weapons": weapons,
    }
    # 書きかけのファイルが残らないよう、別名で書いてから置き換える
    tmp = OUT_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, OUT_PATH)
    count = sum(len(rows) for w in weapons for rows in w["attachments"].values())
    print(f"{OUT_PATH}\n武器 {len(weapons)} / アタッチメント {count} / {os.path.getsize(OUT_PATH):,} バイト")


if __name__ == "__main__":
    main()
