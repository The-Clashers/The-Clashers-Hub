// scripts/scan-bundle-secrets.mjs
//
// Key-absence scan for the production client bundle (NFR-04, AC-06, 10 §8).
//
// After `vite build` the client bundle lives in dist/. Server-only secrets
// (COC_API_TOKEN, SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET, POSTGRES_URL) must
// never appear there: the browser talks to our own same-origin /api/* routes,
// and secrets live only in the serverless tier's environment. This script
// greps every file under dist/ for two things per secret:
//
//   1. the env var name (e.g. "COC_API_TOKEN", "SUPABASE_SERVICE_ROLE_KEY").
//      This is the primary check and works with no secret configured.
//   2. the actual secret value, when present in the environment (for example,
//      set as a GitHub Actions secret). The value is read from env, never
//      printed to stdout.
//
// Exit codes:
//   0  bundle is clean (no matches)
//   1  leak detected, or dist/ is missing/unreadable
//
// Run locally with:  npm run build && npm run scan:secrets

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SERVER_SECRET_NAMES = [
  'COC_API_TOKEN',
  'SUPABASE_SERVICE_ROLE_KEY',
  'CRON_SECRET',
  'POSTGRES_URL',
];

function listFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...listFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

/**
 * Scans every file under `distDir` for server-only secret names and values.
 * Pure apart from filesystem reads so unit tests can exercise leak detection.
 */
export function scanBundleSecrets(
  distDir = resolve(process.cwd(), 'dist'),
  env = process.env,
  secretNames = SERVER_SECRET_NAMES,
) {
  if (!existsSync(distDir) || !statSync(distDir).isDirectory()) {
    return {
      ok: false,
      error: `dist/ not found at ${distDir}. Run "npm run build" before the scan.`,
      fileCount: 0,
      findings: [],
      valueChecks: [],
    };
  }

  const files = listFiles(distDir);
  const needles = secretNames.map((name) => {
    const value = env[name] ?? '';
    return {
      name,
      nameNeedle: Buffer.from(name, 'utf8'),
      valueNeedle: value.length > 0 ? Buffer.from(value, 'utf8') : null,
    };
  });

  const findings = [];

  for (const file of files) {
    let buf;
    try {
      buf = readFileSync(file);
    } catch (err) {
      return {
        ok: false,
        error: `could not read ${relative(distDir, file)}: ${err.message}`,
        fileCount: files.length,
        findings,
        valueChecks: needles.map((n) => ({ name: n.name, checkedValue: n.valueNeedle !== null })),
      };
    }
    if (buf.length === 0) continue;

    const relPath = relative(distDir, file);
    for (const needle of needles) {
      if (buf.includes(needle.nameNeedle)) {
        findings.push({ secret: needle.name, kind: 'name', file: relPath });
      }
      if (needle.valueNeedle && buf.includes(needle.valueNeedle)) {
        findings.push({ secret: needle.name, kind: 'value', file: relPath });
      }
    }
  }

  return {
    ok: findings.length === 0,
    error: null,
    fileCount: files.length,
    findings,
    valueChecks: needles.map((n) => ({ name: n.name, checkedValue: n.valueNeedle !== null })),
  };
}

function runCli() {
  const result = scanBundleSecrets();
  if (result.error) {
    console.error(`[scan:secrets] FAIL: ${result.error}`);
    process.exit(1);
  }

  if (!result.ok) {
    for (const finding of result.findings) {
      if (finding.kind === 'name') {
        console.error(
          `[scan:secrets] FAIL: the env var name "${finding.secret}" was found in ${finding.file}.`,
        );
      } else {
        console.error(
          `[scan:secrets] FAIL: the ${finding.secret} value was found in ${finding.file}.`,
        );
      }
    }
    console.error('[scan:secrets] the key boundary is broken; refusing to pass the gate.');
    process.exit(1);
  }

  console.log(`[scan:secrets] OK: scanned ${result.fileCount} file(s) under dist/.`);
  console.log(
    `[scan:secrets] OK: zero occurrences of server secret names (${SERVER_SECRET_NAMES.join(', ')}).`,
  );
  for (const check of result.valueChecks) {
    const status = check.checkedValue
      ? 'checked against env value (0 hits)'
      : 'skipped value check (not set in env)';
    console.log(`[scan:secrets] OK: ${check.name} -> ${status}.`);
  }
  console.log('[scan:secrets] OK: bundle is clean. NFR-04 / AC-06 verified.');
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (invokedDirectly) {
  runCli();
}
