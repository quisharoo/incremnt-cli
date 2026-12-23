import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { claudeDesktopConfigPath, stableMcpCommand } from '../src/mcp-install.js';

// Lays out a fake fnm install: a node version, and a per-shell multishell
// symlink to it, which is what `which incremnt-mcp` returns inside an fnm shell.
function fakeFnm(t, { defaultAlias }) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'incremnt-mcp-install-')));
  t.after(() => rmSync(home, { force: true, recursive: true }));
  const fnmDir = join(home, '.local', 'share', 'fnm');
  const installation = join(fnmDir, 'node-versions', 'v24.1.0', 'installation');
  mkdirSync(join(installation, 'bin'), { recursive: true });
  for (const bin of ['node', 'incremnt-mcp']) {
    writeFileSync(join(installation, 'bin', bin), '#!/bin/sh\n');
    chmodSync(join(installation, 'bin', bin), 0o755);
  }
  if (defaultAlias) {
    mkdirSync(join(fnmDir, 'aliases'), { recursive: true });
    symlinkSync(installation, join(fnmDir, 'aliases', 'default'));
  }
  const multishell = join(home, '.local', 'state', 'fnm_multishells', '12345_1765000000000');
  mkdirSync(join(home, '.local', 'state', 'fnm_multishells'), { recursive: true });
  symlinkSync(installation, multishell);
  return { home, fnmDir, installation, multishellBin: join(multishell, 'bin') };
}

test('an fnm per-shell path is registered through the default alias', (t) => {
  const { home, fnmDir, multishellBin } = fakeFnm(t, { defaultAlias: true });
  const aliasBin = join(fnmDir, 'aliases', 'default', 'bin');
  assert.deepEqual(stableMcpCommand(join(multishellBin, 'incremnt-mcp'), { env: {}, homeDir: home }), {
    command: join(aliasBin, 'node'),
    args: [join(aliasBin, 'incremnt-mcp')]
  });
});

test('without a default alias the fnm path is pinned to its node version', (t) => {
  const { home, installation, multishellBin } = fakeFnm(t, { defaultAlias: false });
  assert.deepEqual(stableMcpCommand(join(multishellBin, 'incremnt-mcp'), { env: {}, homeDir: home }), {
    command: join(installation, 'bin', 'node'),
    args: [join(installation, 'bin', 'incremnt-mcp')]
  });
});

test('a normal global bin is registered as is', () => {
  assert.deepEqual(stableMcpCommand('/opt/homebrew/bin/incremnt-mcp', { env: {}, homeDir: '/nonexistent' }), {
    command: '/opt/homebrew/bin/incremnt-mcp'
  });
});

test('mcp install from an fnm shell writes no per-shell path and keeps other config', (t) => {
  const { home, fnmDir, multishellBin } = fakeFnm(t, { defaultAlias: true });
  const aliasBin = join(fnmDir, 'aliases', 'default', 'bin');
  const expected = { command: join(aliasBin, 'node'), args: [join(aliasBin, 'incremnt-mcp')] };

  writeFileSync(join(home, '.claude.json'), JSON.stringify({ theme: 'dark', mcpServers: { other: { command: 'other' } } }));
  mkdirSync(join(home, '.codex'));
  const staleCodex = [
    'model = "o4"',
    '',
    '[mcp_servers.incremnt]',
    'command = "/home/x/.local/state/fnm_multishells/999_1/bin/incremnt-mcp"',
    '',
    '[mcp_servers.other]',
    'command = "other"',
    ''
  ].join('\n');
  writeFileSync(join(home, '.codex', 'config.toml'), staleCodex);

  const config = mkdtempSync(join(tmpdir(), 'incremnt-mcp-config-'));
  t.after(() => rmSync(config, { force: true, recursive: true }));
  const script = fileURLToPath(new URL('../src/index.js', import.meta.url));
  const output = execFileSync(process.execPath, [script, 'mcp', 'install'], {
    encoding: 'utf8',
    timeout: 5000,
    env: {
      HOME: home,
      PATH: `${multishellBin}:/usr/bin:/bin`,
      FNM_MULTISHELL_PATH: join(multishellBin, '..'),
      INCREMNT_CONFIG_DIR: config,
      INCREMNT_AGENT_TOKEN: ''
    }
  });
  assert.doesNotMatch(output, /fnm_multishells/);

  const desktop = JSON.parse(readFileSync(claudeDesktopConfigPath({ homeDir: home }), 'utf8'));
  assert.deepEqual(desktop.mcpServers.incremnt, expected);

  const claude = JSON.parse(readFileSync(join(home, '.claude.json'), 'utf8'));
  assert.equal(claude.theme, 'dark');
  assert.deepEqual(claude.mcpServers.other, { command: 'other' });
  assert.deepEqual(claude.mcpServers.incremnt, { type: 'stdio', ...expected });

  const codex = readFileSync(join(home, '.codex', 'config.toml'), 'utf8');
  assert.equal(codex, [
    'model = "o4"',
    '',
    '[mcp_servers.incremnt]',
    `command = ${JSON.stringify(expected.command)}`,
    `args = [${JSON.stringify(expected.args[0])}]`,
    '',
    '[mcp_servers.other]',
    'command = "other"',
    ''
  ].join('\n'));
});

// Runs the real command against a throwaway home and returns what it left behind.
function runInstall(t, { claude, desktop }) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'incremnt-mcp-install-')));
  t.after(() => rmSync(home, { force: true, recursive: true }));
  const files = {
    claude: join(home, '.claude.json'),
    desktop: claudeDesktopConfigPath({ homeDir: home }),
    codex: join(home, '.codex', 'config.toml')
  };
  for (const [name, text] of Object.entries({ claude, desktop })) {
    if (text === undefined) continue;
    mkdirSync(dirname(files[name]), { recursive: true });
    writeFileSync(files[name], text);
  }
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('../src/index.js', import.meta.url)), 'mcp', 'install'], {
    encoding: 'utf8',
    timeout: 5000,
    env: { HOME: home, PATH: '/usr/bin:/bin', INCREMNT_CONFIG_DIR: join(home, 'config'), INCREMNT_AGENT_TOKEN: '' }
  });
  const read = (name) => (existsSync(files[name]) ? readFileSync(files[name], 'utf8') : null);
  return { ...result, files, read };
}

const existing = '"projects": {"/work/a": {}}, "mcpServers": {"other": {"command": "secret-tool"}}';
for (const [name, text] of [
  ['a trailing comma', `{${existing},}`],
  ['a comment', `{// note\n${existing}}`],
  ['a cut-off file', `{${existing}`],
  ['a list instead of settings', '[1, 2]'],
  ['a list of servers', '{"mcpServers": [{"name": "other"}]}']
]) {
  for (const target of ['claude', 'desktop']) {
    test(`mcp install leaves every config alone when the ${target} config has ${name}`, (t) => {
      const result = runInstall(t, { claude: '{"theme":"dark"}', desktop: '{"theme":"dark"}', [target]: text });
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes(result.files[target]), result.stderr);
      assert.match(result.stderr, /Nothing was changed/);
      assert.doesNotMatch(result.stderr, /secret-tool/);
      assert.equal(result.read(target), text);
      assert.equal(result.read(target === 'claude' ? 'desktop' : 'claude'), '{"theme":"dark"}');
      assert.equal(result.read('codex'), null);
    });
  }
}

test('mcp install still sets up missing and empty configs', (t) => {
  const result = runInstall(t, { claude: '\n' });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(JSON.parse(result.read('claude')).mcpServers.incremnt);
  assert.ok(JSON.parse(result.read('desktop')).mcpServers.incremnt);
  assert.match(result.read('codex'), /\[mcp_servers\.incremnt\]/);
});

test('mcp install refuses a config path it cannot read', (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'incremnt-mcp-install-')));
  t.after(() => rmSync(home, { force: true, recursive: true }));
  mkdirSync(join(home, '.claude.json'));
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('../src/index.js', import.meta.url)), 'mcp', 'install'], {
    encoding: 'utf8',
    timeout: 5000,
    env: { HOME: home, PATH: '/usr/bin:/bin', INCREMNT_CONFIG_DIR: join(home, 'config'), INCREMNT_AGENT_TOKEN: '' }
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Could not read .*\.claude\.json/);
  assert.equal(existsSync(join(home, '.config')), false);
});
