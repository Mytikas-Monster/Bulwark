-- Window, minimap button and result list. Everything is reachable by clicking.
local _, ns = ...
local UI = {}
ns.ui = UI

local WIDTH, HEIGHT = 520, 420
local window, body, tab, historyIndex = nil, nil, "gear", 1

local function button(parent, label, width, onClick)
	local b = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
	b:SetSize(width, 22)
	b:SetText(label)
	b:SetScript("OnClick", onClick)
	return b
end

local function gearText()
	local gear = ns.track.gearReport()
	if not gear then return "Gear could not be read." end
	local lines = { string.format("Level %d. You compared with best-in-slot (one elite, your level):", gear.level),
		string.format("DPS %.0f / %.0f    Threat %.0f / %.0f    Survival %.0f%%", gear.mine.dps, gear.ref.dps, gear.mine.tps, gear.ref.tps, 100 * gear.mine.ttl / gear.ref.ttl), "" }
	for _, row in ipairs(gear.rows) do
		local mark = row.match and "|cff40ff40ok|r " or "|cffffb000>>|r "
		lines[#lines + 1] = mark .. ns.grade.SLOTNAMES[row.slot] .. ": " .. row.want.n .. (row.match and "" or "  |cff888888" .. (row.want.src or "") .. "|r")
	end
	return table.concat(lines, "\n")
end

local function pct(v) return v and string.format("%d%%", math.floor(v * 100 + 0.5)) or "not measured" end

local function fightText()
	local list = BulwarkDB.fights
	local f = list[historyIndex]
	if not f then return "No fights yet. Hit something." end
	local lines = { string.format("Fight %d of %d: %ds, %d enemies, level %d, you were %d", historyIndex, #list, math.floor(f.duration + 0.5), f.enemies, f.enemyLevel, f.level),
		string.format("|cffffd100Grade %s  (%d%% of best-in-slot)|r", f.letter, math.floor(f.score + 0.5)),
		"Damage " .. pct(f.sub.dps) .. "    Threat (estimate) " .. pct(f.sub.threat) .. "    Mitigation (estimate) " .. pct(f.sub.mit), "",
		"What lowers your grade most:" }
	for i, r in ipairs(f.reasons) do lines[#lines + 1] = string.format("%d. %s  |cffff6060-%.1f|r", i, r.text, r.points) end
	if #f.reasons == 0 then lines[#lines + 1] = "Nothing. You matched best-in-slot." end
	return table.concat(lines, "\n")
end

local function supportText()
	local lines = { "What this game client lets Bulwark read:", "" }
	for _, c in ipairs(ns.track.support()) do lines[#lines + 1] = (c[2] and "|cff40ff40yes|r  " or "|cffff6060no|r   ") .. c[1] end
	lines[#lines + 1] = ""
	lines[#lines + 1] = "Run it again right after a fight to test the damage meter."
	return table.concat(lines, "\n")
end

function UI.refresh()
	if not window or not window:IsShown() then return end
	local text = tab == "gear" and gearText() or tab == "fight" and fightText() or supportText()
	body:SetText(text)
	window.prev:SetShown(tab == "fight")
	window.next:SetShown(tab == "fight")
end

local function create()
	window = CreateFrame("Frame", "BulwarkFrame", UIParent, "BasicFrameTemplateWithInset")
	window:SetSize(WIDTH, HEIGHT)
	window:SetPoint("CENTER")
	window:SetFrameStrata("DIALOG")
	window:SetMovable(true)
	window:EnableMouse(true)
	window:RegisterForDrag("LeftButton")
	window:SetScript("OnDragStart", window.StartMoving)
	window:SetScript("OnDragStop", window.StopMovingOrSizing)
	window.TitleText:SetText("Bulwark")
	tinsert(UISpecialFrames, "BulwarkFrame")
	local x = 12
	for _, t in ipairs({ { "Gear", "gear" }, { "Fights", "fight" }, { "Check game support", "support" } }) do
		local b = button(window, t[1], t[2] == "support" and 150 or 70, function() tab = t[2]; UI.refresh() end)
		b:SetPoint("TOPLEFT", x, -30)
		x = x + b:GetWidth() + 6
	end
	body = window:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
	body:SetPoint("TOPLEFT", 16, -64)
	body:SetWidth(WIDTH - 32)
	body:SetJustifyH("LEFT")
	body:SetJustifyV("TOP")
	body:SetSpacing(3)
	window.prev = button(window, "< Newer", 80, function() historyIndex = math.max(1, historyIndex - 1); UI.refresh() end)
	window.prev:SetPoint("BOTTOMLEFT", 12, 10)
	window.next = button(window, "Older >", 80, function() historyIndex = math.min(#BulwarkDB.fights, historyIndex + 1); UI.refresh() end)
	window.next:SetPoint("LEFT", window.prev, "RIGHT", 6, 0)
	local popup = CreateFrame("CheckButton", nil, window, "UICheckButtonTemplate")
	popup:SetPoint("BOTTOMRIGHT", -140, 8)
	popup:SetChecked(BulwarkDB.popup)
	popup:SetScript("OnClick", function(self) BulwarkDB.popup = self:GetChecked() and true or false end)
	local label = popup:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
	label:SetPoint("LEFT", popup, "RIGHT", 2, 0)
	label:SetText("Show after fights")
	window:Hide()
end

function UI.show(which)
	if not window then create() end
	tab = which or tab
	if which == "fight" then historyIndex = 1 end
	window:Show()
	UI.refresh()
end

function Bulwark_Toggle()
	if window and window:IsShown() then window:Hide() else UI.show() end
end

function UI.minimap()
	local b = CreateFrame("Button", "BulwarkMinimapButton", Minimap)
	b:SetSize(31, 31)
	b:SetFrameStrata("MEDIUM")
	b:SetFrameLevel(8)
	local icon = b:CreateTexture(nil, "BACKGROUND")
	icon:SetTexture("Interface\\Icons\\Ability_Warrior_DefensiveStance")
	icon:SetSize(20, 20)
	icon:SetPoint("CENTER")
	local ring = b:CreateTexture(nil, "OVERLAY")
	ring:SetTexture("Interface\\Minimap\\MiniMap-TrackingBorder")
	ring:SetSize(53, 53)
	ring:SetPoint("TOPLEFT")
	local function place()
		local a = math.rad(BulwarkDB.angle)
		local r = Minimap:GetWidth() / 2 + 8
		b:ClearAllPoints()
		b:SetPoint("CENTER", Minimap, "CENTER", math.cos(a) * r, math.sin(a) * r)
	end
	b:RegisterForClicks("LeftButtonUp", "RightButtonUp")
	b:RegisterForDrag("LeftButton")
	b:SetScript("OnClick", function(_, mouse) if mouse == "RightButton" then UI.show("fight") else Bulwark_Toggle() end end)
	b:SetScript("OnDragStart", function()
		b:SetScript("OnUpdate", function()
			local mx, my = Minimap:GetCenter()
			local px, py = GetCursorPosition()
			local s = Minimap:GetEffectiveScale()
			BulwarkDB.angle = math.deg(math.atan2(py / s - my, px / s - mx))
			place()
		end)
	end)
	b:SetScript("OnDragStop", function() b:SetScript("OnUpdate", nil) end)
	b:SetScript("OnEnter", function(self)
		GameTooltip:SetOwner(self, "ANCHOR_LEFT")
		GameTooltip:AddLine("Bulwark")
		GameTooltip:AddLine("Click: open. Right-click: last fight.", 1, 1, 1)
		GameTooltip:Show()
	end)
	b:SetScript("OnLeave", function() GameTooltip:Hide() end)
	place()
end
