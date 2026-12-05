// Expected-value protection warrior model, parameterized by level.
// Formulas follow wowsims/forever (MIT): https://github.com/wowsims/forever
// addon/Bulwark/Model.lua is a line-for-line port; tests/parity.test.mjs keeps them equal.
export const SLOTS = ["head", "neck", "shoulder", "back", "chest", "wrist", "hands", "waist", "legs", "feet", "finger1", "finger2", "trinket1", "trinket2", "mh", "oh", "ranged"];
export const WEIGHTS = { mit: 0.4, threat: 0.35, dps: 0.25 };
const STATS = ["str", "agi", "sta", "ap", "hit", "crit", "haste", "exp", "def", "blockR", "bv", "dodgeR", "parryR", "armor", "barmor", "hp", "arpen"];
const TALENT_ORDER = [["Shield Specialization", 5], ["Anticipation", 1], ["Improved Revenge", 3], ["Improved Thunder Clap", 3], ["Last Stand", 1], ["Master of Defense", 2], ["Defiance", 3], ["Improved Sunder Armor", 2], ["Vanguard", 1], ["Improved Shield Wall", 2], ["Concussion Blow", 1], ["Focused Rage", 3], ["Bastion", 5], ["Shield Slam", 1], ["Cruelty", 5], ["Unbridled Wrath", 5], ["Enrage", 5]];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp3 = (x, p) => p.reduce((sum, [xi, yi], i) => sum + yi * p.reduce((m, [xj], j) => (i === j ? m : (m * (x - xj)) / (xi - xj)), 1), 0);

export function talentsFor(level, own, ownLevel) {
  if (own && level === ownLevel) return own;
  let points = Math.max(0, level - 9);
  const out = {};
  for (const [name, max] of TALENT_ORDER) { const r = Math.min(max, points); if (r) out[name] = r; points -= r; }
  return out;
}

// Naked character at a level: quadratic through level 1, the armory snapshot and level 60.
export function baseStats(level, character, tables) {
  const own = character.level > 1 && character.level < 60 ? character.level : 30;
  const mid = character.level === own ? character.base : { str: 70, agi: 49, sta: 60 };
  const at = (l, a, b, c) => Math.round(lerp3(l, [[1, a], [own, b], [60, c]]));
  const str = at(level, 23, mid.str, 120), agi = at(level, 20, mid.agi, 80), sta = at(level, 22, mid.sta, 110);
  const sheetHp = character.sheet.health - 20 - 15 * (character.sheet.sta - 20);
  const health = at(level, 20, character.level === own ? sheetHp : 800, 1689);
  const critBase = character.sheet.crit - (character.sheet.agi * tables.critPerAgi[character.level - 1] + (character.talents.Cruelty ?? 0));
  return { str, agi, sta, health, critBase: clamp(critBase, 0, 2), level };
}

// Sums a gear set ({slot: item}). Enchants stay with the slot, so both sides of a comparison keep them.
export function totals(set, enchants = {}) {
  const s = {};
  for (const k of STATS) s[k] = 0;
  const procs = [];
  for (const slot of SLOTS) {
    const item = set[slot];
    if (!item) continue;
    for (const k in item.s) if (k in s) s[k] += item.s[k];
    const e = enchants[slot];
    if (e) { for (const k in e.s) if (k in s) s[k] += e.s[k]; if (e.crusader) procs.push({ s: { str: 100 }, dur: 15, ppm: 1 }); }
    for (const p of item.procs ?? []) procs.push(p);
  }
  const mh = set.mh;
  const weapon = mh ? { min: mh.min + (enchants.mh?.weapon ?? 0), max: mh.max + (enchants.mh?.weapon ?? 0), speed: mh.speed } : { min: 1, max: 2, speed: 2 };
  return { s, procs, weapon, shield: !!set.oh };
}

const best = (list, level) => { let r = null; for (const a of list) if (a.level <= level) r = a; return r; };

// gear: result of totals(). fight: {enemies, enemyLevel, elite, duration, stance, shout, sbUse}
export function simulate(gear, ctx, fight = {}) {
  const { base, tables, talents } = ctx;
  const L = base.level, T = (n) => talents[n] ?? 0;
  const n = Math.max(1, fight.enemies ?? 1);
  const el = clamp(Math.round(fight.enemyLevel ?? L), 1, 63);
  const duration = Math.max(3, fight.duration ?? 60);
  const defensive = (fight.stance ?? "defensive") === "defensive" && L >= 10;
  const A = tables.abilities;
  const s = { ...gear.s };
  const w = gear.weapon, shield = gear.shield;
  const swing = w.speed / (1 + s.haste / 1000);

  // Procs become average stats (uptime) or damage per second.
  let procDps = 0;
  for (const p of gear.procs) {
    const perSec = p.ppm ? p.ppm / 60 : (p.chance ?? 0) * (n / 2);
    if (p.dmg) procDps += perSec * p.dmg;
    else { const up = 1 - Math.exp(-perSec * p.dur); for (const k in p.s) if (k in s) s[k] += p.s[k] * up; }
  }

  const str = base.str + s.str, agi = base.agi + s.agi, sta = base.sta + s.sta;
  const shoutRank = (fight.shout ?? true) ? best(A.battleShout, L) : null;
  const shout = shoutRank ? shoutRank.ap + shoutRank.ppl * (Math.min(L, shoutRank.max) - shoutRank.base) : 0;
  const ap = Math.max(0, 3 * L - 20) + 2 * str + s.ap + shout;
  const hp = base.health + 20 + 15 * Math.max(0, sta - 20) + s.hp;
  const armor = s.armor + s.barmor + 2 * agi;
  const cpa = tables.critPerAgi[L - 1];
  const crit = (base.critBase + agi * cpa + T("Cruelty") + s.crit / 14) / 100;
  const defBonus = (4 * T("Anticipation") + s.def) * 0.04;
  const bv = shield ? Math.floor(Math.max(0, str * 0.05 - 1) + s.bv) : 0;

  // ---- attacking: skill difference against the enemy, capped at +3 levels
  const diff = Math.min(el - L, 3) * 5;
  const hit = s.hit / 1000, expertise = s.exp / 1000;
  const miss = clamp(0.05 + diff * (diff > 10 ? 0.002 : 0.001) - hit, 0, 1);
  const dodge = clamp(0.05 + diff * 0.001 - expertise, 0, 1);
  const parry = clamp(0.05 + diff * (diff > 10 ? 0.006 : 0.001) - expertise, 0, 1);
  const glance = clamp(0.1 + diff * 0.02, 0, 1);
  const glanceMult = (clamp(1.3 - 0.05 * diff, 0.01, 0.91) + clamp(1.2 - 0.03 * diff, 0.2, 0.99)) / 2;
  const critEff = clamp(crit - diff * (diff > 0 ? 0.002 : 0.0004), 0, 1);
  const land = Math.max(0, 1 - miss - dodge - parry);
  const whiteCrit = Math.min(critEff, Math.max(0, land - glance));
  const whiteMult = Math.max(0, land - glance - whiteCrit) + glance * glanceMult + 2 * whiteCrit;
  const yellowMult = land * (1 + critEff);

  const [enemyArmor, enemyDps] = tables.creatures[el - 1];
  const sunder = best(A.sunder, L);

  // ---- being attacked
  const ld = -0.2 * Math.min(el - L, 3);
  const avoid = (v) => clamp(v, 0, 100) / 100;
  const eMiss = avoid(5 + ld + defBonus);
  const eDodge = avoid(ld + agi * cpa + s.dodgeR / 12 + defBonus);
  const eParry = avoid(5 + ld + s.parryR / 15 + defBonus);
  let eBlock = shield ? avoid(5 + ld + T("Shield Specialization") + s.blockR / 5 + defBonus) : 0;
  const eCrit = avoid(5 + 0.2 * clamp(el - L, 0, 3) - defBonus);
  const eCrush = el - L >= 3 ? 0.15 : 0;
  const tc = best(A.thunderClap, L);
  const tcUp = tc ? Math.min(1, 4 / n) : 0;
  const slow = tc ? 1 - (tc.slow / 100) * tcUp * land : 1;
  const enemySwings = (n * slow) / 2; // per second
  const sbKnown = shield && L >= 16 && defensive;
  const sbUse = sbKnown ? clamp(fight.sbUse ?? 1, 0, 1) : 0;
  const room = Math.max(0, 1 - eMiss - eDodge - eParry - eBlock);
  const sbExtra = Math.min(Math.min(0.75, room), 0.4 / Math.max(0.1, enemySwings)) * sbUse;
  eBlock += sbExtra;
  const open = 1 - eMiss - eDodge - eParry;
  const blockP = Math.min(eBlock, Math.max(0, open));
  const critP = Math.min(eCrit, Math.max(0, open - blockP));
  const crushP = Math.min(eCrush, Math.max(0, open - blockP - critP));
  const hitP = Math.max(0, open - blockP - critP - crushP);
  // The game files give an average creature swing; real packs and elites hit harder (assumed factors).
  const raw = enemyDps * 2 * (fight.elite ? 5 : 1.5);
  const armorTaken = Math.max(0.25, 1 - armor / (armor + 400 + 85 * el));
  const stanceTaken = defensive ? 0.9 : 1;
  const hitDmg = raw * armorTaken * stanceTaken;
  const perSwing = hitP * hitDmg + critP * hitDmg * 2 + crushP * hitDmg * 1.5 + blockP * Math.max(0, hitDmg - bv);
  const dtps = Math.max(perSwing, 0.05 * hitDmg) * enemySwings;
  const ttl = hp / Math.max(0.01, dtps);

  // ---- rage per second
  const conv = 0.0091107836 * el * el + 3.225598133 * el + 4.2652911;
  const swings = 1 / swing;
  const whiteRage = swings * (3.46 * w.speed * (land + whiteCrit) + 0.12 * T("Unbridled Wrath") * land);
  const takenRage = (2.5 * 0.65 * raw * (hitP + critP * 2 + crushP * 1.5 + blockP * 0.7) * enemySwings) / conv;
  const procRage = (5 * 0.2 * T("Shield Specialization") * blockP + 2.5 * T("Master of Defense") * (eDodge + eParry)) * enemySwings;
  const bloodrage = L >= 10 ? 20 / 60 : 0;
  const rps = whiteRage + takenRage + procRage + bloodrage;

  // ---- ability priority: spend rage and global cooldowns in order
  const focus = T("Focused Rage");
  let rage = rps, gcd = 1 / 1.5;
  const use = (ability, rate, cost, onGcd = true) => {
    if (!ability) return 0;
    let r = Math.min(rate, cost > 0 ? rage / cost : rate);
    if (onGcd) r = Math.min(r, gcd);
    r = Math.max(0, r);
    rage -= r * cost;
    if (onGcd) gcd -= r;
    return r;
  };
  const sb = sbKnown ? A.shieldBlock[0] : null;
  const rSb = use(sb, 0.2 * sbUse, 10, false);
  const ss = shield && T("Shield Slam") ? best(A.shieldSlam, L) : null;
  const rSs = use(ss, 1 / 6, ss ? ss.cost - focus : 0);
  const rev = defensive ? best(A.revenge, L) : null;
  const pOpen = 1 - Math.pow(1 - clamp(eDodge + eParry + blockP, 0, 1), 5 * enemySwings);
  const rRev = use(rev, pOpen / 5, rev ? rev.cost - focus : 0);
  const tcCost = tc ? tc.cost - focus - 2 * T("Improved Thunder Clap") : 0;
  const rTc = use(tc, n > 1 ? 1 / 6 : 1 / 30, tcCost);
  const sunderCost = sunder ? sunder.cost - focus - T("Improved Sunder Armor") : 0;
  const rSun = use(sunder, 1 / 1.5, sunderCost);
  const hs = best(A.heroicStrike, L);
  const hsCost = hs ? hs.cost - focus + 3.46 * w.speed : 0;
  const rHs = use(hs, swings, hsCost, false);

  // ---- damage
  const stacks = sunder ? Math.min(5, (rSun * duration) / n) : 0;
  const targetArmor = Math.max(0, enemyArmor - (sunder ? sunder.armor * stacks * 0.8 : 0) - s.arpen);
  const physical = Math.max(0.25, 1 - targetArmor / (targetArmor + 400 + 85 * L));
  const enrageUp = T("Enrage") ? 1 - Math.pow(1 - 0.3 * (1 - eMiss - eDodge - eParry), 12 * enemySwings) : 0;
  const dmgMult = (defensive ? 0.9 : 1) * (shield ? 1 + 0.02 * T("Bastion") : 1) * (1 + 0.02 * T("Enrage") * enrageUp);
  const mult = physical * dmgMult;
  const weaponHit = (w.min + w.max) / 2 + (ap / 14) * w.speed;
  const hsShare = clamp(rHs / swings, 0, 1);
  const per = {};
  per.white = weaponHit * whiteMult * mult;
  per.shieldSlam = ss ? (ss.dmg + 2 * bv) * yellowMult * mult : 0;
  per.revenge = rev ? (rev.dmg + rev.ap * ap) * (1 + 0.2 * T("Improved Revenge")) * yellowMult * mult : 0;
  per.thunderClap = tc ? (tc.dmg + tc.ap * ap) * (1 + critEff * 0.5) * land * dmgMult * Math.min(n, 4) : 0;
  per.sunder = 0;
  per.heroicStrike = hs ? (weaponHit + hs.dmg) * yellowMult * mult : 0;
  const rates = { shieldSlam: rSs, revenge: rRev, thunderClap: rTc, sunder: rSun, heroicStrike: rHs, shieldBlock: rSb };
  let dps = per.white * swings * (1 - hsShare) + procDps * dmgMult;
  for (const k in per) if (k !== "white") dps += per[k] * (rates[k] ?? 0);

  // ---- threat
  const stanceThreat = defensive ? 1.8 * (shield ? 1 + (T("Defiance") * 20) / 300 : 1) : 0.8;
  const threatPer = {
    shieldSlam: ss ? (per.shieldSlam + ss.threat * land) * stanceThreat : 0,
    revenge: per.revenge * 2.25 * stanceThreat,
    thunderClap: per.thunderClap * stanceThreat,
    sunder: sunder ? (sunder.threat + sunder.ap * ap) * land * stanceThreat : 0,
    heroicStrike: hs ? (per.heroicStrike + hs.threat * land) * stanceThreat : 0,
    shieldBlock: 0,
  };
  let tps = (per.white * swings * (1 - hsShare) + procDps * dmgMult) * stanceThreat + 5 * (procRage + bloodrage);
  for (const k in threatPer) tps += threatPer[k] * (rates[k] ?? 0);

  return { dps, tps, dtps, ttl, hp, rageThreat: 5 * (procRage + bloodrage), armor, ap, bv, crit: crit * 100, miss: eMiss * 100, dodge: eDodge * 100, parry: eParry * 100, block: blockP * 100,
    rps, rates, per, threatPer, stanceThreat, sbUse, whiteSwings: swings * (1 - hsShare), enemyLevel: el, enemies: n, duration };
}

export const metrics = (r) => ({ mit: r.ttl, threat: r.tps, dps: r.dps });
export function score(r, ref, weights = WEIGHTS) {
  const m = metrics(r), b = metrics(ref);
  let sum = 0, total = 0;
  for (const k in weights) { sum += weights[k] * (m[k] / Math.max(1e-9, b[k])); total += weights[k]; }
  return sum / total;
}

export function context(level, character, tables) {
  return { base: baseStats(level, character, tables), tables, talents: talentsFor(level, character.talents, character.level) };
}
