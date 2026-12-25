"""公開データ（mw4.json）の前と後を比べて、ホームに出す更新履歴を作る。

DB やファイルには触らない。export_data.py から使う。
値は表示用の文字列にする（アタッチメントは「+7」「-4%」、値なしは「なし」）。
"""

SLOT_LABELS = {
    "muzzle": "マズル", "barrel": "バレル", "laser": "レーザー", "site": "サイト",
    "stock": "ストック", "underbarrel": "アンダーバレル", "ammo": "弾薬",
    "rear_grip": "リアグリップ", "magazine": "マガジン", "guard": "ガード",
}

# stat_catalog.py にない列と、変更点として読みやすい名前にしたい列
LABELS = {
    "name": "名前", "fire_mode": "射撃モード", "category_id": "カテゴリー",
    "rechamber_speed": "再装填速度", "zoom": "ズーム倍率", "hip_strafe_accuracy": "横移動時の腰だめ命中率",
    "ads_rechamber_accuracy": "ADS再装填精度", "hip_rechamber_accuracy": "腰だめ再装填精度",
    "dmg_head": "ダメージ（頭）", "dmg_head_multiplier": "頭の倍率", "dmg_neck": "ダメージ（首）",
    "dmg_upper_torso": "ダメージ（胸）", "dmg_lower_torso": "ダメージ（腹）",
    "dmg_upper_arm": "ダメージ（上腕）", "dmg_lower_arm": "ダメージ（前腕）",
    "dmg_upper_leg": "ダメージ（太もも）", "dmg_lower_leg": "ダメージ（すね）",
    **{f"range{n}_max": f"距離 {n} 段階目の上限(m)" for n in range(1, 5)},
    **{f"range{n}_damage": f"距離 {n} 段階目のダメージ" for n in range(1, 5)},
}
SKIP = {"id", "attachments", "rules"}


def text(value):
    if value is None:
        return "なし"
    if isinstance(value, float):
        return f"{value:.2f}".rstrip("0").rstrip(".")
    return str(value)


def mod_text(value, is_delta):
    sign = "+" if value > 0 else ""
    return f"{sign}{text(value)}{'' if is_delta else '%'}"


def by(rows, key):
    return {r[key]: r for r in rows}


def items_of(weapon):
    """{"stock:1": (スロット, アタッチメント)}"""
    return {f"{slot}:{a['ident']}": (slot, a) for slot, rows in weapon["attachments"].items() for a in rows}


def diff(old, new):
    """変更点のリスト。各要素は {weapon, target, text} か {weapon, target, label, old, new}。

    target はアタッチメントの表示名（武器本体なら ""）。
    """
    labels = {**{s["col"]: s["label"] for s in new["stats"]}, **LABELS}
    delta = set(new["deltaColumns"])
    categories = [{c["id"]: c["name"] for c in d["categories"]} for d in (old, new)]
    before, after = by(old["weapons"], "id"), by(new["weapons"], "id")
    out = []

    def label_of(item):
        slot, a = item
        return f"{SLOT_LABELS.get(slot, slot)}「{a['name']}」"

    for weapon_id, w in after.items():
        items = items_of(w)
        if weapon_id not in before:
            out.append({"weapon": w["name"], "target": "", "text": f"武器を追加（アタッチメント {len(items)} 個）"})
            continue
        b = before[weapon_id]

        def add(target="", **change):
            out.append({"weapon": w["name"], "target": target, **change})

        for col in w:
            if col in SKIP or b.get(col) == w[col]:
                continue
            values = (b.get(col), w[col])
            if col == "category_id":
                values = tuple(names.get(v) for names, v in zip(categories, values))
            add(label=labels.get(col, col), old=text(values[0]), new=text(values[1]))

        old_items = items_of(b)
        for key, (slot, a) in items.items():
            target = label_of((slot, a))
            if key not in old_items:
                add(target, text="追加")
                continue
            o = old_items[key][1]
            if o["name"] != a["name"]:
                add(target, label="名前", old=o["name"], new=a["name"])
            for col in [*a["mods"], *(c for c in o["mods"] if c not in a["mods"])]:
                x, y = o["mods"].get(col, 0), a["mods"].get(col, 0)
                if x != y:
                    add(target, label=labels.get(col, col), old=mod_text(x, col in delta), new=mod_text(y, col in delta))
        for key in old_items.keys() - items.keys():
            add(label_of(old_items[key]), text="削除")

        # 除外ルール（追加・削除したアタッチメント自身の分は、上の「追加」「削除」で足りる）
        both = items.keys() & old_items.keys()
        rules = [(set(r["unavailable"]), {tuple(p) for p in r["incompatible"]}) for r in (b["rules"], w["rules"])]
        for key in sorted((rules[0][0] ^ rules[1][0]) & both):
            add(label_of(items[key]), text="「付けられない」に変更" if key in rules[1][0] else "「付けられる」に変更")
        for pair in sorted(rules[0][1] ^ rules[1][1]):
            if set(pair) <= both:
                names = "と".join(label_of(items[k]) for k in pair)
                add(names, text="一緒に付けられない" if pair in rules[1][1] else "一緒に付けられるように変更")

    for weapon_id, b in before.items():
        if weapon_id not in after:
            out.append({"weapon": b["name"], "target": "", "text": "武器を削除"})
    return out


def update(entries, today, changes, note=None):
    """今日の分を入れ替えた更新履歴（新しい順）を返す。変更もメモもなければ今日の分は作らない。"""
    current = next((e for e in entries if e["date"] == today), {})
    note = note if note is not None else current.get("note", "")
    rest = [e for e in entries if e["date"] != today]
    if not changes and not note:
        return rest
    return sorted([{"date": today, "note": note, "changes": changes}, *rest], key=lambda e: e["date"], reverse=True)
