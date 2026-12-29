import { z } from 'zod';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { commandSchema, readTools, writeCommandSchema } from '../src/contract.js';
import { createMcpServer } from '../src/mcp.js';

// Goes through a real MCP client: the library validates input before our
// handlers run, so calling a handler directly does not test what agents get.
async function connect(t) {
  const reached = [];
  const received = [];
  const record = (name) => async () => { reached.push(name); return { ok: true }; };
  const server = createMcpServer({
    readSessionStateFn: async () => ({
      session: {
        auth: { accessToken: 'token', expiresAt: '2999-01-01T00:00:00Z' },
        transport: { baseUrl: 'http://127.0.0.1:9' }
      }
    }),
    createTransportFn: async () => ({
      expired: false,
      executeReadCommand: async (id) => record(id)(),
      executeWriteCommand: async (id) => record(id)(),
      executeCoachReadTool: async (name, args) => { received.push(args); return record(name)(); },
      planAskInteraction: record('plan_ask_interaction')
    })
  });
  const client = new Client({ name: 'test', version: '1.0.0' });
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  t.after(() => client.close());
  return { client, reached, received };
}

const commands = new Map([...commandSchema, ...writeCommandSchema].map((command) => [command.id, command]));

function requiredArguments(tool) {
  return Object.fromEntries((tool.inputSchema.required ?? []).map((name) => {
    const property = tool.inputSchema.properties[name];
    const allowed = property.enum ?? commands.get(tool.name)?.options.find((option) => option.name === name)?.enum;
    if (allowed) return [name, allowed[0]];
    if (property.type === 'array') return [name, []];
    if (property.type === 'object') return [name, {}];
    if (property.type === 'boolean') return [name, true];
    if (property.type === 'number' || property.type === 'integer') return [name, property.minimum ?? 1];
    return [name, 'abc'];
  }));
}

test('every MCP tool refuses an unknown field before reaching the backend', async (t) => {
  const { client, reached, received } = await connect(t);
  const { tools } = await client.listTools();
  assert.ok(tools.length > 0);
  for (const tool of tools) {
    const args = requiredArguments(tool);
    assert.equal(tool.inputSchema.additionalProperties, false, `${tool.name} does not advertise that it refuses unknown fields`);

    reached.length = 0;
    const refused = await client.callTool({ name: tool.name, arguments: { ...args, dryRun: true } });
    assert.equal(refused.isError, true, `${tool.name} accepted dryRun`);
    assert.match(refused.content[0].text, /dryRun/, `${tool.name} does not name the unknown field`);
    assert.deepEqual(reached, [], `${tool.name} reached the backend`);

    // The same call without the unknown field works, so nothing else refused it.
    const accepted = await client.callTool({ name: tool.name, arguments: args });
    assert.notEqual(accepted.isError, true, `${tool.name}: ${accepted.content[0].text}`);
    assert.deepEqual(reached, [tool.name]);
    if (readTools.some(read => read.name === tool.name)) assert.deepEqual(received.at(-1), args, tool.name);
  }
});

test('MCP refuses dry-run on a tool that cannot preview, and previews on one that can', async (t) => {
  const { client, reached } = await connect(t);
  const unsupported = await client.callTool({ name: 'program-share-list', arguments: { 'program-id': 'prog_1', 'dry-run': true } });
  assert.equal(unsupported.isError, true);
  assert.match(unsupported.content[0].text, /dry-run/);

  const preview = await client.callTool({ name: 'program-share-revoke', arguments: { 'share-id': 'share_1', 'dry-run': true } });
  assert.notEqual(preview.isError, true, preview.content[0].text);
  assert.equal(JSON.parse(preview.content[0].text).dryRun, true);
  assert.deepEqual(reached, []);
});

test('MCP refuses an unknown field inside a nested object', async (t) => {
  const { client, reached } = await connect(t);
  const result = await client.callTool({
    name: 'get_exercise_history',
    arguments: { exercises: [{ canonical: 'Bench Press', displayname: 'Bench' }] }
  });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /displayname/);
  assert.deepEqual(reached, []);
});

test('MCP passes a completed-week review through', async (t) => {
  const { client, received } = await connect(t);
  const { tools } = await client.listTools();
  const weekly = tools.find(tool => tool.name === 'get_weekly_volume');
  assert.deepEqual(Object.keys(weekly.inputSchema.properties), ['today', 'weekEvidence', 'reviewWeeks', 'reviewWeekEnding', 'timezoneId']);
  for (const args of [{ reviewWeekEnding: '2026-12-27', weekEvidence: [
    { weekEnding: '2026-12-27', targetSessions: 2, agreement: 'return_week', capture: 'incomplete' }
  ] }, { reviewWeeks: 9, reviewWeekEnding: '2026-12-27', timezoneId: 'Europe/Dublin' }, { reviewWeekEnding: '2026-12-06', timezoneId: 'Europe/Dublin' }, { today: '2026-12-07' }]) {
    const result = await client.callTool({ name: 'get_weekly_volume', arguments: args });
    assert.notEqual(result.isError, true, result.content[0].text);
    assert.deepEqual(received.at(-1), args);
  }
});

// Zod emits anyOf for a union. It is equivalent to oneOf only when each
// alternative has a distinct, disjoint JSON type (exercise name or object).
function wireSchema(schema) {
  return JSON.parse(JSON.stringify(schema, (_key, value) => {
    if (value?.format === 'date' && !value.pattern) return { ...value, pattern: z.toJSONSchema(z.iso.date()).pattern };
    if (!value?.oneOf) return value;
    const { oneOf, ...rest } = value;
    assert.deepEqual(oneOf.map(branch => branch.type).sort(), ['object', 'string']);
    return { ...rest, anyOf: oneOf };
  }));
}

test('CLI MCP exposes exactly the classified commands and shared reads with their input contract', async t => {
  const { client, reached } = await connect(t);
  const { tools } = await client.listTools();
  const expected = [...commands.values()].filter(c => c.mcp !== false).map(c => c.id);
  // Interaction planning is local Ask orchestration, never a hosted training read.
  expected.push('plan_ask_interaction', ...readTools.map(tool => tool.name));
  assert.deepEqual(tools.map(tool => tool.name).sort(), expected.sort(),
    'Classify new tools in the service contract or justify a local-only exception.');
  for (const { name, inputSchema } of tools) {
    const command = commands.get(name);
    if (!command) continue;
    const types = Object.fromEntries(command.options.map(option => [option.name, option.type]));
    if (command.supportsFields) types.fields = 'string';
    if (command.dryRun) types['dry-run'] = 'boolean';
    assert.deepEqual(Object.fromEntries(Object.entries(inputSchema.properties).map(([key, field]) => [key, field.type])), types, name);
    assert.deepEqual(new Set(inputSchema.required), new Set(command.options.filter(o => o.required).map(o => o.name)), name);
  }
  for (const { name, inputSchema } of readTools) {
    const actual = { ...tools.find(tool => tool.name === name).inputSchema };
    delete actual.$schema;
    assert.deepEqual(actual, wireSchema(inputSchema), name + ': preserve the shared constraints in mcp-schema.js');
  }
  for (const args of [{ today: '2026-02-30' }, { weekEvidence: Array(13).fill({ weekEnding: '2026-12-27' }) }]) {
    assert.equal((await client.callTool({ name: 'get_weekly_volume', arguments: args })).isError, true);
  }
  assert.deepEqual(reached, []);
});
