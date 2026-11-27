// Sky Guardian — make.fun entrypoint (program/v1, node22).
//
// Copies the game (game/) and its screenshots (screenshots/) into the
// grader's output directory and writes dossier.json there by calling
// buildDossier from vendor/makefun-game.ts. Node standard library only.
// The game itself is static files a desktop browser loads offline.

import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const repoRoot = dirname(fileURLToPath(import.meta.url));

// In the grader MAKEFUN_OUTPUT_DIR is /output; outside it, pass the
// directory explicitly (e.g. MAKEFUN_OUTPUT_DIR=/tmp/flight-out).
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

const gameDir = join(repoRoot, "game");
const shotsDir = join(repoRoot, "screenshots");

if (!existsSync(gameDir)) {
  throw new Error(`Sky Guardian: game/ not found next to main.ts (${gameDir})`);
}
if (!existsSync(join(gameDir, "index.html"))) {
  throw new Error(`Sky Guardian: game/index.html not found (${gameDir})`);
}
if (!existsSync(shotsDir)) {
  throw new Error(`Sky Guardian: screenshots/ not found next to main.ts (${shotsDir})`);
}

mkdirSync(outDir, { recursive: true });
cpSync(gameDir, join(outDir, "game"), { recursive: true });
cpSync(shotsDir, join(outDir, "screenshots"), { recursive: true });

const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});
writeFileSync(join(outDir, "dossier.json"), dossier);
