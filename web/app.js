import { SLOTS, WEIGHTS, context, totals, simulate, score } from "./sim/model.js";
import { optimize, rank, worn, POOL } from "./sim/optimize.js";

const $ = (s) => document.querySelector(s);
const NAMES = { head: "Head", neck: "Neck", shoulder: "Shoulders", back: "Back", chest: "Chest", wrist: "Wrists", hands: "Hands", waist: "Waist", legs: "Legs", feet: "Feet", finger1: "Ring 1", finger2: "Ring 2", trinket1: "Trinket 1", trinket2: "Trinket 2", mh: "Weapon", oh: "Shield", ranged: "Ranged" };
const QUALITY = { POOR: 0, COMMON: 1, UNCOMMON: 2, RARE: 3, EPIC: 4 };
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.startsWith("on") ? e.addEventListener(k.slice(2), v) : k in e ? (e[k] = v) : e.setAttribute(k, v);
  e.append(...kids.filter((x) => x !== null && x !== undefined));
  return e;
};
const load = (f) => fetch(`data/${f}`).then((r) => { if (!r.ok) throw new Error(f); return r.json(); });

const [character, items, tables] = await Promise.all(["character.json", "items.json", "tables.json"].map(load)).catch((e) => {
  $("#who").textContent = "Could not load data. Reload the page.";
  throw e;
});
const mine = worn(character, items);
const state = { level: character.level, enemies: 1, offset: 0, elite: true, pool: { ...POOL }, weights: { ...WEIGHTS }, trial: {}, open: null };
try { Object.assign(state, JSON.parse(localStorage.getItem("bulwark") ?? "{}"), { level: character.level, trial: {}, open: null }); } catch {}
let best = null, bestKey = "";

$("#who").textContent = `${character.name} · level ${character.level} ${character.race} ${character.className} · armory ${new Date(character.updated).toLocaleString()}`;

function choices(id, list, get, set) {
  $(id).replaceChildren(...list.map(([label, value]) => h("button", { type: "button", "aria-pressed": String(get(value)), onclick: () => { set(value); update(); } }, label)));
}
function controls() {
  $("#level").textContent = state.level;
  choices("#enemies", [1, 2, 3, 5, 10].map((n) => [String(n), n]), (v) => state.enemies === v, (v) => (state.enemies = v));
  choices("#offset", [["−3", -3], ["same", 0], ["+2", 2], ["+3", 3]], (v) => state.offset === v, (v) => (state.offset = v));
  choices("#elite", [["Normal", false], ["Elite", true]], (v) => state.elite === v, (v) => (state.elite = v));
  choices("#pool", [["Solo & dungeon", "ok"], ["World drop / unknown", "unknown"], ["Raid", "raid"], ["PvP", "pvp"]], (v) => state.pool[v], (v) => (state.pool[v] = !state.pool[v]));
}
$("#weights").replaceChildren(...[["Survival", "mit"], ["Threat", "threat"], ["Damage", "dps"]].map(([label, k]) => {
  const out = h("span", {}, `${Math.round(state.weights[k] * 100)}`);
  return h("label", {}, label, h("input", { type: "range", min: 0, max: 100, step: 5, value: state.weights[k] * 100,
    oninput: (e) => (out.textContent = e.target.value), onchange: (e) => { state.weights[k] = e.target.value / 100; update(); } }), out);
}));
for (const b of document.querySelectorAll("[data-level]")) b.addEventListener("click", () => { state.level = Math.max(1, Math.min(60, state.level + Number(b.dataset.level))); update(); });
$("#reset").addEventListener("click", () => { state.trial = {}; update(); });

const fights = () => [{ enemies: state.enemies, enemyLevel: Math.max(1, Math.min(63, state.level + state.offset)), elite: state.elite, duration: 40 }];
const usable = () => (Object.values(state.weights).some((v) => v > 0) ? state.weights : WEIGHTS);

let pending = 0;
function update() {
  controls();
  try { localStorage.setItem("bulwark", JSON.stringify({ enemies: state.enemies, offset: state.offset, elite: state.elite, pool: state.pool, weights: state.weights })); } catch {}
  const key = JSON.stringify([state.level, state.enemies, state.offset, state.elite, state.pool, state.weights]);
  if (key === bestKey) return render();
  document.body.dataset.busy = "1";
  $("#cards").replaceChildren(h("div", { className: "card" }, "Calculating best in slot…"));
  clearTimeout(pending);
  pending = setTimeout(() => {
    const ctx = context(state.level, character, tables);
    best = optimize({ items, ctx, enchants: mine.enchants, start: mine.set, pool: state.pool, weights: usable(), fights: fights() });
    bestKey = key;
    render();
  }, 30);
}

const itemName = (i) => (i ? h("b", { className: `q${typeof i.q === "number" ? i.q : QUALITY[i.q]}` }, i.n) : h("i", {}, "empty"));
const signed = (v, same) => h("span", { className: `num ${same || v > 0.05 ? "up" : v < -0.05 ? "down" : ""}` }, same ? "✓" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`);

function render() {
  const ctx = context(state.level, character, tables), fight = fights()[0], weights = usable();
  const set = { ...mine.set, ...state.trial };
  const sim = (g) => simulate(totals(g, mine.enchants), ctx, fight);
  const now = sim(set), top = sim(best);
  const tried = Object.keys(state.trial).length > 0;
  const card = (title, a, b, fmt) => h("div", { className: "card" }, h("h3", {}, title), h("strong", {}, fmt(a)), h("p", {}, `Best in slot ${fmt(b)} · you ${Math.round((100 * a) / Math.max(1e-9, b))}%`));
  $("#cards").replaceChildren(
    h("div", { className: "card" }, h("h3", {}, tried ? "Tried set vs best" : "Your gear vs best"), h("strong", {}, `${Math.round(100 * score(now, top, weights))}%`), h("p", {}, `${Math.round(now.hp)} health · ${Math.round(now.armor)} armor`)),
    card("Damage per second", now.dps, top.dps, (v) => v.toFixed(0)),
    card("Threat per second", now.tps, top.tps, (v) => v.toFixed(0)),
    card("Survival without healing", now.ttl, top.ttl, (v) => `${v.toFixed(0)} s`));
  $("#reset").hidden = !tried;
  $("#slots").replaceChildren(...SLOTS.map((slot) => {
    const have = set[slot], want = best[slot];
    const swapped = { ...set }; if (want) swapped[slot] = want;
    const gain = have?.n === want?.n ? 0 : (score(sim(swapped), now, weights) - 1) * 100;
    const open = state.open === slot;
    const row = h("button", { type: "button", className: "slot", "aria-expanded": String(open), onclick: () => { state.open = open ? null : slot; render(); } },
      h("span", {}, NAMES[slot]), h("span", {}, itemName(have), h("small", {}, state.trial[slot] ? "trying" : "worn")),
      h("span", {}, itemName(want), h("small", {}, want?.src ?? "")), signed(gain, have?.n === want?.n));
    const li = h("li", { "data-slot": slot }, row);
    if (open) {
      const list = rank({ items, ctx, set, slot, enchants: mine.enchants, pool: state.pool, weights, fights: fights() });
      li.append(...list.map(({ item, gain }) => h("button", { type: "button", className: "option", onclick: () => { state.trial[slot] = item; render(); } },
        h("span", {}, itemName(item), h("small", {}, `requires level ${item.lvl}`)), h("small", {}, item.src), signed(gain, set[slot]?.n === item.n))));
      if (want) li.append(h("div", { className: "links" }, h("a", { href: `https://www.wowhead.com/forever/item=${want.id}`, target: "_blank", rel: "noopener" }, `Look up ${want.n} on Wowhead`)));
    }
    return li;
  }));
  delete document.body.dataset.busy;
}
update();
