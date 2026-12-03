import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { scanBundleSecrets, SERVER_SECRET_NAMES } from './scan-bundle-secrets.mjs';

const tempDirs: string[] = [];

function makeTempDist(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'scan-secrets-'));
  tempDirs.push(dir);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content, 'utf8');
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('scanBundleSecrets', () => {
  it('includes COC_API_TOKEN and SUPABASE_SERVICE_ROLE_KEY in SERVER_SECRET_NAMES', () => {
    expect(SERVER_SECRET_NAMES).toContain('COC_API_TOKEN');
    expect(SERVER_SECRET_NAMES).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(SERVER_SECRET_NAMES).toContain('CRON_SECRET');
  });

  it('passes on a clean bundle directory', () => {
    const dir = makeTempDist({
      'index.js': 'console.log("VITE_SUPABASE_URL", "https://example.supabase.co");',
    });
    const res = scanBundleSecrets(dir, {
      COC_API_TOKEN: 'secret-coc-value',
      SUPABASE_SERVICE_ROLE_KEY: 'secret-sb-role-value',
    });
    expect(res.ok).toBe(true);
    expect(res.findings).toEqual([]);
    expect(res.fileCount).toBe(1);
  });

  it('fails when SUPABASE_SERVICE_ROLE_KEY name or value appears in dist', () => {
    const nameLeakDir = makeTempDist({
      'chunk.js': 'const k = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;',
    });
    const nameRes = scanBundleSecrets(nameLeakDir, {});
    expect(nameRes.ok).toBe(false);
    expect(nameRes.findings).toEqual([
      { secret: 'SUPABASE_SERVICE_ROLE_KEY', kind: 'name', file: 'chunk.js' },
    ]);

    const valueLeakDir = makeTempDist({
      'chunk.js': 'const k = "eyJhbGciOiJIUzI1NiIsInR5cCI6InNlcnZpY2Vfcm9sZSJ9.fake";',
    });
    const valueRes = scanBundleSecrets(valueLeakDir, {
      SUPABASE_SERVICE_ROLE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6InNlcnZpY2Vfcm9sZSJ9.fake',
    });
    expect(valueRes.ok).toBe(false);
    expect(valueRes.findings).toEqual([
      { secret: 'SUPABASE_SERVICE_ROLE_KEY', kind: 'value', file: 'chunk.js' },
    ]);
  });

  it('fails when COC_API_TOKEN value appears in dist', () => {
    const dir = makeTempDist({
      'app.js': 'const token = "coc-live-secret-123";',
    });
    const res = scanBundleSecrets(dir, { COC_API_TOKEN: 'coc-live-secret-123' });
    expect(res.ok).toBe(false);
    expect(res.findings).toEqual([
      { secret: 'COC_API_TOKEN', kind: 'value', file: 'app.js' },
    ]);
  });
});
