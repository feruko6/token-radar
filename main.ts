// Token Radar 2.0: one snapshot in, one ranked radar out.
//
// Reads /input/snapshot.json, scores every pre-token protocol with lib/model.ts, writes
// /output/board.json and /output/data.js, copies dashboard/ and screenshots/ to /output,
// then writes /output/dossier.json with the vendored make.fun library. Node 22, the
// standard library only.
//
// Local run: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

// ============================================================================
// Constants
// ============================================================================

/** Largest single text asset the dossier will read. */
const TEXT_MAX_BYTES = 65_536;

/** Caps the dossier applies to the screenshot set. */
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };

/** Allowed screenshot file name: 1-128 letters, digits, dots, underscores or dashes. */
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The directory this entrypoint lives in, used to find dashboard/ and screenshots/. */
const here = fileURLToPath(new URL('.', import.meta.url));

// ============================================================================
// Arguments
// ============================================================================

/**
 * Read a `--name value` or `--name=value` argument.
 *
 * @param name the flag name, without the leading dashes
 * @param fallback the value used when the flag is absent
 */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

// Resolve the snapshot: a `.json` path is used as-is, anything else is treated as a directory.
const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(
    `token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`,
  );
  process.exit(2);
}
// Output defaults to the sealed /output mount, or MAKEFUN_OUTPUT_DIR when that is set.
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

// ============================================================================
// Build the board
// ============================================================================

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

// ============================================================================
// Copy the dashboard and the screenshots
// ============================================================================

/**
 * Copy every non-hidden file from one directory to another.
 *
 * @returns the copied file names, or an empty list when the source is missing
 */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(
    `token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`,
  );
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(
      `token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`,
    );
    process.exit(1);
  }
  const size = statSync(join(out, 'screenshots', name)).size;
  if (size > SCREENSHOT_CAPS.max_bytes) {
    process.stderr.write(
      `token radar: screenshots/${name} is ${size} bytes, over the ${SCREENSHOT_CAPS.max_bytes} a dossier reads\n`,
    );
    process.exit(1);
  }
}

// ============================================================================
// Dossier and report
// ============================================================================

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: SCREENSHOT_CAPS,
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols scanned, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows ranked (${radar.early_size} early, ${radar.excluded_size} rule-excluded, ${radar.live_size} live set aside)\n` +
    `token radar: wrote board.json, data.js, dashboard/ (3 files), screenshots/ (${shots.length} images) and dossier.json to ${out}\n`,
);
