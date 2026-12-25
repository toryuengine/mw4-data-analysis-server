// compare.py から呼ばれる。Python の結果（引数の JSON）と core.js の結果を比べる。
import { readFileSync } from "node:fs";
import { killTime, rankCustoms, standardScores, statValue } from "../public/cod/mw4/assets/core.js";

const expected = JSON.parse(readFileSync(process.argv[2], "utf8"));
const data = JSON.parse(readFileSync(new URL("../public/cod/mw4/data/mw4.json", import.meta.url), "utf8"));
const weapon = (id) => data.weapons.find((w) => w.id === id);
let failed = 0;
const near = (a, b) => (a === null || b === null ? a === b : Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)));
const check = (ok, text) => { if (!ok) { failed++; console.log("NG", text); } };

for (const s of data.stats) {
  const got = standardScores(data.weapons.map((w) => statValue(data, w, s.col)), s.higher);
  check(got.every((v, i) => near(v, expected.scores[s.n][i])), `偏差値 ${s.label}`);
}
for (const e of expected.killtime) {
  const w = weapon(e.id);
  const r = killTime(w, e.d, e.hp, { pure: 0, ads: w.ads_in_time, sprint: w.sprint_to_fire }[e.mode] || 0);
  check(near(r.ttk, e.ttk) && r.stk === e.stk && r.damage === e.damage && r.enoughAmmo === e.enough_ammo,
    `キルタイム ${w.name} ${e.d}m ${e.mode}`);
}
for (const e of expected.customs) {
  const w = weapon(e.weapon);
  const start = performance.now();
  const r = rankCustoms(data, w, {
    maxCount: e.max, fixed: e.fixed, rules: e.rules || w.rules, top: 20,
    stats: (e.stats || data.defaultSelected).map((n) => data.stats.find((s) => s.n === n)),
  });
  const name = `${w.name} ${e.max} 個`;
  check(r.total === e.total, `${name}: 組み合わせ数 ${r.total} / ${e.total}`);
  check(r.results.length === e.results.length, `${name}: 件数`);
  const key = (x, id) => JSON.stringify(data.slots.map((s) => (x.attachments[s] ? id(x.attachments[s]) : 0)));
  let sameOrder = 0;
  r.results.forEach((x, i) => {
    const y = e.results[i];
    check(near(x.average, y.average), `${name}: ${i + 1} 位の平均 ${x.average} / ${y.average}`);
    // 平均が同じカスタムどうしは順番が入れ替わってよいので、同じカスタムを探して値を比べる
    const kx = key(x, (a) => a.ident);
    if (kx === key(y, (a) => a[0])) sameOrder++;
    const z = e.results.find((c) => key(c, (a) => a[0]) === kx);
    if (z) check(x.values.every((v, k) => near(v, z.values[k])) && x.scores.every((v, k) => near(v, z.scores[k])), `${name}: ${i + 1} 位の値`);
    else check(near(x.average, e.results.at(-1).average), `${name}: ${i + 1} 位が Python 版にない`);
  });
  console.log(`${name}: ${r.total.toLocaleString()} 通り ${((performance.now() - start) / 1000).toFixed(2)} 秒、順位一致 ${sameOrder}/${r.results.length}`);
}
console.log(failed ? `${failed} 件の不一致` : "すべて一致");
process.exit(failed ? 1 : 0);
