// 計算だけをまとめたファイル（画面にも通信にも触らない）。
// Python 版の src/standard_score.py・killtime.py・brute_force.py・custom_score.py と同じ計算をする。

// ---------- 偏差値 ----------

/** 値ごとの偏差値（母標準偏差）。null は計算から除き、結果も null。全部同じ値なら 50。 */
export function standardScores(values, higherIsBetter = true) {
  const nums = values.filter((v) => v !== null);
  if (!nums.length) return values.map(() => null);
  const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
  const same = nums.every((v) => v === nums[0]);
  const sd = Math.sqrt(nums.reduce((a, v) => a + (v - avg) ** 2, 0) / nums.length);
  const sign = higherIsBetter ? 1 : -1;
  return values.map((v) => (v === null ? null : same ? 50 : 50 + (sign * 10 * (v - avg)) / sd));
}

export function average(values) {
  const nums = values.filter((v) => v !== null);
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

// ---------- キルタイム ----------

const TTK_COLUMNS = [
  "rpm", "muzzle_velocity", "pre_fire_delay", "sprint_to_fire", "magazine_size",
  "range1_max", "range1_damage", "range2_max", "range2_damage",
  "range3_max", "range3_damage", "range4_max", "range4_damage",
];
const STAGES = [1, 2, 3, 4].map((n) => [`range${n}_max`, `range${n}_damage`]);

/** 距離 distance(m) での 1 発のダメージ。境目の距離は次の段階に入れる。 */
export function damageAt(weapon, distance) {
  let last = null;
  for (const [maxKey, damageKey] of STAGES) {
    if (weapon[damageKey] === null) continue;
    last = Math.trunc(weapon[damageKey]);
    if (weapon[maxKey] === null || distance < weapon[maxKey]) return last;
  }
  return last;
}

/** キルタイム(ms) と必要な弾数。extra は最初に足す時間（ADS・ダッシュ硬直）。 */
export function killTime(weapon, distance, hp, extra = 0) {
  const damage = damageAt(weapon, distance);
  const stk = Math.ceil(hp / damage);
  const ttk = (weapon.pre_fire_delay || 0) + (stk - 1) * (60000 / weapon.rpm)
    + (distance / weapon.muzzle_velocity) * 1000 + extra;
  return { damage, stk, ttk, enoughAmmo: weapon.magazine_size === null || stk <= weapon.magazine_size };
}

/** 列にない計算で出す項目（キルタイム）。 */
function computedStats(data) {
  const d = data.killtimeDistance, hp = data.defaultHp;
  return {
    ttk: (w) => killTime(w, d, hp).ttk,
    ttk_sprint: (w) => killTime(w, d, hp, w.sprint_to_fire || 0).ttk,
  };
}

/** 武器の、その項目の値（計算で出す項目にも対応）。 */
export function statValue(data, weapon, col) {
  const f = computedStats(data)[col];
  return f ? f(weapon) : weapon[col];
}

// ---------- カスタム総当たり ----------

/** 固定するアタッチメントが付けられるか確かめる。だめなら Error。label は "stock:1" を表示名にする関数。 */
function checkFixed(fixed, maxCount, rules, label) {
  const items = Object.entries(fixed).map(([slot, ident]) => `${slot}:${ident}`);
  if (items.length > maxCount) {
    throw new Error(`固定するアタッチメント（${items.length} 個）が最大セット数（${maxCount}）より多いです`);
  }
  const bad = items.find((item) => rules.unavailable.includes(item));
  if (bad) throw new Error(`${label(bad)}は「付けられないアタッチメント」に設定されています`);
  const pair = rules.incompatible.find((p) => p.every((item) => items.includes(item)));
  if (pair) throw new Error(`${label(pair[0])}と${label(pair[1])}は一緒に付けられない設定です`);
}

/**
 * 全組み合わせの中で偏差値を出し、選んだ項目の平均が高い順に top 件を返す。
 *
 * 100 万通り以上でもメモリーを使わないよう、組み合わせは保存せずに 2 回たどる。
 *   1 回目: 項目ごとの平均と標準偏差を出す
 *   2 回目: 組み合わせごとの偏差値の平均を出し、上位だけ残す
 *
 * fixed: {スロット名: ident}、stats: data.stats の要素の配列、
 * rules: {unavailable: ["stock:3"], incompatible: [["stock:1", "muzzle:2"]]}
 * onProgress(回, 数えた数, 全体の数または null)
 */
export function rankCustoms(data, weapon, { maxCount, fixed, stats, rules, top, label = String, onProgress }) {
  if (maxCount < 0) throw new Error("最大セット数は 0 以上にしてください");
  checkFixed(fixed, maxCount, rules, label);

  // 値の合計が必要な列だけを扱う
  const computed = computedStats(data);
  const needsTtk = stats.some((s) => computed[s.col]);
  const cols = [...new Set([
    ...stats.filter((s) => !computed[s.col]).map((s) => s.col),
    ...(needsTtk ? TTK_COLUMNS : []),
  ])];
  const C = cols.length, K = stats.length;
  const base = cols.map((c) => weapon[c]);
  const isDelta = cols.map((c) => data.deltaColumns.includes(c));

  const makeItem = (slot, a) => ({
    slot, ident: a.ident, name: a.name, key: `${slot}:${a.ident}`,
    mods: Float64Array.from(cols, (c) => a.mods[c] || 0), conflicts: new Set(),
  });
  const fixedItems = [], order = [];
  for (const slot of data.slots) {
    const list = weapon.attachments[slot] || [];
    if (slot in fixed) {
      fixedItems.push(makeItem(slot, list.find((a) => a.ident === fixed[slot])));
    } else {
      const items = list.map((a) => makeItem(slot, a)).filter((i) => !rules.unavailable.includes(i.key));
      if (items.length) order.push(items);
    }
  }
  const byKey = new Map([...fixedItems, ...order.flat()].map((i) => [i.key, i]));
  for (const [a, b] of rules.incompatible) {
    if (byKey.has(a) && byKey.has(b)) {
      byKey.get(a).conflicts.add(byKey.get(b));
      byKey.get(b).conflicts.add(byKey.get(a));
    }
  }

  // sums の n 行目 = n 個付けたときの増減値の合計
  const sums = new Float64Array((data.slots.length + 1) * C);
  const chosen = [];
  const push = (item) => {
    const from = chosen.length * C;
    for (let c = 0; c < C; c++) sums[from + C + c] = sums[from + c] + item.mods[c];
    chosen.push(item);
  };
  fixedItems.forEach(push);

  function walk(index, visit) {
    if (index === order.length) return visit();
    walk(index + 1, visit); // このスロットには付けない
    if (chosen.length >= maxCount) return;
    for (const item of order[index]) {
      if (item.conflicts.size && chosen.some((o) => item.conflicts.has(o))) continue;
      push(item);
      walk(index + 1, visit);
      chosen.pop();
    }
  }

  // 今の組み合わせの、付けた後の値を values に入れる（基本値が null の項目は使わない）
  const applied = (c) => {
    if (base[c] === null) return null;
    const total = sums[chosen.length * C + c];
    return isDelta[c] ? base[c] + total : base[c] * (1 + total / 100);
  };
  const colIndex = stats.map((s) => cols.indexOf(s.col));
  const ttkIndex = TTK_COLUMNS.map((c) => cols.indexOf(c));
  const isNull = stats.map((s, k) => !computed[s.col] && base[colIndex[k]] === null);
  const values = new Float64Array(K);
  const modified = {};
  const fill = () => {
    if (needsTtk) for (let i = 0; i < TTK_COLUMNS.length; i++) modified[TTK_COLUMNS[i]] = applied(ttkIndex[i]);
    for (let k = 0; k < K; k++) {
      if (!isNull[k]) values[k] = colIndex[k] < 0 ? computed[stats[k].col](modified) : applied(colIndex[k]);
    }
  };

  // 1 回目。桁落ちを防ぐため、最初の値からの差で合計する
  let total = 0;
  const first = new Float64Array(K), sum = new Float64Array(K), sum2 = new Float64Array(K);
  const varies = new Array(K).fill(false);
  walk(0, () => {
    fill();
    if (total === 0) first.set(values);
    for (let k = 0; k < K; k++) {
      const d = values[k] - first[k];
      if (d !== 0) varies[k] = true;
      sum[k] += d;
      sum2[k] += d * d;
    }
    if (++total % 500000 === 0 && onProgress) onProgress(1, total, null);
  });
  const mean = first.map((f, k) => f + sum[k] / total);
  const sd = sum2.map((s, k) => Math.sqrt(s / total - (sum[k] / total) ** 2));
  const scoreOf = (k) => (varies[k]
    ? 50 + ((stats[k].higher ? 10 : -10) * (values[k] - mean[k])) / sd[k] : 50);

  // 2 回目。同じ平均なら付ける数が少ないほうが上（計算の誤差は同じ平均とみなす）
  const used = stats.map((_, k) => k).filter((k) => !isNull[k]);
  const best = [];
  const before = (key, count, r) => key > r.key || (key === r.key && count < r.count);
  let seen = 0;
  if (used.length) walk(0, () => {
    fill();
    let s = 0;
    for (const k of used) s += scoreOf(k);
    const avg = s / used.length, key = Math.round(avg * 1e9), count = chosen.length;
    if (best.length < top || before(key, count, best[best.length - 1])) {
      let at = best.length;
      while (at > 0 && before(key, count, best[at - 1])) at--;
      best.splice(at, 0, {
        key, count, average: avg,
        attachments: Object.fromEntries(chosen.map((i) => [i.slot, { ident: i.ident, name: i.name }])),
        values: stats.map((_, k) => (isNull[k] ? null : values[k])),
        scores: stats.map((_, k) => (isNull[k] ? null : scoreOf(k))),
      });
      if (best.length > top) best.pop();
    }
    if (++seen % 500000 === 0 && onProgress) onProgress(2, seen, total);
  });

  return { total, results: best.map(({ average: avg, attachments, values: v, scores }) => (
    { average: avg, attachments, values: v, scores })) };
}
