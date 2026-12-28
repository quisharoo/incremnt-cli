import { createRemoteTransport } from './remote.js';
import { contractVersion } from './contract.js';
import { isSessionExpired } from './state.js';
import { fetchRemoteContract, refreshRemoteContractMetadata, refreshRemoteSession } from './auth.js';
import { resolveConfiguredBaseUrl } from './service-url.js';

export const SNAPSHOTS_REMOVED = 'This version no longer reads snapshot files. Remove --input, --snapshot and INCREMNT_SNAPSHOT, then run incremnt login.';

function signedOutTransport() {
  const refuse = async () => {
    const error = new Error('Not signed in. Run incremnt login.');
    error.code = 'NOT_SIGNED_IN';
    throw error;
  };
  return {
    kind: 'signed-out',
    executeReadCommand: refuse,
    executeCoachReadTool: refuse,
    planAskInteraction: refuse,
    async executeWriteCommand() {
      const error = new Error('Write commands require a remote session. Run incremnt login first.');
      error.code = 'WRITE_REQUIRES_REMOTE';
      throw error;
    }
  };
}

export async function createTransport(options, sessionState) {
  if (options.input || process.env.INCREMNT_SNAPSHOT || process.env.ONEMORE_SNAPSHOT || sessionState.session?.transport?.fixturePath) {
    const error = new Error(SNAPSHOTS_REMOVED);
    error.code = 'SNAPSHOTS_REMOVED';
    throw error;
  }

  const envAgentToken = String(process.env.INCREMNT_AGENT_TOKEN ?? '').trim();
  if (envAgentToken) {
    const baseUrl = resolveConfiguredBaseUrl(options, sessionState.session);
    if (baseUrl) {
      return {
        ...createRemoteTransport({
          exists: false,
          path: sessionState.path,
          session: {
            version: 1,
            mode: 'remote',
            account: null,
            auth: {
              accessToken: envAgentToken,
              refreshToken: null,
              expiresAt: null,
              type: 'agent-token',
              source: 'env',
              access: null
            },
            transport: {
              baseUrl,
              contractVersion: null,
              capabilities: null,
              uncheckedContract: true
            }
          }
        }, {
          credentialSource: 'env',
          resolveContract: () => fetchRemoteContract(baseUrl, envAgentToken)
        }),
        expired: false
      };
    }
  }

  if (sessionState.session) {
    let session = sessionState.session;
    let expired = isSessionExpired(session);
    const isAgentToken = session.auth?.type === 'agent-token';
    const baseUrl = session.transport?.baseUrl;

    if (expired && !isAgentToken && baseUrl && session.auth?.accessToken) {
      try {
        const refreshed = await refreshRemoteSession(baseUrl, session.auth.accessToken, session);
        session = refreshed.session;
        expired = false;
      } catch (error) {
        if (error?.code === 'SESSION_EXPIRED') {
          expired = true;
        } else {
          throw error;
        }
      }
    }

    if (!options['dry-run'] && !expired && baseUrl && session.auth?.accessToken && Number(session.transport?.contractVersion) !== contractVersion) {
      const refreshed = await refreshRemoteContractMetadata(baseUrl, session.auth.accessToken, session);
      session = refreshed.session;
    }

    return {
      ...createRemoteTransport({
        ...sessionState,
        session
      }, {
        expired,
        credentialSource: session.auth?.source ?? 'session'
      }),
      expired
    };
  }

  return signedOutTransport();
}
