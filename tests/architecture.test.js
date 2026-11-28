import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The architectural contract from spec 007 §1, enforced by scanning source (FR-ARC-02).
 *
 * This is the test that keeps the project testable: the moment `core/` can reach three.js
 * or the DOM, the physics and timing suites stop being runnable on Node.
 */

function filesUnder(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...filesUnder(full));
    else if (entry.endsWith('.js')) out.push(full);
  }
  return out;
}

/** Source with comments and string literals stripped, so prose cannot trip the scan. */
function code(path) {
  return readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1 ')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""');
}

const CORE = filesUnder('src/core');
const DATA = filesUnder('src/data');
const RENDER = filesUnder('src/render');
const GAME = filesUnder('src/game');

describe('architecture contract — spec 007', () => {
  it('finds the modules it is meant to be guarding', () => {
    expect(CORE.length).toBeGreaterThan(8);
    expect(DATA.length).toBeGreaterThan(3);
    expect(RENDER.length).toBeGreaterThan(5);
  });

  it.each(CORE)('FR-ARC-01 — %s does not import three.js', (file) => {
    expect(readFileSync(file, 'utf8')).not.toMatch(/from\s+['"]three['"]/);
  });

  it.each(CORE)('FR-ARC-01 — %s touches no browser globals', (file) => {
    const src = code(file);
    for (const global of ['window', 'document', 'localStorage', 'sessionStorage', 'navigator']) {
      expect(src, `${file} references ${global}`).not.toMatch(new RegExp(`\\b${global}\\b`));
    }
  });

  it.each(CORE)('FR-VEH-05 — %s uses no Math.random and no wall clock', (file) => {
    const src = code(file);
    expect(src).not.toMatch(/Math\s*\.\s*random/);
    expect(src).not.toMatch(/\bDate\s*\.\s*now\b/);
    expect(src).not.toMatch(/\bperformance\s*\.\s*now\b/);
    expect(src).not.toMatch(/new\s+Date\b/);
  });

  it.each(CORE)('FR-ARC-01 — %s only imports from core/ or data/', (file) => {
    const src = readFileSync(file, 'utf8');
    const imports = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    for (const spec of imports) {
      expect(spec.startsWith('.'), `${file} imports bare module "${spec}"`).toBe(true);
      const resolved = join(file, '..', spec);
      expect(
        resolved.includes('src/core') || resolved.includes('src/data'),
        `${file} imports outside core/data: ${spec}`,
      ).toBe(true);
    }
  });

  it.each(DATA)('FR-TRK-42 — %s is pure data with no imports of engine code', (file) => {
    const src = readFileSync(file, 'utf8');
    expect(src).not.toMatch(/from\s+['"]three['"]/);
    const imports = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    for (const spec of imports) {
      expect(join(file, '..', spec)).toContain('src/data');
    }
  });

  it.each(GAME)('FR-ARC-03 — %s does not reach into three.js', (file) => {
    expect(readFileSync(file, 'utf8')).not.toMatch(/from\s+['"]three['"]/);
  });

  it('FR-ARC-03 — no gameplay rule constants are duplicated in the render layer', () => {
    // Tuning lives in data/ (CON-ARC-06); render reads it rather than restating it.
    for (const file of RENDER) {
      const src = code(file);
      expect(src, `${file} hard-codes gravity`).not.toMatch(/\b9\.81\b/);
    }
  });

  it('CON-ARC-04 — units are converted only at the display boundary', () => {
    // 3.6 is the m/s to km/h factor; it must not appear inside core physics.
    for (const file of CORE) {
      if (file.endsWith('timing.js')) continue;
      expect(code(file), `${file} converts to km/h`).not.toMatch(/\*\s*3\.6\b/);
    }
  });
});
