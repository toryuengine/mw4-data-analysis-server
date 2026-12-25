// 画面の表示。ページごとの処理は一番下の PAGES から呼ぶ。
// 条件は URL（?s=1&s=2 …）に入るので、同じ画面をブックマークや共有で開ける。
import { average, killTime, standardScores, statValue } from "./core.js";
import { itemNames, loadRules, pairProblem, resetRules, saveRules } from "./rules.js";

// 左のメニューとホームのカード: [ページ, URL, 名前, アイコン, ホームに出す説明]
const MENU = [
  ["home", "index.php", "ホーム", '<path d="M3 11l9-8 9 8"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>'],
  ["weaponlist", "weapon-list.php", "武器一覧", '<path d="M9 6h12"/><path d="M9 12h12"/><path d="M9 18h12"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    "全武器の基本ステータスを表で見ます。武器ごとに、使わないアタッチメントも設定できます。"],
  ["weapons", "compare.php", "武器比較", '<path d="M3 3v18h18"/><rect x="7" y="12" width="3" height="6"/><rect x="12" y="8" width="3" height="10"/><rect x="17" y="5" width="3" height="13"/>',
    "選んだ項目の偏差値で武器を比べます。"],
  ["customs", "customs.php", "カスタム総当たり", '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
    "アタッチメントの全組み合わせから、選んだ項目が高いカスタムを探します。"],
  ["killtime", "killtime.php", "キルタイム", '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/><path d="M9 2h6"/>',
    "距離ごとのキルタイムと、倒すのに必要な弾数を比べます。"],
];
const SLOT_LABELS = {
  muzzle: "マズル", barrel: "バレル", laser: "レーザー", site: "サイト", stock: "ストック",
  underbarrel: "アンダーバレル", ammo: "弾薬", rear_grip: "リアグリップ", magazine: "マガジン", guard: "ガード",
};
// 項目を選ぶ画面のグループ: [名前, 最初の番号, 最後の番号]
const STAT_GROUPS = [
  ["バー", 1, 5], ["連射・威力", 6, 9], ["機動性", 10, 17], ["射程・弾薬", 18, 20], ["操作性", 21, 26],
  ["命中率（エイム時）", 27, 32], ["命中率（腰だめ撃ち）", 33, 40], ["ダメージ", 41, 43], ["キルタイム", 44, 45],
];
const DISTANCES = [5, 10, 15, 20, 30, 40, 50];
const KILLTIME_MODES = {
  pure: "撃ち始めから",
  ads: "エイム開始から（ADS 込み）",
  sprint: "ダッシュ後から（ダッシュ硬直込み）",
};
const MAX_TOP = 200;

// ---------- 小さな関数 ----------

const query = new URLSearchParams(location.search);
const $ = (selector) => document.querySelector(selector);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const each = (list, f) => list.map(f).join("");
const attr = (on, name) => (on ? name : "");
const slotLabel = (slot) => SLOT_LABELS[slot] || slot;

/** URL の整数。ないとき・整数でないときは fallback。 */
function intParam(name, fallback = null) {
  const text = (query.get(name) || "").trim();
  return /^-?\d{1,9}$/.test(text) ? Number(text) : fallback;
}

/** 100 以上は整数、それ以外は小数 2 桁まで。 */
function num(v) {
  if (v === null) return "-";
  return Math.abs(v) >= 100 ? v.toFixed(0) : String(Number(v.toFixed(2)));
}
const fixed = (v, digits) => (v === null ? "-" : v.toFixed(digits));

/** 偏差値に合わせたセルの背景色（50 より上は緑、下は赤。離れるほど濃い）。 */
function tint(score) {
  if (score === null) return "";
  const strength = Math.min(Math.abs(score - 50) / 25, 1) * 0.55;
  return `background-color: rgba(${score >= 50 ? "34, 197, 94" : "239, 68, 68"}, ${strength.toFixed(2)});`;
}

const notice = (text, kind = "") => `<div class="notice ${kind}">${esc(text)}</div>`;
const pageHead = (title, text) => `<header class="page-head"><h1>${esc(title)}</h1><p>${text}</p></header>`;

const svgIcon = (paths) => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

function renderLayout(page, updated) {
  const active = page === "weapon" ? "weaponlist" : page;
  document.body.innerHTML = `
    <div class="layout">
      <aside class="sidebar">
        <div class="brand"><span class="brand-mark">MW4</span><span class="brand-text">武器分析</span></div>
        <nav class="menu">${each(MENU, ([id, href, label, icon]) => `
          <a href="${href}" class="menu-item ${attr(active === id, "is-active")}" ${attr(active === id, 'aria-current="page"')}>
            ${svgIcon(icon)}<span>${label}</span>
          </a>`)}
        </nav>
        ${updated ? `<div class="sidebar-foot">データ更新日 ${esc(updated)}</div>` : ""}
      </aside>
      <main class="content" id="content"></main>
    </div>
    <div class="loading" id="loading" role="status" hidden>
      <div class="spinner"></div><p id="loading-text"></p>
      <button type="button" class="ghost-button" id="cancel">中止する</button>
    </div>`;
}

/** 見出しをクリックすると並べ替える。data-autosubmit を付けた入力は、変えたらすぐ送信する。 */
function addCommonEvents() {
  document.addEventListener("click", (e) => {
    const th = e.target.closest("table.sortable th");
    if (!th) return;
    const table = th.closest("table"), index = th.cellIndex, asc = th.dataset.order !== "asc";
    for (const h of table.querySelectorAll("th")) delete h.dataset.order;
    th.dataset.order = asc ? "asc" : "desc";
    const value = (row) => row.cells[index].dataset.sort ?? row.cells[index].textContent.trim();
    const compare = (a, b) => {
      const x = value(a), y = value(b), nx = parseFloat(x), ny = parseFloat(y);
      return !isNaN(nx) && !isNaN(ny) ? nx - ny : x.localeCompare(y, "ja");
    };
    table.tBodies[0].append(...[...table.tBodies[0].rows].sort((a, b) => (asc ? compare(a, b) : compare(b, a))));
  });
  document.addEventListener("change", (e) => {
    if ("autosubmit" in e.target.dataset) return e.target.form.submit();
    const picker = e.target.closest("details.picker");
    if (picker?.dataset.unit) {
      const count = [...picker.querySelectorAll("input, select")]
        .filter((i) => (i.type === "checkbox" ? i.checked : i.value)).length;
      picker.querySelector(".picker-count").textContent = `${count} ${picker.dataset.unit}`;
    }
  });
}

// ---------- 項目選び ----------

function selectedStats(data) {
  const numbers = query.has("submitted") ? query.getAll("s").map(Number) : data.defaultSelected;
  return [...new Set(numbers)].map((n) => data.stats.find((s) => s.n === n)).filter(Boolean);
}

function statPicker(data, selected, open) {
  return `
    <details class="picker" data-unit="項目" ${attr(open, "open")}>
      <summary><span>偏差値を出す項目</span><span class="picker-count">${selected.length} 項目</span></summary>
      <div class="picker-body">${each(STAT_GROUPS, ([name, from, to]) => `
        <div class="picker-group">
          <div class="picker-group-name">${name}</div>
          <div class="chips">${each(data.stats.filter((s) => s.n >= from && s.n <= to), (s) => `
            <label class="chip" title="${s.higher ? "大きい" : "小さい"}ほど良い">
              <input type="checkbox" name="s" value="${s.n}" ${attr(selected.includes(s), "checked")}>
              <span><b>${s.n}</b> ${esc(s.label)}</span>
            </label>`)}
          </div>
        </div>`)}
      </div>
    </details>
    <input type="hidden" name="submitted" value="1">`;
}

const statHeads = (stats) => each(stats, (s) => `<th>${esc(s.label)}</th>`);

// ---------- ホーム ----------

/** 1 回分の更新。武器ごとに、同じアタッチメントの変更を 1 行にまとめる。 */
function historyEntry(entry, open) {
  const weapons = new Map();
  for (const c of entry.changes) {
    if (!weapons.has(c.weapon)) weapons.set(c.weapon, new Map());
    const targets = weapons.get(c.weapon);
    if (!targets.has(c.target)) targets.set(c.target, []);
    targets.get(c.target).push(c.text ? esc(c.text)
      : `${esc(c.label)} <span class="muted">${esc(c.old)}</span> → <b>${esc(c.new)}</b>`);
  }
  return `
    <details class="picker" ${attr(open, "open")}>
      <summary><span><time datetime="${esc(entry.date)}">${esc(entry.date.replaceAll("-", "/"))}</time>${entry.note ? `　${esc(entry.note)}` : ""}</span>
        <span class="picker-count">${entry.changes.length ? `${entry.changes.length} 件の変更` : ""}</span></summary>
      <div class="picker-body history-body">${each([...weapons], ([name, targets]) => `
        <div class="history-weapon"><b>${esc(name)}</b><ul>${each([...targets], ([target, list]) => `
          <li>${target ? `${esc(target)}：` : ""}${list.join("、")}</li>`)}</ul></div>`)
        || '<p class="hint">武器のデータの変更はありません。</p>'}
      </div>
    </details>`;
}

/** 最新の 1 件を開いて出し、それより前は「過去の更新」にたたむ。読み込めなければ何も出さない。 */
async function showHistory(box) {
  let entries = [];
  try {
    const response = await fetch(new URL("../data/history.json", import.meta.url));
    if (response.ok) entries = await response.json();
  } catch { /* 履歴がなくても比較は使える */ }
  if (!entries.length) return;
  const [latest, ...past] = entries;
  box.innerHTML = `<section class="panel history">
    <h2>更新情報</h2>
    ${historyEntry(latest, latest.changes.length > 0)}
    ${past.length ? `<details class="history-past"><summary class="text-link">過去の更新（${past.length} 回）</summary>${each(past, (e) => historyEntry(e, false))}</details>` : ""}
  </section>`;
}

async function homePage(data, content) {
  content.innerHTML = `
    ${pageHead("ホーム", `MW4 の武器を数値で比べるサイトです。全 ${data.weapons.length} 武器。`)}
    <div id="history"></div>
    <nav class="card-list" aria-label="機能">${each(MENU.filter(([id]) => id !== "home"), ([, href, label, icon, text]) => `
      <a href="${href}" class="menu-card"><b>${svgIcon(icon)}${label}</b><p>${text}</p></a>`)}
    </nav>`;
  await showHistory($("#history"));
}

// ---------- 武器比較 ----------

function weaponsPage(data, content) {
  const stats = selectedStats(data);
  const showValues = query.get("values") === "1";
  const columns = stats.map((s) => {
    const values = data.weapons.map((w) => statValue(data, w, s.col));
    return { values, scores: standardScores(values, s.higher) };
  });
  const rows = data.weapons
    .map((w, i) => ({ name: w.name, i, average: average(columns.map((c) => c.scores[i])) }))
    .sort((a, b) => (b.average ?? -1) - (a.average ?? -1));
  const usesKilltime = stats.some((s) => s.col === "ttk" || s.col === "ttk_sprint");

  content.innerHTML = `
    ${pageHead("武器比較", `選んだ項目の偏差値（50 が平均・高いほど良い）。小さいほど良い項目は反転済み。全 ${data.weapons.length} 武器。`)}
    <form method="get" class="panel form-panel">
      ${statPicker(data, stats, true)}
      <div class="form-row">
        <label class="switch"><input type="checkbox" name="values" value="1" ${attr(showValues, "checked")}><span>実際の値も表示する</span></label>
        <button type="submit" class="primary-button">表示する</button>
      </div>
    </form>
    ${!stats.length ? notice("項目を 1 つ以上選んでください。") : `
    <section class="panel">
      <div class="table-wrap"><table class="data sortable">
        <thead><tr><th class="left">武器</th><th>平均</th>${statHeads(stats)}</tr></thead>
        <tbody>${each(rows, (r) => `<tr>
          <td class="left name">${esc(r.name)}</td>
          <td class="avg" style="${tint(r.average)}" data-sort="${r.average ?? -1}">${fixed(r.average, 1)}</td>
          ${each(columns, (c) => `<td style="${tint(c.scores[r.i])}" data-sort="${c.scores[r.i] ?? -1}">${fixed(c.scores[r.i], 1)}${showValues ? `<small>${num(c.values[r.i])}</small>` : ""}</td>`)}
        </tr>`)}</tbody>
      </table></div>
      <p class="hint">見出しをクリックすると並べ替えられます。${usesKilltime ? `キルタイムは ${data.killtimeDistance}m・全弾胴体で計算。` : ""}</p>
    </section>`}`;
}

// ---------- 武器一覧 ----------

const LIST_COLUMNS = [
  ["power", "威力"], ["range", "射程"], ["accuracy", "命中"], ["mobility", "機動性"], ["handling", "操作性"],
  ["rpm", "RPM"], ["magazine_size", "装弾数"], ["reserve_ammo", "予備弾"], ["ads_in_time", "エイム開始", "ms"],
  ["sprint_to_fire", "ダッシュ後射撃", "ms"], ["reload_time", "リロード", "ms"], ["move_speed", "移動速度", "m/s", 2],
];
const attachmentCount = (w) => Object.values(w.attachments).reduce((n, list) => n + list.length, 0);

/** 距離ごとのダメージ [[ダメージ, その距離の上限 m または null（それより遠く全部）], ...] */
function damageSteps(w) {
  const steps = [];
  for (let n = 1; n <= 4 && w[`range${n}_damage`] !== null; n++) {
    steps.push([w[`range${n}_damage`], w[`range${n}_max`]]);
    if (w[`range${n}_max`] === null) break;
  }
  return steps;
}

function weaponListPage(data, content) {
  const category = data.categories.find((c) => c.id === intParam("category"));
  const inCategory = (c) => data.weapons.filter((w) => !c || w.category_id === c.id);
  const rows = inCategory(category);
  const option = (c) => `<label>
    <input type="radio" name="category" value="${c ? c.id : ""}" data-autosubmit ${attr(c === category, "checked")}>
    <span>${c ? esc(c.name) : "すべて"}（${inCategory(c).length}）</span></label>`;

  content.innerHTML = `
    ${pageHead("武器一覧", `武器の基本ステータス（アタッチメントなし）。見出しをクリックすると並べ替え、武器名をクリックするとアタッチメントの除外を設定できます。全 ${data.weapons.length} 武器。`)}
    <form method="get" class="panel form-panel"><div class="form-row wrap"><div class="segmented">
      ${each([undefined, ...data.categories], option)}
    </div></div></form>
    ${!rows.length ? notice("このカテゴリーの武器はまだ登録されていません。") : `
    <section class="panel">
      <div class="table-wrap"><table class="data sortable">
        <thead><tr>
          <th class="left">武器</th><th class="left">カテゴリー</th><th class="left">射撃モード</th>
          ${each(LIST_COLUMNS, ([, label, unit]) => `<th>${label}${unit ? `<small>${unit}</small>` : ""}</th>`)}
          <th class="left">ダメージ（距離）</th><th>アタッチメント</th>
        </tr></thead>
        <tbody>${each(rows, (w) => {
          const steps = damageSteps(w), count = attachmentCount(w);
          return `<tr>
            <td class="left name"><a class="row-link" href="weapon.php?id=${w.id}">${esc(w.name)}</a></td>
            <td class="left">${esc(data.categories.find((c) => c.id === w.category_id)?.name ?? "-")}</td>
            <td class="left att">${esc((w.fire_mode || "-").replaceAll(",", "・"))}</td>
            ${each(LIST_COLUMNS, ([key, , , digits]) => `<td>${fixed(w[key], digits || 0)}</td>`)}
            <td class="left att" data-sort="${steps.length ? steps[0][0] : 0}">${steps.map(([damage, upto]) => `${damage}${upto === null ? "" : `<small class="inline">〜${upto}m</small>`}`).join(" → ") || "-"}</td>
            <td data-sort="${count}">${count || "-"}</td>
          </tr>`;
        })}</tbody>
      </table></div>
      <p class="hint">ダメージは胴体への 1 発のダメージで、「〜32m」はその距離まで。最後の値はそれより遠く全部。アタッチメントは登録されている数。</p>
    </section>`}`;
}

// ---------- 武器ごとの除外設定 ----------

const itemLabel = (names, item) => `${slotLabel(item.split(":")[0])}「${names[item]}」`;

function weaponPage(data, content) {
  const back = '<a class="text-link back" href="weapon-list.php">← 武器一覧に戻る</a>';
  const weapon = data.weapons.find((w) => w.id === intParam("id"));
  if (!weapon) {
    content.innerHTML = back + notice("その武器は見つかりません。", "is-error");
    return;
  }
  document.title = `${weapon.name} | MW4 武器分析`;
  const names = itemNames(weapon);
  const slots = data.slots.filter((s) => weapon.attachments[s]);
  const category = data.categories.find((c) => c.id === weapon.category_id)?.name ?? "-";
  const rank = (item) => slots.indexOf(item.split(":")[0]) * 1000 + Number(item.split(":")[1]);
  const head = back + pageHead(weapon.name, "アタッチメントの除外を設定します。カスタム総当たりで、ここで除外したものは使われません。設定はこのブラウザの中だけに保存され、サーバーには送信されません。");
  if (!slots.length) {
    content.innerHTML = head + notice("この武器にはアタッチメントがまだ登録されていません。");
    return;
  }

  function render(message = "", kind = "is-info") {
    const rules = loadRules(weapon);
    const select = (name, label) => `<label class="field"><span>${label}</span>
      <select name="${name}" required><option value="">選んでください</option>
        ${each(slots, (slot) => `<optgroup label="${esc(slotLabel(slot))}">${each(weapon.attachments[slot], (a) => `<option value="${slot}:${a.ident}">${esc(a.name)}</option>`)}</optgroup>`)}
      </select></label>`;
    content.innerHTML = `
      ${head}
      <div id="message" role="status">${message ? notice(message, kind) : ""}</div>
      <div class="result-head">
        <div class="stat-card"><span>カテゴリー</span><b>${esc(category)}</b></div>
        <div class="stat-card"><span>アタッチメント</span><b>${attachmentCount(weapon)}</b><small>個</small></div>
        <div class="stat-card"><span>付けられない</span><b>${rules.unavailable.length}</b><small>個</small></div>
        <div class="stat-card"><span>一緒に付けられない組み合わせ</span><b>${rules.incompatible.length}</b><small>組</small></div>
      </div>
      <form class="panel form-panel" id="unavailable-form">
        <h2>付けられないアタッチメント</h2>
        <p class="hint">この武器に付けられないアタッチメントを押して選び（赤・打ち消し線になる）、「保存する」を押してください。もう一度押すと戻ります。</p>
        ${each(slots, (slot) => `<div class="picker-group">
          <div class="picker-group-name">${esc(slotLabel(slot))}</div>
          <div class="chips">${each(weapon.attachments[slot], (a) => `<label class="chip exclude">
            <input type="checkbox" name="x" value="${slot}:${a.ident}" ${attr(rules.unavailable.includes(`${slot}:${a.ident}`), "checked")}>
            <span>${esc(a.name)}</span></label>`)}</div>
        </div>`)}
        <div class="form-row">
          <span class="hint">${rules.customized ? "このブラウザに保存した設定を使っています。" : "サイトの初期設定を使っています。"}</span>
          <div class="button-row">
            ${rules.customized ? '<button type="button" class="ghost-button" id="reset">初期設定に戻す</button>' : ""}
            <button type="submit" class="primary-button">保存する</button>
          </div>
        </div>
      </form>
      <section class="panel" id="incompatible">
        <h2>一緒に付けられない組み合わせ</h2>
        ${rules.incompatible.length ? `<div class="pair-list">${each(rules.incompatible, (p, i) => `<div class="pair-row">
          <span>${esc(`${itemLabel(names, p[0])}と${itemLabel(names, p[1])}`)}</span>
          <button type="button" class="icon-button" data-delete="${i}" title="この組み合わせを削除" aria-label="この組み合わせを削除">×</button>
        </div>`)}</div>` : '<div class="empty-inline">一緒に付けられない組み合わせはまだありません。</div>'}
        <form class="form-panel" id="pair-form">
          <div class="form-grid">${select("a", "1 つ目")}${select("b", "2 つ目")}</div>
          <div class="form-row">
            <span class="hint">違うスロットのアタッチメントを 2 つ選んで追加します。</span>
            <button type="submit" class="primary-button">組み合わせを追加</button>
          </div>
        </form>
      </section>`;

    const update = (change, text) => {
      try {
        change();
      } catch {
        return render("保存できませんでした。ブラウザの設定で、このサイトのデータの保存が禁止されている可能性があります。", "is-error");
      }
      return render(text);
    };
    $("#unavailable-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const unavailable = new FormData(e.target).getAll("x");
      update(() => saveRules(weapon, { ...rules, unavailable }), unavailable.length
        ? `付けられないアタッチメントを保存しました（${unavailable.length} 個）。`
        : "付けられないアタッチメントをなしにしました。");
    });
    $("#reset")?.addEventListener("click", () => update(() => resetRules(weapon), "初期設定に戻しました。"));
    $("#incompatible").addEventListener("click", (e) => {
      const button = e.target.closest("[data-delete]");
      if (!button) return;
      const incompatible = rules.incompatible.filter((_, i) => i !== Number(button.dataset.delete));
      update(() => saveRules(weapon, { ...rules, incompatible }), "組み合わせを削除しました。");
    });
    $("#pair-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const form = new FormData(e.target), pair = [form.get("a"), form.get("b")];
      const problem = pairProblem(rules, ...pair);
      if (problem) {
        $("#message").innerHTML = notice(problem, "is-error");
        $("#message").scrollIntoView({ block: "center" });
        return;
      }
      pair.sort((a, b) => rank(a) - rank(b));
      const incompatible = [...rules.incompatible, pair].sort((p, q) => rank(p[0]) - rank(q[0]) || rank(p[1]) - rank(q[1]));
      update(() => saveRules(weapon, { ...rules, incompatible }), `${itemLabel(names, pair[0])}と${itemLabel(names, pair[1])}を一緒に付けられない組み合わせに追加しました。`);
    });
    if (message) $("#message").scrollIntoView({ block: "center" });
  }
  render();
}

// ---------- カスタム総当たり ----------

/** 別スレッドで総当たりする。中止したら null。 */
function runWorker(message) {
  const loading = $("#loading"), text = $("#loading-text");
  text.textContent = "総当たり中…";
  loading.hidden = false;
  const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  return new Promise((resolve, reject) => {
    $("#cancel").onclick = () => resolve(null);
    worker.onerror = () => reject(new Error("計算を始められませんでした。ブラウザを新しくしてから試してください。"));
    worker.onmessage = ({ data: { progress, result, error } }) => {
      if (progress) {
        const { pass, done, total } = progress;
        text.textContent = pass === 1
          ? `組み合わせを数えています… ${done.toLocaleString()} 通り`
          : `総当たり中… ${Math.floor((done / total) * 100)}%（全 ${total.toLocaleString()} 通り）`;
      } else if (error) reject(new Error(error));
      else resolve(result);
    };
    worker.postMessage(message);
  }).finally(() => {
    worker.terminate();
    loading.hidden = true;
  });
}

async function customsPage(data, content) {
  const weapons = data.weapons.filter((w) => attachmentCount(w));
  const head = pageHead("カスタム総当たり", "その武器の全組み合わせの中で偏差値を出し、選んだ項目の平均が高い順に表示します。");
  if (!weapons.length) {
    content.innerHTML = head + notice("アタッチメントが登録されている武器がありません。");
    return;
  }
  const weapon = weapons.find((w) => w.id === intParam("weapon")) || weapons[0];
  const slots = data.slots.filter((s) => weapon.attachments[s]);
  const maxCount = intParam("max", data.defaultMaxCount);
  const top = Math.min(Math.max(intParam("top", data.defaultTop), 1), MAX_TOP);
  const stats = selectedStats(data);
  const rules = loadRules(weapon);

  // 武器を変えたときは、前の武器で選んでいた固定アタッチメントを使わない
  const sameWeapon = intParam("prev_weapon") === weapon.id;
  const fixedItems = {};
  if (sameWeapon) {
    for (const slot of slots) {
      const ident = intParam(`fixed_${slot}`);
      if (weapon.attachments[slot].some((a) => a.ident === ident)) fixedItems[slot] = ident;
    }
  }
  const run = query.has("run") && sameWeapon;
  const ruleCount = rules.unavailable.length + rules.incompatible.length;

  content.innerHTML = `
    ${head}
    <form method="get" class="panel form-panel">
      <input type="hidden" name="prev_weapon" value="${weapon.id}">
      <div class="form-grid">
        <label class="field"><span>武器</span><select name="weapon" data-autosubmit>
          ${each(weapons, (w) => `<option value="${w.id}" ${attr(w === weapon, "selected")}>${esc(w.name)}</option>`)}
        </select></label>
        <label class="field"><span>最大セット数</span><input type="number" name="max" min="0" max="10" value="${maxCount}"></label>
        <label class="field"><span>表示件数</span><input type="number" name="top" min="1" max="${MAX_TOP}" value="${top}"></label>
      </div>
      ${statPicker(data, stats, !run || !stats.length)}
      <details class="picker" data-unit="個" ${attr(Object.keys(fixedItems).length, "open")}>
        <summary><span>必ず付けるアタッチメント（固定）</span><span class="picker-count">${Object.keys(fixedItems).length} 個</span></summary>
        <div class="picker-body form-grid">${each(slots, (slot) => `
          <label class="field"><span>${esc(slotLabel(slot))}</span><select name="fixed_${slot}">
            <option value="">なし</option>
            ${each(weapon.attachments[slot], (a) => `<option value="${a.ident}" ${attr(fixedItems[slot] === a.ident, "selected")}>${a.ident}: ${esc(a.name)}</option>`)}
          </select></label>`)}
        </div>
      </details>
      <div class="form-row">
        <span class="hint">計算はこのブラウザの中で行います。除外の設定：${ruleCount ? `${ruleCount} 件` : "なし"}（<a class="text-link" href="weapon.php?id=${weapon.id}">変更する</a>）</span>
        <button type="submit" name="run" value="1" class="primary-button">総当たりを実行</button>
      </div>
    </form>
    <div id="result"></div>`;
  if (!run) return;

  const box = $("#result");
  if (!stats.length) {
    box.innerHTML = notice("項目を 1 つ以上選んでください。", "is-error");
    return;
  }
  const names = itemNames(weapon);
  const labels = Object.fromEntries(Object.keys(names).map((item) => [item, itemLabel(names, item)]));
  const { slots: slotOrder, deltaColumns, killtimeDistance, defaultHp } = data;
  let result;
  const start = performance.now();
  try {
    result = await runWorker({
      data: { slots: slotOrder, deltaColumns, killtimeDistance, defaultHp }, weapon, labels,
      options: { maxCount, fixed: fixedItems, stats, rules, top },
    });
  } catch (e) {
    box.innerHTML = notice(e.message, "is-error");
    return;
  }
  if (!result) {
    box.innerHTML = notice("計算を中止しました。");
    return;
  }
  const seconds = (performance.now() - start) / 1000;
  const { total, results } = result;
  box.innerHTML = `
    <section class="panel">
      <div class="result-head">
        <div class="stat-card"><span>武器</span><b>${esc(weapon.name)}</b></div>
        <div class="stat-card"><span>組み合わせ数</span><b>${total.toLocaleString()}</b></div>
        <div class="stat-card"><span>1 位の平均</span><b>${results.length ? fixed(results[0].average, 1) : "-"}</b></div>
        <div class="stat-card"><span>計算時間</span><b>${seconds.toFixed(1)} 秒</b></div>
      </div>
      <div class="table-wrap"><table class="data sortable">
        <thead><tr><th>順位</th><th>平均</th>${each(slots, (s) => `<th class="left">${esc(slotLabel(s))}</th>`)}${statHeads(stats)}</tr></thead>
        <tbody>${each(results, (r, i) => `<tr>
          <td class="rank">${i + 1}</td>
          <td class="avg" style="${tint(r.average)}" data-sort="${r.average}">${fixed(r.average, 1)}</td>
          ${each(slots, (s) => `<td class="left att">${r.attachments[s] ? esc(r.attachments[s].name) : '<span class="muted">—</span>'}</td>`)}
          ${each(stats, (_, k) => `<td style="${tint(r.scores[k])}" data-sort="${r.scores[k] ?? -1}">${num(r.values[k])}<small>${fixed(r.scores[k], 0)}</small></td>`)}
        </tr>`)}</tbody>
      </table></div>
      <p class="hint">項目の列は「付けた後の値」と、その下の小さい数字が偏差値です。</p>
    </section>`;
}

// ---------- キルタイム ----------

function killtimePage(data, content) {
  const mode = Object.hasOwn(KILLTIME_MODES, query.get("mode") ?? "") ? query.get("mode") : "pure";
  const hp = Math.max(1, intParam("hp", data.defaultHp));
  const extra = (w) => ({ pure: 0, ads: w.ads_in_time, sprint: w.sprint_to_fire }[mode] || 0);
  const rows = data.weapons.map((w) => {
    const results = DISTANCES.map((d) => killTime(w, d, hp, extra(w)));
    return { name: w.name, auto: (w.fire_mode || "").includes("オート"), results, average: average(results.map((r) => r.ttk)) };
  }).sort((a, b) => a.average - b.average);
  // 色を付けるため、距離ごとに偏差値を出す（短いほど良い）
  const scores = DISTANCES.map((_, i) => standardScores(rows.map((r) => r.results[i].ttk), false));
  const heads = each(DISTANCES, (d) => `<th>${d}m</th>`);
  const mark = (r) => (r.enoughAmmo ? "" : '<span class="mark" title="1マガジンでは倒せない">*</span>');

  content.innerHTML = `
    ${pageHead("キルタイム", "距離ごとのキルタイム（ミリ秒・全弾胴体・平均が短い順）。色は同じ距離の中での速さ（緑ほど速い）。")}
    <form method="get" class="panel form-panel"><div class="form-row wrap">
      <div class="segmented">${each(Object.entries(KILLTIME_MODES), ([key, label]) => `<label>
        <input type="radio" name="mode" value="${key}" data-autosubmit ${attr(key === mode, "checked")}><span>${label}</span></label>`)}
      </div>
      <label class="field inline"><span>HP</span><input type="number" name="hp" min="1" max="300" value="${hp}"></label>
      <button type="submit" class="primary-button">表示する</button>
    </div></form>
    <section class="panel">
      <h2>キルタイム（ms）</h2>
      <div class="table-wrap"><table class="data sortable">
        <thead><tr><th class="left">武器</th>${heads}<th>平均</th></tr></thead>
        <tbody>${each(rows, (r, n) => `<tr>
          <td class="left name">${esc(r.name)}${r.auto ? "" : ' <span class="badge" title="オート射撃がない武器">セミ</span>'}</td>
          ${each(r.results, (x, i) => `<td style="${tint(scores[i][n])}" data-sort="${x.ttk}">${fixed(x.ttk, 0)}${mark(x)}</td>`)}
          <td class="avg" data-sort="${r.average}">${fixed(r.average, 0)}</td>
        </tr>`)}</tbody>
      </table></div>
    </section>
    <section class="panel">
      <h2>1 発のダメージ × 必要な弾数</h2>
      <div class="table-wrap"><table class="data">
        <thead><tr><th class="left">武器</th>${heads}</tr></thead>
        <tbody>${each(rows, (r) => `<tr><td class="left name">${esc(r.name)}</td>
          ${each(r.results, (x) => `<td>${x.damage}<span class="muted">×</span>${x.stk}${mark(x)}</td>`)}</tr>`)}</tbody>
      </table></div>
      <p class="hint">* … 1 マガジンでは倒せない ／ セミ … オート射撃がない武器（rpm どおりに撃ち続ける前提なので、実際より速く出ることがある）</p>
    </section>`;
}

// ---------- 起動 ----------

const PAGES = {
  home: homePage, weapons: weaponsPage, weaponlist: weaponListPage, weapon: weaponPage, customs: customsPage, killtime: killtimePage,
};

async function start() {
  const page = document.body.dataset.page;
  let data = null;
  try {
    const response = await fetch(new URL("../data/mw4.json", import.meta.url));
    if (response.ok) data = await response.json();
  } catch { /* 下でエラーを表示する */ }
  renderLayout(page, data?.updated);
  if (!data) {
    $("#content").innerHTML = notice("武器のデータを読み込めませんでした。時間をおいて開き直してください。", "is-error");
    return;
  }
  addCommonEvents();
  await PAGES[page](data, $("#content"));
}

start();
