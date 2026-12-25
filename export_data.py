"""手元の DB と incompatible.json から、公開サイト用のデータ public/cod/mw4/data/mw4.json を作る。
前回の公開データと比べて、ホームに出す更新履歴（data/history.json）も書く。

    mw4\\.venv\\Scripts\\python.exe export_data.py --check                   # 書かずに変更点だけ見る
    mw4\\.venv\\Scripts\\python.exe export_data.py
    mw4\\.venv\\Scripts\\python.exe export_data.py --note "シーズン2 開始"   # 見出しのメモを付ける

同じ日に何度実行しても、その日の変更は 1 件にまとまる（その日の最初の状態を history_base.json に残して比べる）。

書き出すのは武器・アタッチメント・カテゴリー・除外ルール・項目の一覧だけ。
学習画面の戦績（loadout / match_record など）と DB の接続情報は読まない・書き出さない。
"""

import argparse
import json
import os
import sys
from datetime import date
from decimal import Decimal

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "mw4", "src"))
from brute_force import SLOTS, format_item, load_rules  # noqa: E402
from custom_score import DEFAULT_MAX_COUNT, DEFAULT_TOP, DELTA_COLUMNS, RULES_PATH  # noqa: E402
from db import fetch_attachments, fetch_categories, fetch_weapons  # noqa: E402
from killtime import DEFAULT_HP  # noqa: E402
from stat_catalog import DEFAULT_SELECTED, KILLTIME_DISTANCE, STAT_CATALOG  # noqa: E402

sys.path.insert(0, HERE)
import history  # noqa: E402

DATA_DIR = os.path.join(HERE, "public", "cod", "mw4", "data")
OUT_PATH = os.path.join(DATA_DIR, "mw4.json")
HISTORY_PATH = os.path.join(DATA_DIR, "history.json")
BASE_PATH = os.path.join(HERE, "history_base.json")  # その日の最初の公開データ（アップロードしない）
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


def read_json(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path, value, **options):
    # 書きかけのファイルが残らないよう、別名で書いてから置き換える
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(value, f, ensure_ascii=False, **options)
    os.replace(tmp, path)


def build_data(today):
    weapons = [
        {**{k: number(v) for k, v in w.items()},
         "attachments": export_attachments(w["id"]), "rules": export_rules(w["id"])}
        for w in fetch_weapons()
    ]
    return {
        "updated": today,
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


def main():
    parser = argparse.ArgumentParser(description="公開サイト用のデータと更新履歴を作る")
    parser.add_argument("--check", action="store_true", help="ファイルを書かずに変更点だけ表示する")
    parser.add_argument("--note", help="今日の更新に付けるメモ（例: シーズン2 開始）")
    args = parser.parse_args()

    today = date.today().isoformat()
    data = build_data(today)
    published = read_json(OUT_PATH, data)
    base = read_json(BASE_PATH)
    if not base or base["date"] != today:
        base = {"date": today, "data": published}
    changes = history.diff(base["data"], data)

    for c in changes:
        print(" ", c["weapon"], c["target"], c.get("text") or f"{c['label']} {c['old']} → {c['new']}")
    print(f"変更 {len(changes)} 件")
    if args.check:
        return

    # 中身が前回と同じなら「データ更新日」を変えない
    if {**published, "updated": today} == data:
        data["updated"] = published["updated"]
    entries = history.update(read_json(HISTORY_PATH, []), today, changes, args.note)
    # 途中で止まってもやり直せるよう、比べる元 → 履歴 → 本体の順に書く
    if changes:
        write_json(BASE_PATH, base, separators=(",", ":"))
    write_json(HISTORY_PATH, entries, indent=1)
    write_json(OUT_PATH, data, separators=(",", ":"))
    count = sum(len(rows) for w in data["weapons"] for rows in w["attachments"].values())
    print(f"{OUT_PATH}\n武器 {len(data['weapons'])} / アタッチメント {count} / 更新日 {data['updated']}")


if __name__ == "__main__":
    main()
