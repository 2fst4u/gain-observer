// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// =============================================================================
// The committed NEC-2 engine (public/nec2.js + public/nec2.wasm) has no
// recorded source, so it cannot be rebuilt or checked against source. What we
// CAN guarantee is that it never changes by accident: this test fails if
// either file differs from the SHA-256 recorded in nec2-build/PROVENANCE.md.
//
// Replacing the engine on purpose? Follow nec2-build/PROVENANCE.md, then put
// the new files' SHA-256 in its table in the same pull request. Do not edit
// this test to make it pass.
// =============================================================================

const root = resolve(__dirname, '..');
const provenance = readFileSync(resolve(root, 'nec2-build/PROVENANCE.md'), 'utf8');
const ARTIFACTS = ['public/nec2.js', 'public/nec2.wasm'];

function recordedHash(artifact: string): string | undefined {
  const row = provenance
    .split('\n')
    .find((line) => line.startsWith(`| \`${artifact}\` |`));
  return row?.match(/`([a-f0-9]{64})`/)?.[1];
}

describe('NEC-2 engine artifacts', () => {
  it.each(ARTIFACTS)('%s matches the SHA-256 recorded in nec2-build/PROVENANCE.md', (artifact) => {
    const expected = recordedHash(artifact);
    expect(expected, `no SHA-256 for ${artifact} in nec2-build/PROVENANCE.md`).toBeDefined();
    const actual = createHash('sha256').update(readFileSync(resolve(root, artifact))).digest('hex');
    expect(actual).toBe(expected);
  });
});
