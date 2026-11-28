import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRadar, type Snapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

function parseArgs(argv: string[]): { inputPath: string; outputDir: string } {
  let inputArg = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  let outputArg = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input' && i + 1 < argv.length) inputArg = argv[++i]!;
    else if (a === '--output' && i + 1 < argv.length) outputArg = argv[++i]!;
  }
  const resolvedInput = resolve(inputArg);
  const isDir = existsSync(resolvedInput) && statSync(resolvedInput).isDirectory();
  const inputPath = isDir || !resolvedInput.toLowerCase().endsWith('.json')
    ? join(resolvedInput, 'snapshot.json')
    : resolvedInput;
  return { inputPath, outputDir: resolve(outputArg) };
}

function main(): void {
  const { inputPath, outputDir } = parseArgs(process.argv.slice(2));
  const rootDir = dirname(fileURLToPath(import.meta.url));
  const snapshot = JSON.parse(readFileSync(inputPath, 'utf8')) as Snapshot;
  const radar = buildRadar(snapshot);

  mkdirSync(outputDir, { recursive: true });
  const dashOut = join(outputDir, 'dashboard');
  mkdirSync(dashOut, { recursive: true });

  const board = {
    rows: radar.rows.map((r) => ({
      slug: r.slug,
      name: r.name,
      rank: r.rank,
      implied_value_usd: r.implied_value_usd,
      farm_steps: r.farm_steps,
    })),
  };

  writeFileSync(join(outputDir, 'board.json'), JSON.stringify(board, null, 2));
  writeFileSync(join(outputDir, 'data.js'), `window.__RADAR_DATA__ = ${JSON.stringify(radar)};\n`);

  const dashSrc = join(rootDir, 'dashboard');
  for (const file of ['index.html', 'app.css', 'app.js']) {
    const src = join(dashSrc, file);
    if (existsSync(src)) {
      writeFileSync(join(dashOut, file), readFileSync(src, 'utf8'));
    }
  }

  const shotsSrc = join(rootDir, 'screenshots');
  const shotsOut = join(outputDir, 'screenshots');
  if (existsSync(shotsSrc)) {
    mkdirSync(shotsOut, { recursive: true });
    for (const name of readdirSync(shotsSrc)) {
      if (!name.startsWith('.') && /\.(png|jpe?g)$/i.test(name)) {
        writeFileSync(join(shotsOut, name), readFileSync(join(shotsSrc, name)));
      }
    }
  }

  const hasShots =
    existsSync(shotsOut) &&
    readdirSync(shotsOut).some((n) => !n.startsWith('.') && /\.(png|jpe?g)$/i.test(n));

  if (hasShots) {
    const dossierBytes = buildDossier(outputDir, {
      text_max_bytes: 65536,
      screenshots: { max: 4, max_bytes: 524288 },
      dashboard: { max_files: 400, max_bytes: 4194304 },
    });
    writeFileSync(join(outputDir, 'dossier.json'), dossierBytes);
    console.log(`Built radar (${radar.rows.length} rows) + dossier.json (${dossierBytes.length} bytes).`);
  } else {
    console.log(`Built radar (${radar.rows.length} rows) in ${outputDir} (no screenshots/ yet; skipped dossier.json).`);
  }
}

main();
