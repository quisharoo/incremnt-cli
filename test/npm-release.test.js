import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('release only changed packages and reuse the published version on retry', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'incremnt-release-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  function commit(file) {
    writeFileSync(join(cwd, file), 'fixture');
    git('add', file);
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', file);
    return git('rev-parse', 'HEAD');
  }
  const script = fileURLToPath(new URL('../.github/npm-release-plan.sh', import.meta.url));
  const plan = (gitHead) => execFileSync('bash', [script], {
    cwd, encoding: 'utf8', input: JSON.stringify({ gitHead, version: '0.9.9' }), stdio: 'pipe'
  }).trim();

  git('init', '-q');
  const published = commit('package.json');
  assert.equal(plan(published), 'version=0.9.9');
  commit('test.js');
  assert.equal(plan(published), '');
  const next = commit('README.md');
  assert.equal(plan(published), 'version=0.9.10\npublish=true');
  assert.equal(plan(next), 'version=0.9.9');
  assert.throws(() => plan(''));
});
