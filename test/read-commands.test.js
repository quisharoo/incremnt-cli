import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { contractVersion } from '../src/contract.js';
import { runCli } from '../src/lib.js';
import { capture, testEnvironment } from './helpers.js';

// Runs the CLI against a fake service and records what it asked for.
async function service(t, reply = () => ({})) {
  const requests = [];
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const url = new URL(request.url, 'http://service');
    const seen = { method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams), token: request.headers.authorization, body: body ? JSON.parse(body) : null };
    requests.push(seen);
    const payload = url.pathname === '/cli/contract' ? { contractVersion, capabilities: {} } : reply(seen);
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(payload));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { requests, env: { INCREMNT_AGENT_TOKEN: 'agt_test', INCREMNT_BASE_URL: `http://127.0.0.1:${server.address().port}` } };
}

async function run(t, env, ...argv) {
  testEnvironment(t, env);
  const stdout = capture();
  const stderr = capture();
  const code = await runCli(argv, stdout, stderr);
  const text = stdout.text();
  return { code, json: text ? JSON.parse(text) : null, stderr: stderr.text() };
}

test('sessions list passes its limit to the service and prints the reply', async (t) => {
  const { requests, env } = await service(t, () => [{ sessionId: 's2' }]);
  const { code, json, stderr } = await run(t, env, 'sessions', 'list', '--limit', '1');
  assert.equal(code, 0, stderr);
  assert.deepEqual(json, [{ sessionId: 's2' }]);
  const read = requests.at(-1);
  assert.equal(read.query.limit, '1');
  assert.equal(read.token, 'Bearer agt_test');
});

test('sessions show projects --fields from the reply', async (t) => {
  const { env } = await service(t, () => ({ sessionId: 's1', exerciseCount: 2, volume: 9 }));
  const { code, json, stderr } = await run(t, env, 'sessions', 'show', '--id', 's1', '--fields', 'sessionId,exerciseCount');
  assert.equal(code, 0, stderr);
  assert.deepEqual(json, { sessionId: 's1', exerciseCount: 2 });
});

test('health history checks metrics and dates before asking the service', async (t) => {
  const { requests, env } = await service(t);
  const good = await run(t, env, 'health', 'history', '--metrics', 'steps,hrv', '--since', '2026-12-01');
  assert.equal(good.code, 0, good.stderr);
  assert.equal(requests.at(-1).path, '/cli/coach-tools/get_health_history');
  assert.deepEqual(requests.at(-1).body, { metrics: ['steps', 'hrv'], since: '2026-12-01', until: null });
  const posts = () => requests.filter((request) => request.method === 'POST').length;
  for (const args of [['--metrics', 'mood'], ['--since', '2026-02-30'], ['--since', '2026-12-02', '--until', '2026-12-01']]) {
    const bad = await run(t, env, 'health', 'history', ...args);
    assert.equal(bad.code, 1, args.join(' '));
    assert.equal(posts(), 1);
  }
});

test('sessions show rejects an id with path characters before any read', async (t) => {
  const { requests, env } = await service(t);
  const { code, json } = await run(t, env, 'sessions', 'show', '--id', '../s1', '--json');
  assert.equal(code, 1);
  assert.equal(json.code, 'INVALID_OPTION');
  assert.equal(requests.some((request) => request.path !== '/cli/contract'), false);
});

test('an unknown option is refused with the command name', async (t) => {
  const { code, json } = await run(t, {}, 'sessions', 'list', '--bogus', '--json');
  assert.equal(code, 1);
  assert.deepEqual(json, { error: 'Unknown option --bogus for sessions list. Run incremnt sessions list --help.', code: 'UNKNOWN_OPTION', option: 'bogus' });
});

test('a read without a session tells the caller to sign in', async (t) => {
  const { code, json } = await run(t, {}, 'sessions', 'list', '--json');
  assert.equal(code, 1);
  assert.deepEqual(json, { error: 'Not signed in. Run incremnt login.', code: 'NOT_SIGNED_IN', reauthCommand: 'incremnt login' });
});

test('snapshot files are refused, never silently replaced by the signed-in account', async (t) => {
  const { requests, env } = await service(t);
  const cases = [
    [{}, ['sessions', 'list', '--input', 'training.json']],
    [{ INCREMNT_SNAPSHOT: 'training.json' }, ['sessions', 'list']],
    [{}, ['login', '--snapshot', 'training.json']]
  ];
  for (const [extra, args] of cases) {
    const { code, stderr } = await run(t, { ...env, ...extra }, ...args);
    assert.equal(code, 1);
    assert.match(stderr, /no longer reads snapshot files/);
  }
  assert.deepEqual(requests, []);
});

test('status works without a sign-in', async (t) => {
  const { code, json, stderr } = await run(t, {}, 'status');
  assert.equal(code, 0, stderr);
  assert.equal(json.auth.loggedIn, false);
});
