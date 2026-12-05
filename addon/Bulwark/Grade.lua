-- Grades one fight against the best-in-slot set for the same level and the same conditions.
local _, ns = ...
local G = {}
ns.grade = G
local M = ns.model
local max, min, floor = math.max, math.min, math.floor

local NAMES = { shieldSlam = "Shield Slam", revenge = "Revenge", thunderClap = "Thunder Clap", sunder = "Sunder Armor", heroicStrike = "Heroic Strike" }
local SLOTNAMES = { head = "Head", neck = "Neck", shoulder = "Shoulders", back = "Back", chest = "Chest", wrist = "Wrists", hands = "Hands", waist = "Waist", legs = "Legs", feet = "Feet", finger1 = "Ring 1", finger2 = "Ring 2", trinket1 = "Trinket 1", trinket2 = "Trinket 2", mh = "Weapon", oh = "Shield", ranged = "Ranged" }
G.SLOTNAMES = SLOTNAMES
local ABILITIES = { "shieldSlam", "revenge", "thunderClap", "sunder", "heroicStrike" }

function G.letter(score)
	local steps = { { 97, "A+" }, { 93, "A" }, { 90, "A-" }, { 87, "B+" }, { 83, "B" }, { 80, "B-" }, { 77, "C+" }, { 73, "C" }, { 70, "C-" }, { 65, "D+" }, { 60, "D" } }
	for _, s in ipairs(steps) do if score >= s[1] then return s[2] end end
	return "F"
end

local function copy(t)
	local out = {}
	for k, v in pairs(t) do out[k] = v end
	return out
end

-- obs: level, set, duration, enemies, enemyLevel, elite, damage?, taken?, casts?, defensive?, shout?, aggroLost?, deaths
function G.evaluate(obs, data)
	local ctx = M.context(obs.level, data)
	local bis = data.bis[min(obs.level, #data.bis)]
	local enchants = data.enchants
	local duration = max(3, obs.duration)
	local conditions = { enemies = obs.enemies, enemyLevel = obs.enemyLevel, elite = obs.elite, duration = duration }
	local ref = M.simulate(M.totals(bis, enchants), ctx, conditions)
	local function expected(k) return floor((ref.rates[k] or 0) * duration + 0.5) end

	local function model(set, state)
		local f = copy(conditions)
		f.shout = state.shout ~= false
		f.stance = (state.defensive or 1) >= 0.5 and "defensive" or "other"
		return M.simulate(M.totals(set, enchants), ctx, f)
	end
	local actual = model(obs.set, obs)

	local function score(set, state)
		local mine = model(set, state)
		local fullSb = copy(conditions)
		local sbUse = 1
		if state.casts and expected("shieldBlock") > 0 then sbUse = min(1, (state.casts.shieldBlock or 0) / expected("shieldBlock")) end
		fullSb.sbUse = sbUse
		local defensive = state.defensive or 1
		fullSb.stance = defensive >= 0.5 and "defensive" or "other"
		fullSb.shout = state.shout ~= false
		local guard = M.simulate(M.totals(set, enchants), ctx, fullSb)
		local sub = {}
		sub.mit = guard.ttl / ref.ttl
		if (state.deaths or 0) > 0 then sub.mit = sub.mit * 0.5 end
		if state.damage then
			local damage = state.damage * mine.dps / max(0.001, actual.dps)
			sub.dps = damage / duration / ref.dps
			local st = mine.stanceThreat
			local threat = damage * st + mine.rageThreat * duration
			if state.casts then
				for _, k in ipairs(ABILITIES) do
					-- Threat an ability causes beyond its damage.
					local extra = (mine.threatPer[k] or 0) - (mine.per[k] or 0) * st
					threat = threat + (state.casts[k] or 0) * extra
				end
			end
			sub.threat = threat / duration / ref.tps * (1 - 0.5 * (state.aggroLost or 0))
		end
		local total, weight = 0, 0
		for k, w in pairs(M.WEIGHTS) do
			if sub[k] then
				sub[k] = max(0, min(1, sub[k]))
				total, weight = total + w * sub[k], weight + w
			end
		end
		return 100 * total / weight, sub
	end

	local total, sub = score(obs.set, obs)
	local reasons = {}
	local function consider(text, set, state)
		local gain = score(set, state) - total
		if gain > 0.05 then reasons[#reasons + 1] = { text = text, points = gain } end
	end

	for _, slot in ipairs(M.SLOTS) do
		local want, have = bis[slot], obs.set[slot]
		if want and (not have or have.id ~= want.id) then
			local set = copy(obs.set)
			set[slot] = want
			local text = SLOTNAMES[slot] .. ": " .. (have and "upgrade to " or "empty, equip ") .. want.n
			if slot == "oh" and not have then text = "No shield equipped: " .. want.n end
			consider(text, set, obs)
		end
	end

	local fixed = copy(obs)
	if obs.casts then
		fixed.casts = copy(obs.casts)
		for _, k in ipairs(ABILITIES) do
			local missing = expected(k) - (obs.casts[k] or 0)
			if missing > 0 then
				local state = copy(obs)
				state.casts = copy(obs.casts)
				state.casts[k] = expected(k)
				if obs.damage then
					state.damage = obs.damage + missing * (actual.per[k] or 0)
					fixed.damage = (fixed.damage or obs.damage) + missing * (actual.per[k] or 0)
				end
				fixed.casts[k] = expected(k)
				consider(NAMES[k] .. ": " .. (obs.casts[k] or 0) .. " of " .. expected(k) .. " casts", obs.set, state)
			end
		end
		local missing = expected("shieldBlock") - (obs.casts.shieldBlock or 0)
		if missing > 0 then
			local state = copy(obs)
			state.casts = copy(obs.casts)
			state.casts.shieldBlock = expected("shieldBlock")
			fixed.casts.shieldBlock = expected("shieldBlock")
			consider("Shield Block: " .. (obs.casts.shieldBlock or 0) .. " of " .. expected("shieldBlock") .. " uses", obs.set, state)
		end
	end
	if obs.defensive and obs.defensive < 0.95 then
		local state = copy(obs)
		state.defensive, fixed.defensive = 1, 1
		consider(string.format("Out of Defensive Stance %d%% of the fight", floor((1 - obs.defensive) * 100 + 0.5)), obs.set, state)
	end
	if obs.shout == false then
		local state = copy(obs)
		state.shout, fixed.shout = true, true
		consider("Battle Shout missing", obs.set, state)
	end
	if (obs.aggroLost or 0) > 0 then
		local state = copy(obs)
		state.aggroLost, fixed.aggroLost = 0, 0
		consider(string.format("Enemies not on you %d%% of the time", floor(obs.aggroLost * 100 + 0.5)), obs.set, state)
	end
	if (obs.deaths or 0) > 0 then
		local state = copy(obs)
		state.deaths, fixed.deaths = 0, 0
		consider("You died", obs.set, state)
	end
	if obs.damage then
		local state = copy(fixed)
		state.damage = max(fixed.damage or obs.damage, actual.dps * duration)
		local gain = score(obs.set, state) - score(obs.set, fixed)
		if gain > 0.05 then reasons[#reasons + 1] = { text = "Low damage uptime: stay in range, keep swinging, spend rage", points = gain } end
	end

	table.sort(reasons, function(a, b) return a.points > b.points end)
	while #reasons > 5 do table.remove(reasons) end
	return { score = total, letter = G.letter(total), sub = sub, reasons = reasons, ref = ref }
end
