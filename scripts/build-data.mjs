// Converts wowsims/forever (MIT) data into the compact files the sim uses.
// Usage: node scripts/build-data.mjs <wowsims-forever dir> <wowsims-gamedata dir>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const [sims = "vendor/forever", game = "vendor/gamedata"] = process.argv.slice(2);
const read = (...p) => readFileSync(join(...p), "utf8");
const db = JSON.parse(read(sims, "assets/database/db.json"));
const commit = (d) => execFileSync("git", ["-C", d, "rev-parse", "HEAD"]).toString().trim();

// ---- spells
const spellSrc = read(sims, "sim/core/spelldata/spells_auto_gen.go").split("\n");
const starts = new Map();
spellSrc.forEach((l, i) => { const m = /^\t\{ID: (\d+),/.exec(l); if (m) starts.set(+m[1], i); });
function spell(id) {
  let i = starts.get(id);
  if (i === undefined) throw new Error("missing spell " + id);
  let text = spellSrc[i];
  while (++i < spellSrc.length && !/^\t\{ID: /.test(spellSrc[i])) text += "\n" + spellSrc[i];
  const num = (k, s = text) => Number(new RegExp(`\\b${k}: (-?[\\d.]+)`).exec(s)?.[1] ?? 0);
  const effects = text.split("\n").filter((l) => /SpellID:/.test(l)).map((l) => ({ type: /Type: dbcenums\.(\w+)/.exec(l)?.[1], aura: /Aura: dbcenums\.(\w+)/.exec(l)?.[1], pts: num("BasePoints", l), ap: num("APCoef", l), ppl: num("PPL", l), base: num("BaseLevel", l), max: num("MaxLevel", l) }));
  return { id, name: /Name: "([^"]*)"/.exec(text)[1], level: num("SpellLevel"), threat: num("FlatThreat"), cost: num("Cost") / 10, effects };
}
const ranked = read(sims, "sim/warrior/spell_data_auto_gen.go");
const ids = (n) => new RegExp(`\\n\\t${n}:\\s+spelldata\\.Ranked\\(([\\d, ]+)\\)`).exec(ranked)[1].split(",").map(Number);
const eff = (s, t, aura) => s.effects.find((e) => e.type === t && (!aura || e.aura === aura));
const ranks = (name, f) => ids(name).map(spell).map((s) => ({ id: s.id, level: s.level, cost: s.cost, ...f(s) })).sort((a, b) => a.level - b.level);
const abilities = {
  shieldSlam: ranks("ShieldSlam", (s) => ({ dmg: eff(s, "E_SCHOOL_DAMAGE").pts, threat: s.threat })),
  revenge: ranks("Revenge", (s) => ({ dmg: eff(s, "E_SCHOOL_DAMAGE").pts, ap: eff(s, "E_SCHOOL_DAMAGE").ap })),
  sunder: ranks("SunderArmor", (s) => ({ armor: -eff(s, "E_APPLY_AURA").pts, threat: eff(s, "E_THREAT").pts, ap: eff(s, "E_THREAT").ap })),
  thunderClap: ranks("ThunderClap", (s) => ({ dmg: eff(s, "E_SCHOOL_DAMAGE").pts, ap: eff(s, "E_SCHOOL_DAMAGE").ap, slow: -(eff(s, "E_APPLY_AURA")?.pts ?? 0) })),
  heroicStrike: ranks("HeroicStrike", (s) => ({ dmg: s.effects[0].pts, threat: s.threat })),
  battleShout: ranks("BattleShout", (s) => { const e = s.effects[0]; return { ap: e.pts, ppl: e.ppl, base: e.base, max: e.max }; }),
  shieldBlock: [{ id: 2565, level: 16, cost: 10 }],
};

// ---- level tables
const critPerAgi = [];
for (const b of read(game, "tables/PlayerExpectedStat.txt").split("=======")) {
  const f = (k) => Number(new RegExp(`\\b${k}\\s+([\\d.-]+)`).exec(b)?.[1]);
  if (f("ClassID") === 1 && f("Level") <= 60) critPerAgi[f("Level") - 1] = f("CritPerAgility") * 100;
}
const creatures = [];
for (const [, l, armor, dps] of read(sims, "sim/core/base_stats_auto_gen.go").matchAll(/^\t(\d+):\s+\{Health: [\d.]+, Armor: ([\d.]+), AutoAttackDps: ([\d.]+)\}/gm)) if (+l <= 63) creatures[l - 1] = [+armor, +Number(dps).toFixed(2)];
if (critPerAgi.filter(Boolean).length !== 60 || creatures.filter(Boolean).length !== 63) throw new Error("level tables incomplete");
writeFileSync("data/tables.json", JSON.stringify({ source: { forever: commit(sims), gamedata: commit(game) }, abilities, critPerAgi, creatures }) + "\n");

// ---- items
const STAT = { 0: "str", 1: "agi", 2: "sta", 14: "ap", 17: "hit", 18: "crit", 19: "haste", 20: "arpen", 21: "exp", 22: "def", 23: "blockR", 24: "bv", 25: "dodgeR", 26: "parryR", 27: "armor", 28: "barmor", 29: "hp" };
const SLOT = { 1: "head", 2: "neck", 3: "shoulder", 4: "back", 5: "chest", 6: "wrist", 7: "hands", 8: "waist", 9: "legs", 10: "feet", 11: "finger", 12: "trinket", 14: "ranged" };
const RAIDS = new Set([1977, 2159, 2677, 2717, 3428, 3429, 3456]);
const zones = new Map(db.zones.map((z) => [z.id, z.name]));
const npcs = new Map(db.npcs.map((n) => [n.id, n.name]));
const suffixes = new Map(db.randomSuffixes.map((s) => [s.id, s]));
const clean = (s) => { const o = {}; for (const [k, v] of Object.entries(s ?? {})) if (STAT[k] && v) o[STAT[k]] = v; return o; };
function source(i) {
  const list = i.sources ?? [];
  if (!list.length) return { cat: "unknown", src: "World drop / unknown" };
  const kind = (s) => s.pvp ? "pvp" : s.rep && [509, 510, 729, 730, 889, 890].includes(s.rep.repFactionId) ? "pvp" : s.drop && RAIDS.has(s.drop.zoneId) ? "raid" : "ok";
  const s = list.find((x) => kind(x) === "ok") ?? list[0];
  const z = (id) => zones.get(id) ?? "";
  const src = s.drop ? `Drop: ${npcs.get(s.drop.npcId) ?? s.drop.otherName ?? ""} ${z(s.drop.zoneId)}` : s.quest ? `Quest: ${s.quest.name} ${z(s.quest.zoneId)}` : s.soldBy ? `Vendor: ${s.soldBy.npcName} ${z(s.soldBy.zoneId)}` : s.crafted ? "Crafted" : s.rep ? "Reputation" : "PvP";
  return { cat: kind(s), src: src.replace(/\s+/g, " ").trim() };
}
const items = [];
for (const i of db.items) {
  const opt = i.scalingOptions?.["0"];
  if (!opt || /\b(test|deprecated|monster|unused)\b|^\[|\(old\)/i.test(i.name)) continue;
  if (i.classAllowlist?.length && !i.classAllowlist.includes(9) && !i.classAllowlist.includes("ClassWarrior")) continue;
  let slot = SLOT[i.type];
  if (i.type === 13) {
    if (i.weaponType === 7) slot = "oh";
    else if ([1, 2, 3, 4, 9].includes(i.weaponType) && [1, 2].includes(i.handType)) slot = "mh";
    else continue;
  }
  if (i.type === 14 && ![1, 2, 3, 4].includes(i.rangedWeaponType)) continue;
  if (!slot) continue;
  // Some quest items state no or a token required level; their item level bounds when they are really reachable.
  const lvl = Math.max(i.reqLvl ?? (opt.ilvl ?? 65) - 5, Math.min(60, (opt.ilvl ?? 0) - 8), 1);
  if (lvl > 60 || (opt.ilvl ?? 0) > 100 || i.quality > 4) continue;
  const base = { id: i.id, n: i.name, t: slot, q: i.quality, lvl, at: i.armorType, ...source(i), s: clean(opt.stats) };
  if (i.unique) base.u = 1;
  const sides = new Set((i.sources ?? []).map((x) => (x.quest ?? x.soldBy)?.faction ?? 0));
  const side = i.factionRestriction || (sides.size === 1 ? [...sides][0] : 0);
  if (side) base.fac = side;
  if (slot === "mh") Object.assign(base, { min: opt.weaponDamageMin ?? 0, max: opt.weaponDamageMax ?? 0, speed: i.weaponSpeed });
  for (const e of i.itemEffects ?? []) {
    const stats = clean(e.scalingOptions?.["0"]?.stats);
    if (e.proc && Object.keys(stats).length) (base.procs ??= []).push({ s: stats, dur: (e.effectDurationMs ?? 0) / 1000, chance: e.proc.procChance, ppm: e.proc.ppm });
    else if (e.proc?.ppm && starts.has(e.buffId)) {
      const d = eff(spell(e.buffId), "E_SCHOOL_DAMAGE");
      if (d) (base.procs ??= []).push({ dmg: d.pts, ppm: e.proc.ppm });
    }
  }
  if (i.randomSuffixOptions?.length) {
    for (const id of i.randomSuffixOptions) {
      const sfx = suffixes.get(id);
      if (!sfx) continue;
      const s = { ...base.s };
      sfx.stats.forEach((v, k) => { if (v && STAT[k]) s[STAT[k]] = (s[STAT[k]] ?? 0) + Math.round((v * opt.randPropPoints) / 10000); });
      items.push({ ...base, s, n: `${i.name} ${sfx.name}`, sfx: id });
    }
  } else if (Object.keys(base.s).length || base.procs || slot === "mh") items.push(base);
}
writeFileSync("data/items.json", JSON.stringify(items) + "\n");
console.log(items.length, "item variants;", Object.entries(abilities).map(([k, v]) => `${k}:${v.length}`).join(" "));
