// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// =============================================================================
// The committed solver (public/momwire.js + public/momwire.wasm) is a build
// output. This test fails if either file differs from the SHA-256 that
// engine-build/build.sh recorded in engine-build/PROVENANCE.md.
//
// Changing the engine on purpose? Edit engine-build/ and run
// `npm run build:engine`, which updates the files and the table together.
// =============================================================================

const root = resolve(__dirname, '..');
const provenance = readFileSync(resolve(root, 'engine-build/PROVENANCE.md'), 'utf8');

describe('antenna engine artifacts', () => {
  it.each(['public/momwire.js', 'public/momwire.wasm'])('%s matches engine-build/PROVENANCE.md', (artifact) => {
    const row = provenance.split('\n').find((line) => line.startsWith(`| \`${artifact}\` |`));
    const actual = createHash('sha256').update(readFileSync(resolve(root, artifact))).digest('hex');
    expect(row).toContain(`\`${actual}\``);
  });
});
