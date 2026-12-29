import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildAppAskRequest } from '../src/ask-app-parity.js';
import { askCapabilities, localCommandSchema } from '../src/contract.js';

test('the shared service definitions are an unedited copy', () => {
  const { checksum, definitions } = JSON.parse(readFileSync(new URL('../src/public-service.json', import.meta.url), 'utf8'));
  assert.equal(createHash('sha256').update(JSON.stringify(definitions)).digest('hex'), checksum,
    'One owner: the INCREMNT service owns these definitions. Change them in onemore, run npm run public-service there, and copy the file here.');
});


test('Ask sends the service defaults for each mode without claiming device permissions', async () => {
  const modes = {
    account: {},
    onboarding: { surface: 'onboarding' },
    guidedOnboarding: { surface: 'onboarding', 'guided-programme-edit': '{}' }
  };
  assert.deepEqual(Object.keys(askCapabilities).sort(), Object.keys(modes).sort());
  for (const [mode, options] of Object.entries(modes)) {
    const { body } = await buildAppAskRequest({ question: 'Review my plan', ...options });
    assert.deepEqual(body.capabilities, askCapabilities[mode], mode);
    assert.ok(!body.capabilities.includes('meal_log_v1'));
    assert.ok(!body.capabilities.includes('coach_onboarding_setup_build_v1'));
  }
});

test('only authentication, setup, navigation and diagnostics are local commands', () => {
  assert.deepEqual(new Set(localCommandSchema.map(c => c.command)),
    new Set(['login', 'logout', 'mcp install', 'browse', 'tui', 'status', 'contract']),
    'Define training commands in the shared service so Coach and MCP parity checks run.');
});
