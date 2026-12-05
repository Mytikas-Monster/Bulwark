// Reads the public armory page and keeps only what the sim needs.
import { writeFileSync } from "node:fs";

export const URL_ = "https://worldofwarcraft.blizzard.com/en-us/forever/us/armory/character/laymer-migii";

// Parse just the JSON object from the known script. Remote JavaScript is never evaluated.
export function parseProfile(html) {
  const script = html.match(/<script\b[^>]*\bid=["']character-profile-mount-initial-state["'][^>]*>([\s\S]*?)<\/script\s*>/i)?.[1];
  const m = script?.match(/\b(?:var|let|const)\s+characterProfileInitialState\s*=\s*/);
  if (!m) throw new Error("MALFORMED_PROFILE");
  const start = m.index + m[0].length;
  if (script[start] !== "{") throw new Error("MALFORMED_PROFILE");
  let depth = 0, str = false, esc = false;
  for (let i = start; i < script.length; i++) {
    const c = script[i];
    if (str) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') str = false; continue; }
    if (c === '"') str = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return JSON.parse(script.slice(start, i + 1)).character;
  }
  throw new Error("MALFORMED_PROFILE");
}

const STAT = { STRENGTH: "str", AGILITY: "agi", STAMINA: "sta", ATTACK_POWER: "ap", HIT_RATING: "hit", CRIT_RATING: "crit",
  HASTE_RATING: "haste", EXPERTISE_RATING: "exp", DEFENSE_SKILL_RATING: "def", BLOCK_RATING: "blockR", BLOCK_VALUE: "bv",
  DODGE_RATING: "dodgeR", PARRY_RATING: "parryR", EXTRA_ARMOR: "barmor", HEALTH: "hp" };
const SLOT = { head: "head", neck: "neck", shoulder: "shoulder", back: "back", chest: "chest", wrist: "wrist", hand: "hands",
  waist: "waist", leg: "legs", foot: "feet", leftFinger: "finger1", rightFinger: "finger2", leftTrinket: "trinket1",
  rightTrinket: "trinket2", weapon: "mh", offhand: "oh", ranged: "ranged" };

export function enchantStats(list = []) {
  const s = {}; let weapon = 0, crusader = false;
  for (const e of list) {
    const t = e.display_string ?? "";
    for (const [, n, v] of t.matchAll(/(Stamina|Strength|Agility|Armor|Defense) \+(\d+)/g)) {
      const k = { Stamina: "sta", Strength: "str", Agility: "agi", Armor: "barmor", Defense: "def" }[n];
      s[k] = (s[k] ?? 0) + Number(v);
    }
    const w = t.match(/Weighted \+(\d+)|Sharpened \+(\d+)/);
    if (w) weapon += Number(w[1] ?? w[2]);
    if (/Crusader/.test(t)) crusader = true;
  }
  return { s, weapon, crusader };
}

export function normalize(c) {
  const all = c.stats.groups.flatMap((g) => g.stats);
  const find = (e) => all.find((x) => x.enum === e);
  const value = (e) => { const x = find(e); return x?.details?.effective?.value ?? x?.value?.value ?? 0; };
  const base = (e) => find(e)?.details?.base?.value ?? 0;
  const gear = {};
  for (const [key, g] of Object.entries(c.gear)) {
    const slot = SLOT[key];
    if (!slot) continue;
    const s = {};
    if (g.armor?.value) s.armor = g.armor.value;
    for (const x of g.stats ?? []) if (STAT[x.type.type]) s[STAT[x.type.type]] = (s[STAT[x.type.type]] ?? 0) + x.value;
    const item = { id: g.id, n: g.name, q: g.quality?.type, s, ench: enchantStats(g.enchantments) };
    if (g.weapon) Object.assign(item, { min: g.weapon.damage?.min_value, max: g.weapon.damage?.max_value, speed: g.weapon.attack_speed?.value / 1000 });
    gear[slot] = item;
  }
  return {
    name: `${c.name} ${c.surname}`, level: c.level, race: c.race.name, className: c.class.name, region: c.region, ruleset: c.ruleset.slug,
    updated: c.lastUpdatedTimestamp?.iso8601,
    base: { str: base("STRENGTH"), agi: base("AGILITY"), sta: base("STAMINA") },
    sheet: { str: value("STRENGTH"), agi: value("AGILITY"), sta: value("STAMINA"), health: value("HEALTH"),
      armor: value("ARMOR"), ap: value("ATTACKPOWER"), crit: value("CRITICALSTRIKE") || all.find((x) => x.enum === "CRITICALSTRIKE")?.value?.value || 0 },
    talents: Object.fromEntries(c.specs.flatMap((s) => s.talents ?? []).map((t) => [t.name, t.rank])),
    gear,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await fetch(URL_, { redirect: "error", signal: AbortSignal.timeout(20000), headers: { "User-Agent": "Bulwark-sim/1.0", Accept: "text/html" } });
  if (!r.ok) throw new Error(`HTTP_${r.status}`);
  const html = await r.text();
  if (html.length > 2_000_000) throw new Error("RESPONSE_TOO_LARGE");
  const out = normalize(parseProfile(html));
  writeFileSync(new URL("../data/character.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
  console.log(out.name, out.level, Object.keys(out.gear).length, "slots");
}
