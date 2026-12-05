NOW = 100
local handlers, timers, tickers = {}, {}, {}
local function widget()
	local w, scripts, shown = {}, {}, true
	return setmetatable(w, { __index = function(t, k)
		if k == "SetScript" then return function(_, n, f) scripts[n] = f; if n == "OnEvent" then handlers[#handlers + 1] = f end end end
		if k == "Show" then return function() shown = true end end
		if k == "Hide" then return function() shown = false end end
		if k == "IsShown" then return function() return shown end end
		if k == "GetWidth" then return function() return 100 end end
		if k == "CreateTexture" or k == "CreateFontString" then return function() return widget() end end
		if k == "TitleText" then local c = widget(); rawset(t, k, c); return c end
		if k == "prev" or k == "next" then return nil end
		return function() end
	end })
end
function CreateFrame() return widget() end
function fire(e, ...) for _, h in ipairs(handlers) do h(nil, e, ...) end end
function tick() for _, f in ipairs(tickers) do f() end end
function flush() local t = timers; timers = {}; for _, f in ipairs(t) do f() end end
C_Timer = { After = function(_, f) timers[#timers + 1] = f end, NewTicker = function(_, f) tickers[#tickers + 1] = f; return { Cancel = function() tickers = {} end } end }
UIParent, Minimap, GameTooltip, UISpecialFrames = widget(), widget(), widget(), {}
tinsert = table.insert
function GetTime() return NOW end
function InCombatLockdown() return false end
function UnitClass() return "Warrior", "WARRIOR" end
function UnitLevel() return 54 end
function UnitCanAttack() return true end
function UnitThreatSituation() return 3 end
function UnitGUID(u) return u end
function UnitClassification() return "elite" end
function UnitIsDead() return false end
function IsInGroup() return false end
function GetShapeshiftFormID() return 18 end
function GetInventoryItemLink(_, slot) if slot == 17 then return "|Hitem:1979::|h[Wall of the Dead]|h" end end
C_Item = { GetItemStats = function() return {} end }
C_Spell = { GetSpellName = function() return "Shield Slam" end }
Enum = { DamageMeterType = { DamageDone = 0, DamageTaken = 7 }, DamageMeterSessionType = { Current = 1 } }
C_DamageMeter = { GetCombatSessionFromType = function() return { combatSources = { { isLocalPlayer = true, totalAmount = 2500 } } } end }
