-- Collects what the client allows. The combat log is restricted here, so it is never registered.
local _, ns = ...
local T = {}
ns.track = T
local M = ns.model
local DEFENSIVE_FORM = 18
local HISTORY = 30
local fight

local SLOTIDS = { head = 1, neck = 2, shoulder = 3, back = 15, chest = 5, wrist = 9, hands = 10, waist = 6, legs = 7, feet = 8, finger1 = 11, finger2 = 12, trinket1 = 13, trinket2 = 14, mh = 16, oh = 17, ranged = 18 }
local STATKEYS = { ITEM_MOD_STRENGTH_SHORT = "str", ITEM_MOD_AGILITY_SHORT = "agi", ITEM_MOD_STAMINA_SHORT = "sta", ITEM_MOD_ATTACK_POWER_SHORT = "ap",
	ITEM_MOD_HIT_RATING_SHORT = "hit", ITEM_MOD_CRIT_RATING_SHORT = "crit", ITEM_MOD_HASTE_RATING_SHORT = "haste", ITEM_MOD_EXPERTISE_RATING_SHORT = "exp",
	ITEM_MOD_DEFENSE_SKILL_RATING_SHORT = "def", ITEM_MOD_BLOCK_RATING_SHORT = "blockR", ITEM_MOD_BLOCK_VALUE_SHORT = "bv", ITEM_MOD_DODGE_RATING_SHORT = "dodgeR",
	ITEM_MOD_PARRY_RATING_SHORT = "parryR", RESISTANCE0_NAME = "armor", ITEM_MOD_EXTRA_ARMOR_SHORT = "barmor", ITEM_MOD_HEALTH_SHORT = "hp" }
local ABILITY_NAMES = { ["Shield Slam"] = "shieldSlam", ["Revenge"] = "revenge", ["Thunder Clap"] = "thunderClap", ["Sunder Armor"] = "sunder", ["Heroic Strike"] = "heroicStrike", ["Shield Block"] = "shieldBlock" }

-- Returns a value only if the client lets us read it.
local function ask(fn, ...)
	if type(fn) ~= "function" then return nil end
	local ok, a, b = pcall(fn, ...)
	if not ok then return nil end
	if type(issecretvalue) == "function" and (issecretvalue(a) or issecretvalue(b)) then return nil end
	return a, b
end
local function readable(v)
	if v == nil or (type(issecretvalue) == "function" and issecretvalue(v)) then return nil end
	return v
end

local function itemInSlot(slot)
	local link = ask(GetInventoryItemLink, "player", SLOTIDS[slot])
	if not link then return nil end
	local id = tonumber(link:match("item:(%d+)"))
	local item = { id = id, n = link:match("%[(.-)%]") or tostring(id), s = {} }
	local stats = ask(C_Item and C_Item.GetItemStats or GetItemStats, link)
	local known
	local snapshot = ns.data.worn[slot]
	if snapshot and snapshot.id == id then known = snapshot end
	for _, set in ipairs(ns.data.bis) do
		if not known and set[slot] and set[slot].id == id and set[slot].n == item.n then known = set[slot] end
	end
	if known then
		item.s, item.min, item.max, item.speed, item.procs = known.s, known.min, known.max, known.speed, known.procs
	elseif stats then
		for key, v in pairs(stats) do
			local k = STATKEYS[key]
			if k then item.s[k] = (item.s[k] or 0) + v end
		end
		local dps = stats.ITEM_MOD_DAMAGE_PER_SECOND_SHORT
		if slot == "mh" and dps then
			local speed = ask(UnitAttackSpeed, "player") or 2
			item.min, item.max, item.speed = dps * speed * 0.7, dps * speed * 1.3, speed
		end
	end
	return item
end

function T.currentSet()
	local set = {}
	for _, slot in ipairs(M.SLOTS) do set[slot] = itemInSlot(slot) end
	return set
end

function T.gearReport()
	local level = ask(UnitLevel, "player")
	if not level then return nil end
	local data = ns.data
	local ctx = M.context(level, data)
	local bis = data.bis[math.min(level, #data.bis)]
	local set = T.currentSet()
	local conditions = { enemies = 1, enemyLevel = level, elite = true, duration = 40 }
	local rows = {}
	for _, slot in ipairs(M.SLOTS) do
		if bis[slot] then rows[#rows + 1] = { slot = slot, want = bis[slot], match = set[slot] ~= nil and set[slot].id == bis[slot].id } end
	end
	return { level = level, rows = rows, mine = M.simulate(M.totals(set, data.enchants), ctx, conditions), ref = M.simulate(M.totals(bis, data.enchants), ctx, conditions) }
end

local function meter(kind)
	if not (C_DamageMeter and Enum and Enum.DamageMeterType and Enum.DamageMeterSessionType) then return nil end
	local session = ask(C_DamageMeter.GetCombatSessionFromType, Enum.DamageMeterSessionType.Current, Enum.DamageMeterType[kind])
	if type(session) ~= "table" or type(session.combatSources) ~= "table" then return nil end
	for _, source in ipairs(session.combatSources) do
		if readable(source.isLocalPlayer) then return readable(source.totalAmount) end
	end
	return 0
end

function T.support()
	local level = ask(UnitLevel, "player")
	return {
		{ "Your level", level ~= nil },
		{ "Equipped item stats", ask(C_Item and C_Item.GetItemStats or GetItemStats, ask(GetInventoryItemLink, "player", 16) or "") ~= nil },
		{ "Stance", ask(GetShapeshiftFormID) ~= nil },
		{ "Enemy nameplates", C_NamePlate ~= nil },
		{ "Threat status", type(UnitThreatSituation) == "function" },
		{ "Damage meter API", C_DamageMeter ~= nil },
		{ "Damage meter values (after a fight)", meter("DamageDone") ~= nil },
		{ "Buffs", C_UnitAuras ~= nil },
	}
end

local function hasShout()
	if not (C_UnitAuras and C_UnitAuras.GetAuraDataBySpellName) then return nil end
	local ok, aura = pcall(C_UnitAuras.GetAuraDataBySpellName, "player", "Battle Shout", "HELPFUL")
	if not ok or (type(issecretvalue) == "function" and issecretvalue(aura)) then return nil end
	return aura ~= nil
end

local function scan(unit)
	if not ask(UnitCanAttack, "player", unit) then return end
	local status = ask(UnitThreatSituation, "player", unit)
	if status == nil then return end
	local guid = ask(UnitGUID, unit) or unit
	local level = ask(UnitLevel, unit)
	if not level or level <= 0 then level = fight.level + 3 end
	local class = ask(UnitClassification, unit)
	fight.seen[guid] = { level = level, elite = class == "elite" or class == "rareelite" or class == "worldboss" }
	if not ask(UnitIsDead, unit) then
		fight.threatSamples = fight.threatSamples + 1
		if status < 2 and ask(IsInGroup) then fight.lost = fight.lost + 1 end
	end
end

local function sample()
	if not fight then return end
	local form = ask(GetShapeshiftFormID)
	if form then
		fight.formSamples = fight.formSamples + 1
		if form == DEFENSIVE_FORM then fight.defensive = fight.defensive + 1 end
	end
	local plates = C_NamePlate and ask(C_NamePlate.GetNamePlates)
	local found = false
	for _, plate in ipairs(plates or {}) do
		local unit = plate.namePlateUnitToken
		if unit then scan(unit); found = true end
	end
	if not found then scan("target") end
end

local function start()
	local level = ask(UnitLevel, "player")
	if not level then return end
	fight = { level = level, began = GetTime(), set = T.currentSet(), casts = {}, seen = {}, formSamples = 0, defensive = 0, threatSamples = 0, lost = 0, deaths = 0, shout = hasShout() }
	sample()
	fight.ticker = C_Timer.NewTicker(0.5, sample)
end

local function grade(done)
	local enemies, levels, elites = 0, 0, 0
	for _, e in pairs(done.seen) do
		enemies, levels = enemies + 1, levels + e.level
		if e.elite then elites = elites + 1 end
	end
	local obs = { level = done.level, set = done.set, duration = done.duration, casts = done.casts, deaths = done.deaths, shout = done.shout,
		enemies = math.max(1, enemies), enemyLevel = enemies > 0 and math.floor(levels / enemies + 0.5) or done.level, elite = elites * 2 > enemies,
		damage = meter("DamageDone"), taken = meter("DamageTaken") }
	if done.formSamples > 0 then obs.defensive = done.defensive / done.formSamples end
	if done.threatSamples > 0 then obs.aggroLost = done.lost / done.threatSamples end
	local r = ns.grade.evaluate(obs, ns.data)
	table.insert(BulwarkDB.fights, 1, { score = r.score, letter = r.letter, sub = r.sub, reasons = r.reasons, level = obs.level,
		duration = obs.duration, enemies = obs.enemies, enemyLevel = obs.enemyLevel, damage = obs.damage, taken = obs.taken })
	while #BulwarkDB.fights > HISTORY do table.remove(BulwarkDB.fights) end
	if BulwarkDB.popup and not InCombatLockdown() then ns.ui.show("fight") else ns.ui.refresh() end
end

local function finish()
	if not fight then return end
	local done = fight
	fight = nil
	done.ticker:Cancel()
	done.duration = GetTime() - done.began
	if next(done.seen) == nil and next(done.casts) == nil then return end
	-- The damage meter settles a moment after combat ends.
	C_Timer.After(1.5, function() grade(done) end)
end

local frame = CreateFrame("Frame")
for _, e in ipairs({ "ADDON_LOADED", "PLAYER_REGEN_DISABLED", "PLAYER_REGEN_ENABLED", "PLAYER_DEAD", "PLAYER_EQUIPMENT_CHANGED", "PLAYER_LEVEL_UP" }) do frame:RegisterEvent(e) end
frame:RegisterUnitEvent("UNIT_SPELLCAST_SUCCEEDED", "player")
frame:SetScript("OnEvent", function(_, event, a, b, c)
	if event == "ADDON_LOADED" then
		if a ~= "Bulwark" then return end
		BulwarkDB = BulwarkDB or {}
		BulwarkDB.fights = BulwarkDB.fights or {}
		BulwarkDB.angle = BulwarkDB.angle or 200
		if BulwarkDB.popup == nil then BulwarkDB.popup = true end
		if select(2, UnitClass("player")) == "WARRIOR" then ns.ui.minimap() end
	elseif select(2, UnitClass("player")) ~= "WARRIOR" then
		return
	elseif event == "PLAYER_REGEN_DISABLED" then
		start()
	elseif event == "PLAYER_REGEN_ENABLED" then
		finish()
	elseif event == "PLAYER_DEAD" then
		if fight then fight.deaths = fight.deaths + 1 end
	elseif event == "UNIT_SPELLCAST_SUCCEEDED" then
		local spellID = readable(c)
		if not fight or not spellID then return end
		local name = ask(C_Spell and C_Spell.GetSpellName or GetSpellInfo, spellID)
		local key = name and ABILITY_NAMES[name]
		if key then fight.casts[key] = (fight.casts[key] or 0) + 1 end
		if name == "Battle Shout" then fight.shout = true end
	else
		ns.ui.refresh()
	end
end)
