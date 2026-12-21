import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { runCli } from '../src/lib.js';
import { capture, testEnvironment } from './helpers.js';

test('login prints the same approval link even when the browser launches', async (t) => {
  const { HOME } = testEnvironment(t, {
    SSH_CONNECTION: '', SSH_TTY: '', SSH_CLIENT: '', INCREMNT_DISABLE_BROWSER: '',
    INCREMNT_BROWSER_CAPTURE_FILE: ''
  });
  const browser = join(HOME, 'browser-url');
  process.env.INCREMNT_BROWSER_CAPTURE_FILE = browser;
  t.mock.method(globalThis, 'fetch', async (url) => {
    switch (new URL(url).pathname) {
      case '/auth/config': return Response.json({});
      case '/auth/device/start': return Response.json({
        userCode: 'ABCD1234', deviceCode: 'private-device-code',
        intervalSeconds: 0, expiresAt: '2999-01-01T00:00:00Z', providerSelectionRequired: true
      });
      default: return Response.json({ error: 'authorization_denied' }, { status: 403 });
    }
  });
  const stderr = capture();
  await runCli(['login', '--base-url', 'https://example.com'], capture(), stderr);
  const url = await readFile(browser, 'utf8');
  assert.equal(url, 'https://example.com/auth/device/approve?userCode=ABCD1234');
  assert.ok(stderr.text().includes(`\n${url}\n`));
  assert.doesNotMatch(stderr.text(), /private-device-code/);
});
