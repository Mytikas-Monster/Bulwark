import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { context, totals, simulate } from "../sim/model.js";
import { worn } from "../sim/optimize.js";
import { lua as toLua } from "../scripts/build-addon-data.mjs";
import { createLua } from "./lua.mjs";

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const items = load("items.json"), tables = load("tables.json"), character = load("character.json");
const { set, enchants } = worn(character, items);

function addon(...files) {
  const vm = createLua();
  for (const f of files) vm.load(f);
  return vm;
}

test("Lua model equals the JavaScript model", () => {
  const vm = addon("Data.lua", "Model.lua");
  for (const level of [1, 14, 42, 54, 60]) {
    for (const fight of [{ enemies: 1 }, { enemies: 5, elite: true, enemyLevel: level + 3, duration: 12 }, { enemies: 2, stance: "other", sbUse: 0.3, shout: false }]) {
      const js = simulate(totals(set, enchants), context(level, character, tables), fight);
      const out = vm.run(`local r = NS.model.simulate(NS.model.totals(${toLua(set)}, ${toLua(enchants)}), NS.model.context(${level}, {character=${toLua(character)}, tables=NS.data.tables}), ${toLua(fight)}) return string.format("%.10f %.10f %.10f %.10f", r.dps, r.tps, r.ttl, r.hp)`);
      out.split(" ").map(Number).forEach((v, i) => {
        const want = [js.dps, js.tps, js.ttl, js.hp][i];
        assert.ok(Math.abs(v - want) <= 1e-6 * Math.max(1, Math.abs(want)), `level ${level} ${JSON.stringify(fight)} #${i}: ${v} != ${want}`);
      });
    }
  }
});

const PERFECT = `
  local bis = NS.data.bis[54]
  local ctx = NS.model.context(54, NS.data)
  local r = NS.model.simulate(NS.model.totals(bis, NS.data.enchants), ctx, {enemies=3, enemyLevel=54, elite=true, duration=60})
  local casts = {}
  for k, v in pairs(r.rates) do casts[k] = math.floor(v * 60 + 0.5) end
  obs = {level=54, set=bis, duration=60, enemies=3, enemyLevel=54, elite=true, damage=r.dps*60, casts=casts, defensive=1, shout=true, aggroLost=0, deaths=0}`;

test("playing exactly like best in slot grades A+", () => {
  const vm = addon("Data.lua", "Model.lua", "Grade.lua");
  const [score, letter, n] = vm.run(`${PERFECT} local g = NS.grade.evaluate(obs, NS.data) return g.score .. " " .. g.letter .. " " .. #g.reasons`).split(" ");
  assert.ok(Number(score) > 98.5, score);
  assert.equal(letter, "A+");
  assert.ok(Number(n) <= 5);
});

test("mistakes lower the grade and are listed by impact, at most five", () => {
  const vm = addon("Data.lua", "Model.lua", "Grade.lua");
  const out = vm.run(`${PERFECT}
    obs.set = NS.data.worn obs.damage = obs.damage * 0.5 obs.casts = {} obs.defensive = 0.2 obs.shout = false obs.deaths = 1 obs.aggroLost = 0.5
    local g = NS.grade.evaluate(obs, NS.data)
    local t = { tostring(g.score) }
    for _, r in ipairs(g.reasons) do t[#t+1] = r.points .. "=" .. r.text end
    return table.concat(t, "\\n")`).split("\n");
  assert.ok(Number(out[0]) < 60, out[0]);
  assert.equal(out.length, 6);
  const points = out.slice(1).map((l) => Number(l.split("=")[0]));
  assert.deepEqual(points, [...points].sort((a, b) => b - a));
});

test("unreadable damage is left out, not guessed", () => {
  const vm = addon("Data.lua", "Model.lua", "Grade.lua");
  assert.equal(vm.run(`${PERFECT} obs.damage = nil local g = NS.grade.evaluate(obs, NS.data) return tostring(g.sub.dps) .. " " .. tostring(g.sub.threat) .. " " .. tostring(g.sub.mit ~= nil)`), "nil nil true");
});

test("addon loads, tracks a fight and shows it with a mocked client", () => {
  const vm = createLua();
  vm.run(readFileSync(new URL("fixtures/wow-mock.lua", import.meta.url), "utf8"));
  for (const f of ["Data.lua", "Model.lua", "Grade.lua", "UI.lua", "Track.lua"]) vm.load(f);
  const out = vm.run(`
    fire("ADDON_LOADED", "Bulwark")
    fire("PLAYER_REGEN_DISABLED")
    fire("UNIT_SPELLCAST_SUCCEEDED", "player", "guid", 23924)
    tick() NOW = NOW + 20
    fire("PLAYER_REGEN_ENABLED") flush()
    assert(#BulwarkDB.fights == 1, "no fight stored")
    Bulwark_Toggle() Bulwark_Toggle()
    NS.ui.show("gear") NS.ui.show("support") NS.ui.show("fight")
    local f = BulwarkDB.fights[1]
    return f.letter .. " " .. #f.reasons .. " " .. f.enemies .. " " .. tostring(f.sub.dps ~= nil)`);
  assert.match(out, /^\S+ \d 1 true$/);
});
