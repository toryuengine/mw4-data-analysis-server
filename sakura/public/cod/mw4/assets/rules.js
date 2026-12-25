// アタッチメントの除外設定。閲覧者のブラウザ（localStorage）にだけ保存し、サーバーには送らない。
// 形: {unavailable: ["stock:3", ...], incompatible: [["stock:1", "muzzle:2"], ...]}

const storageKey = (weapon) => `mw4.rules.${weapon.id}`;

/** その武器のアタッチメントの {"stock:1": アタッチメント名} */
export function itemNames(weapon) {
  return Object.fromEntries(Object.entries(weapon.attachments)
    .flatMap(([slot, list]) => list.map((a) => [`${slot}:${a.ident}`, a.name])));
}

const slotOf = (item) => item.split(":")[0];
const samePair = (a, b) => a.every((item) => b.includes(item));

/** 保存した内容から、今のデータにないアタッチメントや壊れた値を取り除く。 */
function clean(rules, weapon) {
  const names = itemNames(weapon);
  const known = (item) => typeof item === "string" && Object.hasOwn(names, item);
  const list = (v) => (Array.isArray(v) ? v : []);
  return {
    unavailable: list(rules?.unavailable).filter(known),
    incompatible: list(rules?.incompatible)
      .filter((p) => Array.isArray(p) && p.length === 2 && p.every(known) && slotOf(p[0]) !== slotOf(p[1])),
  };
}

/** 戻り値の customized は、閲覧者が初期設定から変えているか。 */
export function loadRules(weapon) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(weapon)));
    if (saved) return { ...clean(saved, weapon), customized: true };
  } catch { /* 保存が使えない・壊れているときは初期設定を使う */ }
  return { ...clean(weapon.rules, weapon), customized: false };
}

/** 保存できなければ例外になる（プライベートモードなど）。 */
export function saveRules(weapon, { unavailable, incompatible }) {
  localStorage.setItem(storageKey(weapon), JSON.stringify({ unavailable, incompatible }));
}

export function resetRules(weapon) {
  localStorage.removeItem(storageKey(weapon));
}

/** 組み合わせを追加できない理由。追加できるなら null。 */
export function pairProblem(rules, a, b) {
  if (!a || !b) return "アタッチメントを 2 つ選んでください。";
  if (slotOf(a) === slotOf(b)) {
    return "同じスロットのアタッチメントはもともと一緒に付けられません。違うスロットから選んでください。";
  }
  if (rules.incompatible.some((p) => samePair(p, [a, b]))) return "その組み合わせは登録済みです。";
  return null;
}
