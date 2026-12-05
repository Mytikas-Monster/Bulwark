// Assembles the static site, including the downloadable addon, in dist/.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/data", { recursive: true });
cpSync("web", "dist", { recursive: true });
cpSync("sim", "dist/sim", { recursive: true });
for (const f of ["character.json", "items.json", "tables.json"]) cpSync(`data/${f}`, `dist/data/${f}`);
execFileSync("python3", ["-m", "zipfile", "-c", "../dist/Bulwark.zip", "Bulwark"], { cwd: "addon" });
console.log("dist ready");
