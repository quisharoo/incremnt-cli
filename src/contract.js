import { createRequire } from 'node:module';

// The service owns these definitions. public-service.json is an exact copy of the file
// onemore generates; change them there, never here. test/public-service.test.js checks it.
const { definitions } = createRequire(import.meta.url)('./public-service.json');

export const {
  contractVersion, commandSchema, writeCommandSchema, agentCommandSchema, programDraftSchema,
  writePayloadSchemas, accessModel, subscriptionAccessModel, readTools, askCapabilities
} = definitions;

export const proposalSchema = programDraftSchema;
export const writeCommands = new Set(writeCommandSchema.map((c) => c.id));

export const askQuestionMaxLength = writeCommandSchema
  .find((command) => command.id === 'ask').options.find((option) => option.name === 'question').maxLength;

export const capabilities = {
  readOnly: false,
  localSnapshots: false,
  remoteReads: true,
  remoteWrites: true,
  remoteAuthShell: true,
  remoteBootstrap: true,
  agentTokens: true,
  cliSessionRefresh: true,
  subscriptionStatus: true,
  subscriptionEntitlement: 'pro'
};

// Commands that run locally (no data read or write). `--help` and the
// `incremnt contract` JSON both render from this list, so a command added here
// is discoverable everywhere at once. `section` picks the help heading.
export const localCommandSchema = [
  { command: 'login', usage: 'login', section: 'auth', description: 'Sign in (opens browser)' },
  { command: 'login', usage: 'login --no-browser', section: 'auth', description: 'Sign in over SSH/Termius/headless' },
  { command: 'login', usage: 'login --base-url <base-url>', section: 'auth', description: 'Sign in to a specific server' },
  { command: 'login', usage: 'login --base-url <base-url> --token <token>', section: 'auth', description: 'Sign in with token' },
  { command: 'login', usage: 'login --base-url <base-url> --email <email>', section: 'auth', description: 'Sign in with email' },
  { command: 'login', usage: 'login --agent-token <token>', section: 'auth', description: 'Store an agent token as the session' },
  { command: 'login', usage: 'login --session-file <session-file>', section: 'auth', description: 'Import session file' },
  { command: 'logout', usage: 'logout', section: 'auth', description: 'Clear session' },
  { command: 'mcp install', usage: 'mcp install', section: 'other', description: 'Register incremnt-mcp with Claude Desktop, Claude Code and Codex CLI' },
  { command: 'browse', usage: 'browse', section: 'other', description: 'Interactive Ink browser' },
  { command: 'tui', usage: 'tui', section: 'other', description: 'Alias for browse' },
  { command: 'status', usage: 'status', section: 'other', description: 'Connection & auth info' },
  { command: 'contract', usage: 'contract', section: 'other', description: 'API contract info' }
];

export const officialCommands = [
  ...commandSchema.map((c) => c.usage ?? c.command),
  ...writeCommandSchema.map((c) => c.usage ?? c.command),
  ...localCommandSchema.map((c) => c.usage),
  // Short agent usages kept for contract consumers; full usages are in agentSchema.
  'agents create --name <name>',
  'agents create --name <name> --access <read|write>',
  'agents list',
  'agents revoke --id <agent-token-id>'
];

export const readCommands = new Set(commandSchema.map((c) => c.id));
