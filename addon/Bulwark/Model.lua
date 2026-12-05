-- Line-for-line port of sim/model.js; tests/parity.test.mjs keeps them equal.
local _, ns = ...
local M = {}
ns.model = M

M.SLOTS = { "head", "neck", "shoulder", "back", "chest", "wrist", "hands", "waist", "legs", "feet", "finger1", "finger2", "trinket1", "trinket2", "mh", "oh", "ranged" }
M.WEIGHTS = { mit = 0.4, threat = 0.35, dps = 0.25 }
local STATS = { "str", "agi", "sta", "ap", "hit", "crit", "haste", "exp", "def", "blockR", "bv", "dodgeR", "parryR", "armor", "barmor", "hp", "arpen" }
local TALENT_ORDER = { { "Shield Specialization", 5 }, { "Anticipation", 1 }, { "Improved Revenge", 3 }, { "Improved Thunder Clap", 3 }, { "Last Stand", 1 }, { "Master of Defense", 2 }, { "Defiance", 3 }, { "Improved Sunder Armor", 2 }, { "Vanguard", 1 }, { "Improved Shield Wall", 2 }, { "Concussion Blow", 1 }, { "Focused Rage", 3 }, { "Bastion", 5 }, { "Shield Slam", 1 }, { "Cruelty", 5 }, { "Unbridled Wrath", 5 }, { "Enrage", 5 } }
local max, min, floor, exp = math.max, math.min, math.floor, math.exp
local function clamp(v, a, b) return max(a, min(b, v)) end
local function round(v) return floor(v + 0.5) end
local function lerp3(x, p)
	local sum = 0
	for i = 1, 3 do
		local m = 1
		for j = 1, 3 do
			if i ~= j then m = m * (x - p[j][1]) / (p[i][1] - p[j][1]) end
		end
		sum = sum + p[i][2] * m
	end
	return sum
end

function M.talentsFor(level, own, ownLevel)
	if own and level == ownLevel then return own end
	local points, out = max(0, level - 9), {}
	for _, t in ipairs(TALENT_ORDER) do
		local r = min(t[2], points)
		if r > 0 then out[t[1]] = r end
		points = points - r
	end
	return out
end

function M.baseStats(level, c, tables)
	local own = (c.level > 1 and c.level < 60) and c.level or 30
	local mid = c.level == own and c.base or { str = 70, agi = 49, sta = 60 }
	local function at(l, a, b, d) return round(lerp3(l, { { 1, a }, { own, b }, { 60, d } })) end
	local sheetHp = c.sheet.health - 20 - 15 * (c.sheet.sta - 20)
	local critBase = c.sheet.crit - (c.sheet.agi * tables.critPerAgi[c.level] + (c.talents["Cruelty"] or 0))
	return { str = at(level, 23, mid.str, 120), agi = at(level, 20, mid.agi, 80), sta = at(level, 22, mid.sta, 110),
		health = at(level, 20, c.level == own and sheetHp or 800, 1689), critBase = clamp(critBase, 0, 2), level = level }
end

function M.totals(set, enchants)
	local s, procs = {}, {}
	for _, k in ipairs(STATS) do s[k] = 0 end
	for _, slot in ipairs(M.SLOTS) do
		local item = set[slot]
		if item then
			for k, v in pairs(item.s or {}) do if s[k] then s[k] = s[k] + v end end
			local e = enchants and enchants[slot]
			if e then
				for k, v in pairs(e.s or {}) do if s[k] then s[k] = s[k] + v end end
				if e.crusader then procs[#procs + 1] = { s = { str = 100 }, dur = 15, ppm = 1 } end
			end
			for _, p in ipairs(item.procs or {}) do procs[#procs + 1] = p end
		end
	end
	local mh, weapon = set.mh, { min = 1, max = 2, speed = 2 }
	if mh and mh.min then
		local bonus = enchants and enchants.mh and enchants.mh.weapon or 0
		weapon = { min = mh.min + bonus, max = mh.max + bonus, speed = mh.speed }
	end
	return { s = s, procs = procs, weapon = weapon, shield = set.oh ~= nil }
end

local function best(list, level)
	local r
	for _, a in ipairs(list) do if a.level <= level then r = a end end
	return r
end

function M.context(level, data)
	return { base = M.baseStats(level, data.character, data.tables), tables = data.tables,
		talents = M.talentsFor(level, data.character.talents, data.character.level) }
end

function M.simulate(gear, ctx, fight)
	fight = fight or {}
	local base, tables, talents = ctx.base, ctx.tables, ctx.talents
	local L = base.level
	local function T(n) return talents[n] or 0 end
	local n = max(1, fight.enemies or 1)
	local el = clamp(round(fight.enemyLevel or L), 1, 63)
	local duration = max(3, fight.duration or 60)
	local defensive = (fight.stance or "defensive") == "defensive" and L >= 10
	local A = tables.abilities
	local s = {}
	for k, v in pairs(gear.s) do s[k] = v end
	local w, shield = gear.weapon, gear.shield
	local swing = w.speed / (1 + s.haste / 1000)

	local procDps = 0
	for _, p in ipairs(gear.procs) do
		local perSec = (p.ppm and p.ppm ~= 0) and p.ppm / 60 or (p.chance or 0) * (n / 2)
		if p.dmg then
			procDps = procDps + perSec * p.dmg
		else
			local up = 1 - exp(-perSec * p.dur)
			for k, v in pairs(p.s) do if s[k] then s[k] = s[k] + v * up end end
		end
	end

	local str, agi, sta = base.str + s.str, base.agi + s.agi, base.sta + s.sta
	local shoutRank = fight.shout ~= false and best(A.battleShout, L) or nil
	local shout = shoutRank and shoutRank.ap + shoutRank.ppl * (min(L, shoutRank.max) - shoutRank.base) or 0
	local ap = max(0, 3 * L - 20) + 2 * str + s.ap + shout
	local hp = base.health + 20 + 15 * max(0, sta - 20) + s.hp
	local armor = s.armor + s.barmor + 2 * agi
	local cpa = tables.critPerAgi[L]
	local crit = (base.critBase + agi * cpa + T("Cruelty") + s.crit / 14) / 100
	local defBonus = (4 * T("Anticipation") + s.def) * 0.04
	local bv = shield and floor(max(0, str * 0.05 - 1) + s.bv) or 0

	local diff = min(el - L, 3) * 5
	local hit, expertise = s.hit / 1000, s.exp / 1000
	local miss = clamp(0.05 + diff * (diff > 10 and 0.002 or 0.001) - hit, 0, 1)
	local dodge = clamp(0.05 + diff * 0.001 - expertise, 0, 1)
	local parry = clamp(0.05 + diff * (diff > 10 and 0.006 or 0.001) - expertise, 0, 1)
	local glance = clamp(0.1 + diff * 0.02, 0, 1)
	local glanceMult = (clamp(1.3 - 0.05 * diff, 0.01, 0.91) + clamp(1.2 - 0.03 * diff, 0.2, 0.99)) / 2
	local critEff = clamp(crit - diff * (diff > 0 and 0.002 or 0.0004), 0, 1)
	local land = max(0, 1 - miss - dodge - parry)
	local whiteCrit = min(critEff, max(0, land - glance))
	local whiteMult = max(0, land - glance - whiteCrit) + glance * glanceMult + 2 * whiteCrit
	local yellowMult = land * (1 + critEff)

	local enemyArmor, enemyDps = tables.creatures[el][1], tables.creatures[el][2]
	local sunder = best(A.sunder, L)

	local ld = -0.2 * min(el - L, 3)
	local function avoid(v) return clamp(v, 0, 100) / 100 end
	local eMiss = avoid(5 + ld + defBonus)
	local eDodge = avoid(ld + agi * cpa + s.dodgeR / 12 + defBonus)
	local eParry = avoid(5 + ld + s.parryR / 15 + defBonus)
	local eBlock = shield and avoid(5 + ld + T("Shield Specialization") + s.blockR / 5 + defBonus) or 0
	local eCrit = avoid(5 + 0.2 * clamp(el - L, 0, 3) - defBonus)
	local eCrush = el - L >= 3 and 0.15 or 0
	local tc = best(A.thunderClap, L)
	local tcUp = tc and min(1, 4 / n) or 0
	local slow = tc and 1 - (tc.slow / 100) * tcUp * land or 1
	local enemySwings = (n * slow) / 2
	local sbKnown = shield and L >= 16 and defensive
	local sbUse = sbKnown and clamp(fight.sbUse or 1, 0, 1) or 0
	local room = max(0, 1 - eMiss - eDodge - eParry - eBlock)
	local sbExtra = min(min(0.75, room), 0.4 / max(0.1, enemySwings)) * sbUse
	eBlock = eBlock + sbExtra
	local open = 1 - eMiss - eDodge - eParry
	local blockP = min(eBlock, max(0, open))
	local critP = min(eCrit, max(0, open - blockP))
	local crushP = min(eCrush, max(0, open - blockP - critP))
	local hitP = max(0, open - blockP - critP - crushP)
	local raw = enemyDps * 2 * (fight.elite and 5 or 1.5)
	local armorTaken = max(0.25, 1 - armor / (armor + 400 + 85 * el))
	local stanceTaken = defensive and 0.9 or 1
	local hitDmg = raw * armorTaken * stanceTaken
	local perSwing = hitP * hitDmg + critP * hitDmg * 2 + crushP * hitDmg * 1.5 + blockP * max(0, hitDmg - bv)
	local dtps = max(perSwing, 0.05 * hitDmg) * enemySwings
	local ttl = hp / max(0.01, dtps)

	local conv = 0.0091107836 * el * el + 3.225598133 * el + 4.2652911
	local swings = 1 / swing
	local whiteRage = swings * (3.46 * w.speed * (land + whiteCrit) + 0.12 * T("Unbridled Wrath") * land)
	local takenRage = (2.5 * 0.65 * raw * (hitP + critP * 2 + crushP * 1.5 + blockP * 0.7) * enemySwings) / conv
	local procRage = (5 * 0.2 * T("Shield Specialization") * blockP + 2.5 * T("Master of Defense") * (eDodge + eParry)) * enemySwings
	local bloodrage = L >= 10 and 20 / 60 or 0
	local rps = whiteRage + takenRage + procRage + bloodrage

	local focus = T("Focused Rage")
	local rage, gcd = rps, 1 / 1.5
	local function use(ability, rate, cost, offGcd)
		if not ability then return 0 end
		local r = rate
		if cost > 0 then r = min(rate, rage / cost) end
		if not offGcd then r = min(r, gcd) end
		r = max(0, r)
		rage = rage - r * cost
		if not offGcd then gcd = gcd - r end
		return r
	end
	local sb = sbKnown and A.shieldBlock[1] or nil
	local rSb = use(sb, 0.2 * sbUse, 10, true)
	local ss = shield and T("Shield Slam") > 0 and best(A.shieldSlam, L) or nil
	local rSs = use(ss, 1 / 6, ss and ss.cost - focus or 0)
	local rev = defensive and best(A.revenge, L) or nil
	local pOpen = 1 - (1 - clamp(eDodge + eParry + blockP, 0, 1)) ^ (5 * enemySwings)
	local rRev = use(rev, pOpen / 5, rev and rev.cost - focus or 0)
	local tcCost = tc and tc.cost - focus - 2 * T("Improved Thunder Clap") or 0
	local rTc = use(tc, n > 1 and 1 / 6 or 1 / 30, tcCost)
	local sunderCost = sunder and sunder.cost - focus - T("Improved Sunder Armor") or 0
	local rSun = use(sunder, 1 / 1.5, sunderCost)
	local hs = best(A.heroicStrike, L)
	local hsCost = hs and hs.cost - focus + 3.46 * w.speed or 0
	local rHs = use(hs, swings, hsCost, true)

	local stacks = sunder and min(5, (rSun * duration) / n) or 0
	local targetArmor = max(0, enemyArmor - (sunder and sunder.armor * stacks * 0.8 or 0) - s.arpen)
	local physical = max(0.25, 1 - targetArmor / (targetArmor + 400 + 85 * L))
	local enrageUp = T("Enrage") > 0 and 1 - (1 - 0.3 * (1 - eMiss - eDodge - eParry)) ^ (12 * enemySwings) or 0
	local dmgMult = (defensive and 0.9 or 1) * (shield and 1 + 0.02 * T("Bastion") or 1) * (1 + 0.02 * T("Enrage") * enrageUp)
	local mult = physical * dmgMult
	local weaponHit = (w.min + w.max) / 2 + (ap / 14) * w.speed
	local hsShare = clamp(rHs / swings, 0, 1)
	local per = {}
	per.white = weaponHit * whiteMult * mult
	per.shieldSlam = ss and (ss.dmg + 2 * bv) * yellowMult * mult or 0
	per.revenge = rev and (rev.dmg + rev.ap * ap) * (1 + 0.2 * T("Improved Revenge")) * yellowMult * mult or 0
	per.thunderClap = tc and (tc.dmg + tc.ap * ap) * (1 + critEff * 0.5) * land * dmgMult * min(n, 4) or 0
	per.sunder = 0
	per.heroicStrike = hs and (weaponHit + hs.dmg) * yellowMult * mult or 0
	local rates = { shieldSlam = rSs, revenge = rRev, thunderClap = rTc, sunder = rSun, heroicStrike = rHs, shieldBlock = rSb }
	local dps = per.white * swings * (1 - hsShare) + procDps * dmgMult
	for k, v in pairs(per) do if k ~= "white" then dps = dps + v * (rates[k] or 0) end end

	local stanceThreat = defensive and 1.8 * (shield and 1 + (T("Defiance") * 20) / 300 or 1) or 0.8
	local threatPer = {
		shieldSlam = ss and (per.shieldSlam + ss.threat * land) * stanceThreat or 0,
		revenge = per.revenge * 2.25 * stanceThreat,
		thunderClap = per.thunderClap * stanceThreat,
		sunder = sunder and (sunder.threat + sunder.ap * ap) * land * stanceThreat or 0,
		heroicStrike = hs and (per.heroicStrike + hs.threat * land) * stanceThreat or 0,
		shieldBlock = 0,
	}
	local tps = (per.white * swings * (1 - hsShare) + procDps * dmgMult) * stanceThreat + 5 * (procRage + bloodrage)
	for k, v in pairs(threatPer) do tps = tps + v * (rates[k] or 0) end

	return { dps = dps, tps = tps, dtps = dtps, ttl = ttl, hp = hp, armor = armor, ap = ap, bv = bv, rageThreat = 5 * (procRage + bloodrage),
		rates = rates, per = per, threatPer = threatPer, stanceThreat = stanceThreat, land = land }
end
