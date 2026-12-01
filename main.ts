// Token Launch Radar v9 — zero-dependency Node 22 entrypoint.
// Imports the shared isomorphic model from ./dashboard/model.mjs, verifies all gate invariants,
// writes /output/board.json, /output/data.js, copies /dashboard & /screenshots, and emits /output/dossier.json.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRadar, dataScript, parseSnapshot, verifyBoard } from './dashboard/model.mjs';
import { buildDossier } from './vendor/makefun-board.ts';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };

function parseArgs(argv: string[]): { inputPath: string; outputDir: string } {
  let inputArg = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  let outputArg = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--input' && i + 1 < argv.length) inputArg = argv[++i]!;
    else if (a.startsWith('--input=')) inputArg = a.slice(8);
    else if (a === '--output' && i + 1 < argv.length) outputArg = argv[++i]!;
    else if (a.startsWith('--output=')) outputArg = a.slice(9);
  }
  const resolved = resolve(inputArg);
  const isDir = existsSync(resolved) && statSync(resolved).isDirectory();
  const inputPath = isDir || !resolved.toLowerCase().endsWith('.json') ? join(resolved, 'snapshot.json') : resolved;
  return { inputPath, outputDir: resolve(outputArg) };
}

function copyPlainFiles(fromDir: string, toDir: string): string[] {
  if (!existsSync(fromDir)) return [];
  mkdirSync(toDir, { recursive: true });
  const names = readdirSync(fromDir)
    .filter((n) => !n.startsWith('.') && statSync(join(fromDir, n)).isFile())
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const name of names) copyFileSync(join(fromDir, name), join(toDir, name));
  return names;
}

function main(): void {
  const { inputPath, outputDir } = parseArgs(process.argv.slice(2));
  if (!existsSync(inputPath)) {
    process.stderr.write(`token-radar: missing snapshot at ${inputPath}\n`);
    process.exit(2);
  }

  const snapshot = parseSnapshot(readFileSync(inputPath, 'utf8'));
  const radar = buildRadar(snapshot);
  const issue = verifyBoard(radar.board, snapshot);
  if (issue !== null) {
    process.stderr.write(`token-radar: gate verification failed: ${issue}\n`);
    process.exit(1);
  }

  mkdirSync(outputDir, { recursive: true });
  writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: radar.board })}\n`);
  writeFileSync(join(outputDir, 'data.js'), dataScript(snapshot, radar));

  const dashFiles = copyPlainFiles(join(ROOT, 'dashboard'), join(outputDir, 'dashboard'));
  const shotFiles = copyPlainFiles(join(ROOT, 'screenshots'), join(outputDir, 'screenshots'))
    .filter((n) => /\.(png|jpe?g)$/i.test(n));

  if (shotFiles.length > 0) {
    const dossier = buildDossier(outputDir, {
      text_max_bytes: TEXT_MAX_BYTES,
      screenshots: SCREENSHOT_CAPS,
      dashboard: DASHBOARD_CAPS,
    });
    writeFileSync(join(outputDir, 'dossier.json'), dossier);
    process.stdout.write(
      `token-radar v9: ${snapshot.protocols.length} protocols -> ${radar.board.length} ranked rows ` +
      `(WL ${radar.universe.counts.watchlist}/${snapshot.watchlist.length}, FARM ${radar.verdicts.FARM}, ` +
      `seal ${radar.seal}), ${dashFiles.length} dashboard files, ${shotFiles.length} shots, ` +
      `dossier ${dossier.length} bytes\n`,
    );
  } else {
    process.stdout.write(`token-radar v9: wrote ${radar.board.length} rows (no screenshots yet)\n`);
  }
}

main();
