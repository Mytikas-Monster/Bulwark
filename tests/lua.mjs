// Runs the addon's Lua inside Node.
import { readFileSync } from "node:fs";
import fengari from "fengari";
const { lua, lauxlib, lualib, to_luastring } = fengari;

export function createLua() {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  const run = (code, name = "chunk") => {
    if (lauxlib.luaL_loadbuffer(L, to_luastring(code), null, to_luastring("@" + name)) !== lua.LUA_OK || lua.lua_pcall(L, 0, 1, 0) !== lua.LUA_OK)
      throw new Error(lua.lua_tojsstring(L, -1));
    const out = lua.lua_isnil(L, -1) ? null : lua.lua_tojsstring(L, -1);
    lua.lua_pop(L, 1);
    return out;
  };
  run("NS = {}");
  return { run, load(file) {
    const src = readFileSync(new URL(`../addon/Bulwark/${file}`, import.meta.url), "utf8");
    lua.lua_pushstring(L, to_luastring(src));
    lua.lua_setglobal(L, to_luastring("SOURCE"));
    run(`local f = assert(load(SOURCE, "@${file}")) f("Bulwark", NS)`);
  } };
}
