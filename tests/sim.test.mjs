import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { context, totals, simulate, score, SLOTS } from "../sim/model.js";
import { optimize, worn, POOL } from "../sim/optimize.js";
import { parseProfile, enchantStats } from "../scripts/fetch-armory.mjs";

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const items = load("items.json"), tables = load("tables.json");
// A fixed snapshot, so tests do not move when the armory does.
const character = JSON.parse(readFileSync(new URL("fixtures/character.json", import.meta.url)));
const ctx = context(54, character, tables);
const { set, enchants } = worn(character, items);

test("level 54 stats match the armory sheet", () => {
  const r = simulate(totals(set, enchants), ctx, { shout: false });
  const s = totals(set, enchants).s;
  assert.equal(ctx.base.str + s.str, character.sheet.str);
  assert.equal(ctx.base.agi + s.agi, character.sheet.agi);
  assert.ok(Math.abs(r.armor - character.sheet.armor) <= 20, `armor ${r.armor}`);
  assert.ok(Math.abs(r.hp - character.sheet.health) / character.sheet.health < 0.04, `health ${r.hp}`);
  assert.ok(Math.abs(r.crit - character.sheet.crit) < 0.6, `crit ${r.crit}`);
});

test("more enemies and higher levels hurt more", () => {
  const g = totals(set, enchants);
  const one = simulate(g, ctx, { elite: true });
  assert.ok(simulate(g, ctx, { elite: true, enemies: 5 }).ttl < one.ttl);
  assert.ok(simulate(g, ctx, { elite: true, enemyLevel: 57 }).dps < one.dps);
  for (const level of [1, 10, 30, 60]) {
    const r = simulate(g, context(level, character, tables), {});
    for (const v of [r.dps, r.tps, r.ttl, r.hp]) assert.ok(Number.isFinite(v) && v > 0, `level ${level}`);
  }
});

test("best in slot respects level and pool and beats worn gear", () => {
  const best = optimize({ items, ctx, enchants, start: set });
  const ids = [];
  for (const slot of SLOTS) if (best[slot]) { assert.ok(best[slot].lvl <= 54); assert.ok(POOL[best[slot].cat]); ids.push(best[slot].id); }
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(best.mh && best.oh);
  const f = { elite: true };
  assert.ok(score(simulate(totals(set, enchants), ctx, f), simulate(totals(best, enchants), ctx, f)) < 1);
});

test("armory parsing", () => {
  const html = '<script id="character-profile-mount-initial-state">var characterProfileInitialState = {"character":{"name":"A}\\"{"}};</script>';
  assert.equal(parseProfile(html).name, 'A}"{');
  assert.throws(() => parseProfile("<html></html>"), /MALFORMED/);
  assert.deepEqual(enchantStats([{ display_string: "Enchanted: Stamina +5 and Armor +40" }]).s, { sta: 5, barmor: 40 });
});
