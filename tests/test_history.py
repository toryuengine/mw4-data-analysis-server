"""history.py の確認。DB は使わない。

    mw4\\.venv\\Scripts\\python.exe tests\\test_history.py
"""

import copy
import json
import os
import sys
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, ROOT)
import history  # noqa: E402

with open(os.path.join(ROOT, "public", "cod", "mw4", "data", "mw4.json"), encoding="utf-8") as f:
    DATA = json.load(f)


class HistoryTest(unittest.TestCase):
    def setUp(self):
        self.new = copy.deepcopy(DATA)
        self.weapon = next(w for w in self.new["weapons"] if w["name"] == "VEL 46")
        self.stock = self.weapon["attachments"]["stock"][0]

    def lines(self):
        return [f"{c['weapon']}|{c['target']}|" + (c.get("text") or f"{c['label']} {c['old']}→{c['new']}")
                for c in history.diff(DATA, self.new)]

    def test_same(self):
        self.assertEqual(self.lines(), [])

    def test_weapon_stat(self):
        old = self.weapon["rpm"]
        self.weapon["rpm"] = 900
        self.weapon["range4_damage"] = None
        self.assertEqual(self.lines(), [f"VEL 46||RPM {old}→900", "VEL 46||距離 4 段階目のダメージ 14→なし"])

    def test_attachment_stat(self):
        self.stock["mods"]["mobility"] = 5      # 増減値
        del self.stock["mods"]["ads_spread"]    # 0 になった %
        self.stock["mods"]["reload_time"] = -2.5
        t = f"VEL 46|ストック「{self.stock['name']}」|"
        self.assertCountEqual(self.lines(), [t + "機動性 +7→+5", t + "ADSブレ +18%→0%", t + "リロード 0%→-2.5%"])

    def test_add_and_remove(self):
        self.weapon["attachments"]["guard"] = [{"ident": 1, "name": "新ガード", "mods": {"power": 1}}]
        removed = self.weapon["attachments"]["stock"].pop()
        gone = self.new["weapons"].pop(1)
        self.new["weapons"].append({**copy.deepcopy(self.weapon), "id": 99, "name": "新武器"})
        self.assertCountEqual(self.lines(), [
            "VEL 46|ガード「新ガード」|追加", f"VEL 46|ストック「{removed['name']}」|削除",
            "新武器||武器を追加（アタッチメント 36 個）", f"{gone['name']}||武器を削除"])

    def test_rules(self):
        self.weapon["rules"] = {"unavailable": ["stock:1"], "incompatible": [["stock:2", "ammo:1"]]}
        lines = self.lines()
        self.assertEqual(len(lines), 2)
        self.assertIn("「付けられない」に変更", lines[0])
        self.assertIn("一緒に付けられない", lines[1])

    def test_update(self):
        first = history.update([], "2026-01-01", [], "公開")
        second = history.update(first, "2026-01-02", [{"weapon": "A"}])
        self.assertEqual([e["date"] for e in second], ["2026-01-02", "2026-01-01"])
        # 同じ日は入れ替え。メモは指定しなければ残す
        again = history.update(second, "2026-01-01", [{"weapon": "B"}])
        self.assertEqual((again[1]["note"], again[1]["changes"], len(again)), ("公開", [{"weapon": "B"}], 2))
        # 変更を元に戻したら、その日の分は消える
        self.assertEqual(history.update(second, "2026-01-02", []), first)


if __name__ == "__main__":
    unittest.main()
