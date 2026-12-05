// Best-in-slot search: repeated best single-slot swaps until nothing improves.
import { SLOTS, totals, simulate, score, WEIGHTS } from "./model.js";

export const POOL = { ok: true, unknown: true, raid: false, pvp: false };
const baseSlot = (slot) => slot.replace(/[12]$/, "");

export function candidates(items, level, pool = POOL, faction = 1) {
  const by = {};
  for (const i of items) {
    if (i.lvl > level || !pool[i.cat] || (i.fac && i.fac !== faction)) continue;
    if (i.at === 4 && level < 40) continue;
    (by[i.t] ??= []).push(i);
  }
  return by;
}

const conflicts = (set, slot, item) => SLOTS.some((o) => o !== slot && baseSlot(o) === baseSlot(slot) && set[o]?.id === item.id);
const evaluate = (set, enchants, ctx, fights, ref, weights) =>
  fights.reduce((sum, f, i) => sum + score(simulate(totals(set, enchants), ctx, f), ref[i], weights), 0) / fights.length;

// Default conditions: one even-level elite and a pack of three (dungeon tanking).
export const defaultFights = (level) => [{ enemies: 1, enemyLevel: level, elite: true, duration: 40 }, { enemies: 3, enemyLevel: level, elite: true, duration: 40 }];

export function optimize({ items, ctx, enchants = {}, start = {}, pool = POOL, weights = WEIGHTS, fights = defaultFights(ctx.base.level), maxPasses = 6 }) {
  const by = candidates(items, ctx.base.level, pool);
  const ref = fights.map((f) => simulate(totals(start, enchants), ctx, f));
  let winner = null;
  for (const seed of [start, {}]) {
    const set = {};
    for (const slot of SLOTS) { const i = seed[slot]; if (i && i.lvl !== undefined ? pool[i.cat] && i.lvl <= ctx.base.level : false) set[slot] = i; }
    let current = evaluate(set, enchants, ctx, fights, ref, weights);
    for (let pass = 0; pass < maxPasses; pass++) {
      let changed = false;
      for (const slot of SLOTS) {
        for (const item of by[baseSlot(slot)] ?? []) {
          if (item === set[slot] || conflicts(set, slot, item)) continue;
          const old = set[slot];
          set[slot] = item;
          const v = evaluate(set, enchants, ctx, fights, ref, weights);
          if (v > current + 1e-9) { current = v; changed = true; }
          else if (old) set[slot] = old;
          else delete set[slot];
        }
      }
      if (!changed) break;
    }
    if (!winner || current > winner.value) winner = { set, value: current };
  }
  return winner.set;
}

// Ranked alternatives for one slot, with the change against `set` in percent.
export function rank({ items, ctx, set, slot, enchants = {}, pool = POOL, weights = WEIGHTS, fights = defaultFights(ctx.base.level), limit = 12 }) {
  const ref = fights.map((f) => simulate(totals(set, enchants), ctx, f));
  const by = candidates(items, ctx.base.level, pool)[baseSlot(slot)] ?? [];
  return by.filter((i) => !conflicts(set, slot, i))
    .map((item) => ({ item, gain: (evaluate({ ...set, [slot]: item }, enchants, ctx, fights, ref, weights) - 1) * 100 }))
    .sort((a, b) => b.gain - a.gain).slice(0, limit);
}

// The character's worn gear, taken from the armory snapshot.
export function worn(character, items) {
  const set = {}, enchants = {};
  for (const [slot, g] of Object.entries(character.gear)) {
    const known = items.find((i) => i.id === g.id && (!i.sfx || g.n === i.n));
    // The armory omits some stats (block value); the game database supplies them.
    set[slot] = { ...g, s: { ...known?.s, ...g.s }, lvl: known?.lvl ?? 1, cat: known?.cat ?? "unknown", procs: known?.procs, t: baseSlot(slot), src: "Equipped" };
    enchants[slot] = g.ench;
  }
  return { set, enchants };
}
