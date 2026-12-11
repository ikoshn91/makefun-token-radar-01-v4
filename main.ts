// Token Radar v4 (model radar-4): the program that builds the entry.
//
// Reads the sealed snapshot, scores every rankable pre-token protocol with the
// fitted regression in lib/model.ts, writes the ranked board to
// /output/board.json, writes the dashboard's data beside the page, copies this
// repository's dashboard/ and screenshots/ to /output, writes the computed
// model summary into the dashboard for the judge to read, and writes
// /output/dossier.json with the vendored make.fun library.
//
// Before anything is written, the program checks its own entry against all
// seven rows of the sealed gate — dashboard files, board file, sorted by
// value, coverage, farm steps, screenshots (dimensions read from the image
// headers), and the dossier caps — and refuses to emit an invalid entry: any
// failure exits non-zero with the reason, before dossier.json (or anything
// else) is written. An earlier entry was refused by the gate over screenshot
// dimensions nobody had measured; this program measures them itself.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The sealed gate's own caps, checked here so an invalid entry is never emitted. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const DOSSIER_MAX_BYTES = 1_572_864; // 1.5 MiB
const BOARD_MAX_BYTES = 8_388_608; // 8 MiB
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

/** Refuse to emit the entry, saying why. */
function refuse(issue: string): never {
  process.stderr.write(`token radar: refusing to emit an entry the gate would refuse: ${issue}\n`);
  process.exit(1);
}

interface RepoFile {
  /** Path relative to the walked directory, with / separators. */
  rel: string;
  /** Absolute path on disk. */
  abs: string;
  bytes: number;
}

/** Every regular file under `dir`, recursively; a directory starting with a dot is itself an issue. */
function walkFiles(dir: string, prefix: string, out: RepoFile[]): string | null {
  if (!existsSync(dir)) return `${prefix || dir} does not exist`;
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name);
    const rel = prefix === '' ? name : `${prefix}/${name}`;
    const st = statSync(abs);
    if (st.isDirectory()) {
      if (name.startsWith('.')) return `${rel} is a directory starting with a dot`;
      const issue = walkFiles(abs, rel, out);
      if (issue !== null) return issue;
    } else if (st.isFile()) {
      out.push({ rel, abs, bytes: st.size });
    } else {
      return `${rel} is not a regular file`;
    }
  }
  return null;
}

/**
 * The dashboard_files gate row, checked on the repository's dashboard/ plus
 * the computed 0-model.json that joins it in the output: index.html and at
 * least one .css and one .js, at most 400 files and 4 MiB, every file named
 * with letters, digits and ._- (1 to 128 characters, not starting with . or
 * -), no directory starting with a dot, and no http:// or https:// address
 * anywhere in any file.
 */
function dashboardIssue(dir: string, extra: Array<{ rel: string; content: string }>): string | null {
  const files: RepoFile[] = [];
  const walk = walkFiles(dir, '', files);
  if (walk !== null) return `dashboard/${walk}`;
  const totalFiles = files.length + extra.length;
  if (totalFiles > DASHBOARD_CAPS.max_files) return `dashboard/ holds ${totalFiles} files, past the gate's ${DASHBOARD_CAPS.max_files}`;
  let totalBytes = 0;
  let hasIndex = false;
  let hasCss = false;
  let hasJs = false;
  const checkName = (rel: string): string | null => {
    const base = rel.split('/').pop()!;
    if (!FILE_NAME.test(base)) return `dashboard/${rel} is not named with letters, digits and ._- (1 to 128 characters, not starting with . or -)`;
    return null;
  };
  for (const f of files) {
    const bad = checkName(f.rel);
    if (bad !== null) return bad;
    totalBytes += f.bytes;
    if (f.rel === 'index.html') hasIndex = true;
    if (f.rel.endsWith('.css')) hasCss = true;
    if (f.rel.endsWith('.js')) hasJs = true;
    const text = readFileSync(f.abs, 'utf8');
    if (text.includes('http://') || text.includes('https://')) return `dashboard/${f.rel} names an http:// or https:// address; the page must render with no network`;
  }
  for (const e of extra) {
    const bad = checkName(e.rel);
    if (bad !== null) return bad;
    totalBytes += Buffer.byteLength(e.content, 'utf8');
    if (e.rel === 'index.html') hasIndex = true;
    if (e.rel.endsWith('.css')) hasCss = true;
    if (e.rel.endsWith('.js')) hasJs = true;
    if (e.content.includes('http://') || e.content.includes('https://')) return `dashboard/${e.rel} names an http:// or https:// address; the page must render with no network`;
  }
  if (totalBytes > DASHBOARD_CAPS.max_bytes) return `dashboard/ holds ${totalBytes} bytes, past the gate's ${DASHBOARD_CAPS.max_bytes}`;
  if (!hasIndex) return 'dashboard/ holds no index.html';
  if (!hasCss) return 'dashboard/ holds no .css file';
  if (!hasJs) return 'dashboard/ holds no .js file';
  return null;
}

/** A PNG's dimensions from its IHDR, or null when the bytes are not a whole PNG. */
function pngSize(buf: Buffer): { width: number; height: number } | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 45) return null;
  for (let i = 0; i < sig.length; i++) if (buf[i] !== sig[i]) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  // A whole PNG ends with the empty IEND chunk.
  const iend = [0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
  for (let i = 0; i < iend.length; i++) if (buf[buf.length - iend.length + i] !== iend[i]) return null;
  if (width === 0 || height === 0) return null;
  return { width, height };
}

/** A JPEG's dimensions from its start-of-frame header, or null when the bytes are not a whole JPEG. */
function jpegSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  // A whole JPEG ends with the EOI marker (trailing blank bytes tolerated).
  let end = buf.length;
  while (end > 2 && (buf[end - 1] === 0x00 || buf[end - 1] === 0x0a || buf[end - 1] === 0x0d)) end--;
  if (buf[end - 2] !== 0xff || buf[end - 1] !== 0xd9) return null;
  const sof = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let i = 2;
  while (i + 1 < buf.length) {
    if (buf[i] !== 0xff) return null;
    let marker = buf[i + 1]!;
    while (marker === 0xff && i + 2 < buf.length) { i++; marker = buf[i + 1]!; }
    if (marker === 0xd9) return null; // EOI before any frame header
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; }
    if (i + 3 >= buf.length) return null;
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) return null;
    if (sof.has(marker)) {
      if (len < 7) return null;
      const height = buf.readUInt16BE(i + 5);
      const width = buf.readUInt16BE(i + 7);
      if (width === 0 || height === 0) return null;
      return { width, height };
    }
    i += 2 + len;
  }
  return null;
}

/**
 * The screenshots gate row, checked on the repository's screenshots/: 3 to 4
 * images (names starting with . skipped), each a regular file named as a
 * dossier image is named, at most 512 KiB, a whole PNG or JPEG whose long
 * side is at most 1440 and whose short side is at least 800 pixels — the
 * dimensions read from the image header, never assumed.
 */
function screenshotsIssue(dir: string): { issue: string | null; shots: RepoFile[]; sizes: string[] } {
  if (!existsSync(dir)) return { issue: 'screenshots/ does not exist', shots: [], sizes: [] };
  const shots: RepoFile[] = [];
  const sizes: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('.')) continue;
    const abs = join(dir, name);
    const st = statSync(abs);
    if (!st.isFile()) return { issue: `screenshots/${name} is not a regular file`, shots, sizes };
    if (!IMAGE_NAME.test(name)) return { issue: `screenshots/${name} is not named as a dossier image is named (letters, digits and . _ -, 1 to 128 characters)`, shots, sizes };
    if (st.size > SCREENSHOT_CAPS.max_bytes) return { issue: `screenshots/${name} is ${st.size} bytes, past the gate's ${SCREENSHOT_CAPS.max_bytes}`, shots, sizes };
    const buf = readFileSync(abs);
    const size = pngSize(buf) ?? jpegSize(buf);
    if (size === null) return { issue: `screenshots/${name} is not a whole PNG or JPEG`, shots, sizes };
    const longSide = Math.max(size.width, size.height);
    const shortSide = Math.min(size.width, size.height);
    if (longSide > 1440) return { issue: `screenshots/${name} is ${size.width}x${size.height}: its long side is past the gate's 1440 pixels`, shots, sizes };
    if (shortSide < 800) return { issue: `screenshots/${name} is ${size.width}x${size.height}: its short side is under the gate's 800 pixels`, shots, sizes };
    shots.push({ rel: name, abs, bytes: st.size });
    sizes.push(`${name} ${size.width}x${size.height}`);
  }
  if (shots.length < 3 || shots.length > SCREENSHOT_CAPS.max) {
    return { issue: `screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: the gate takes 3 to ${SCREENSHOT_CAPS.max}`, shots, sizes };
  }
  return { issue: null, shots, sizes };
}

/** Copy one walked file into the output, making its directory first. */
function copyOne(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar, summary } = buildRadar(snapshot);

// ---- gate self-check: all seven rows, before anything is written ----
const boardJson = `${JSON.stringify({ rows: board })}\n`;
if (Buffer.byteLength(boardJson, 'utf8') > BOARD_MAX_BYTES) {
  refuse(`board.json would be ${Buffer.byteLength(boardJson, 'utf8')} bytes, past the gate's ${BOARD_MAX_BYTES}`);
}
const boardProblem = boardIssue(board, snapshot);
if (boardProblem !== null) refuse(boardProblem);

const modelJson = `${JSON.stringify(summary)}\n`;
const dashboardDir = join(here, 'dashboard');
const dashboardProblem = dashboardIssue(dashboardDir, [{ rel: '0-model.json', content: modelJson }]);
if (dashboardProblem !== null) refuse(dashboardProblem);

const shotsCheck = screenshotsIssue(join(here, 'screenshots'));
if (shotsCheck.issue !== null) refuse(shotsCheck.issue);

// ---- write the entry ----
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), boardJson);
writeFileSync(join(out, 'data.js'), dataScript(radar));

const dashboardFiles: RepoFile[] = [];
walkFiles(dashboardDir, '', dashboardFiles);
for (const f of dashboardFiles) copyOne(f.abs, join(out, 'dashboard', f.rel));
// The computed model summary goes into the dashboard so the judge reads it in
// the dossier's text: the fitted regression, the k-fold validation, the
// bootstrap bands and the per-category table, all computed from this snapshot
// by the program, never typed by hand.
writeFileSync(join(out, 'dashboard', '0-model.json'), modelJson);

for (const s of shotsCheck.shots) copyOne(s.abs, join(out, 'screenshots', s.rel));

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
let dossier: string;
try {
  dossier = buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS });
} catch (err) {
  refuse(`buildDossier refused the output: ${err instanceof Error ? err.message : String(err)}`);
}
if (Buffer.byteLength(dossier, 'utf8') > DOSSIER_MAX_BYTES) {
  refuse(`dossier.json would be ${Buffer.byteLength(dossier, 'utf8')} bytes, past the gate's ${DOSSIER_MAX_BYTES}`);
}
writeFileSync(join(out, 'dossier.json'), dossier);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: top row ${board[0]!.name} at $${board[0]!.implied_value_usd.toLocaleString('en-US')} implied; k-fold median error ${radar.validation.regression.pooled_med_ape_pct}% (shrinkage rule ${radar.validation.shrink.pooled_med_ape_pct}%, flat ${radar.validation.flat.pooled_med_ape_pct}%)\n` +
    `token radar: gate self-check passed (dashboard files, board file, sorted by value, coverage, farm steps, screenshots ${shotsCheck.sizes.join(', ')}, dossier caps)\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (${dashboardFiles.length + 1} files), ${join(out, 'screenshots')} (${shotsCheck.shots.length} images) and ${join(out, 'dossier.json')} (${Buffer.byteLength(dossier, 'utf8')} bytes)\n`,
);
