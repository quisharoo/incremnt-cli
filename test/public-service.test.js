import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('the shared service definitions are an unedited copy', () => {
  const { checksum, definitions } = JSON.parse(readFileSync(new URL('../src/public-service.json', import.meta.url), 'utf8'));
  assert.equal(createHash('sha256').update(JSON.stringify(definitions)).digest('hex'), checksum,
    'One owner: the INCREMNT service owns these definitions. Change them in onemore, run npm run public-service there, and copy the file here.');
});
