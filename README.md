# Bulwark

Protection warrior gear simulator and combat grading addon for WoW Forever.

**Web app:** https://mytikas-monster.github.io/Bulwark/

## Use
1. Open the web app. Your character is already loaded from the US armory.
2. Click **Download addon**, unzip into `World of Warcraft\_forever_\Interface\AddOns`, restart the game.
3. In game, click the Bulwark minimap button. **Gear** compares you with best-in-slot. **Fights** shows each grade and the top 5 reasons (right-click the button).
4. Click **Check game support** once, right after a fight.

**Refresh from armory** opens GitHub; click **Run workflow**. It also runs hourly. Download the addon again after a refresh to update its best-in-slot data.

## What the grade means
100% equals the best-in-slot set for your level, played as modeled, against the same number, level and type of enemies for the same duration. Weights: mitigation 40, threat 35, damage 25.

## Limits
- WoW Forever forbids addons from reading the combat log. Grades appear after a fight.
- Damage comes from the game's damage meter, if the client allows it. Without it, damage and threat show as not measured.
- Threat and mitigation are estimates. Enemy hit strength is assumed (normal 1.5x, elite 5x the game files' average creature swing).
- Expected-value model: set bonuses, most on-use effects and healing are not modeled. Not validated against combat logs or `wowsimcli`.
- Base attributes between levels are interpolated from level 1, your armory snapshot and level 60.
- The addon's model uses the talent build from the armory snapshot.

## Develop
`npm install`, `npm test`, `npm run site`, `npm run test:browser`.
`npm run data -- <wowsims/forever> <wowsims/gamedata>` rebuilds game data. `npm run addon` rebuilds `Data.lua`.

## Credits
Game data and formulas from [wowsims/forever](https://github.com/wowsims/forever) (MIT) and [wowsims/gamedata](https://github.com/wowsims/gamedata). See `THIRD_PARTY.md`.
