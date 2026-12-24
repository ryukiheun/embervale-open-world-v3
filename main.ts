// EMBERVALE entry point for make.fun.
//
// Copies the static game and its screenshots into the output directory
// (MAKEFUN_OUTPUT_DIR outside the grader, /output inside it) and writes
// dossier.json describing the entry, built by the vendored helper.

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  type DossierCaps,
} from './vendor/makefun-game.ts';

declare const process: {
  env: Record<string, string | undefined>;
  exitCode?: number;
};

const root = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const gameDir = join(root, 'game');
const screenshotsDir = join(root, 'screenshots');

for (const dir of [gameDir, screenshotsDir]) {
  if (!existsSync(dir)) {
    throw new Error(`main.ts: missing required entry directory: ${dir}`);
  }
}

mkdirSync(outputDir, { recursive: true });

// Replace any previous copy so stale files never reach the grader.
for (const name of ['game', 'screenshots']) {
  const destination = join(outputDir, name);
  rmSync(destination, { recursive: true, force: true });
  cpSync(join(root, name), destination, { recursive: true });
}

// The scorer's caps: text_max_bytes shapes the dossier bytes; the rest
// refuse an entry the scorer would refuse (screenshot count/size, game
// file count/total size/path length).
const caps: DossierCaps = {
  text_max_bytes: 65536,
  screenshots: { max: DOSSIER_MAX_IMAGES, max_bytes: DOSSIER_MAX_BYTES },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, caps));
  console.log(`EMBERVALE: game/ and screenshots/ copied to ${outputDir}, dossier.json written.`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
