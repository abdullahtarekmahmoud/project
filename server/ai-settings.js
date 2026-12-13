/**
 * AI Settings — multi-provider catalog + per-client key storage (server-side only).
 */

export const AI_PROVIDER_CATALOG = [
  {
    id: 'gemini',
    name: 'Gemini',
    models: [
      { id: 'gemini-4-neon', label: 'gemini-4-neon' },
      { id: 'gemini-3.8-flash', label: 'gemini-3.8-flash' },
      { id: 'gemini-2.0-flash', label: 'gemini-2.0-flash' }
    ]
  },
  {
    id: 'openai',
    name: 'ChatGPT / OpenAI',
    models: [
      { id: 'gpt-4o', label: 'gpt-4o' },
      { id: 'gpt-4o-mini', label: 'gpt-4o-mini' },
      { id: 'gpt-4-turbo', label: 'gpt-4-turbo' }
    ]
  },
  {
    id: 'grok',
    name: 'Grok (xAI)',
    models: [
      { id: 'grok-3', label: 'grok-3' },
      { id: 'grok-3-mini', label: 'grok-3-mini' },
      { id: 'grok-2', label: 'grok-2' }
    ]
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    models: [
      { id: 'claude-sonnet-4', label: 'claude-sonnet-4' },
      { id: 'claude-3-5-sonnet-latest', label: 'claude-3-5-sonnet-latest' },
      { id: 'claude-3-haiku', label: 'claude-3-haiku' }
    ]
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    models: [
      { id: 'deepseek-chat', label: 'deepseek-chat' },
      { id: 'deepseek-reasoner', label: 'deepseek-reasoner' }
    ]
  }
];

const aiSettingsByClient = new Map();

function maskApiKey(key) {
  if (typeof key !== 'string' || !key.trim()) return null;
  const t = key.trim();
  if (t.length <= 8) return '••••';
  return `${t.slice(0, 3)}••••${t.slice(-4)}`;
}

function getDefaultAiSettings() {
  return {
    activeProvider: null,
    providers: AI_PROVIDER_CATALOG.map((p) => ({
      id: p.id,
      name: p.name,
      models: p.models,
      model: p.models[0].id,
      apiKey: '',
      activated: false
    }))
  };
}

export function getAiSettingsForClient(clientKey) {
  if (!aiSettingsByClient.has(clientKey)) {
    aiSettingsByClient.set(clientKey, getDefaultAiSettings());
  }
  return aiSettingsByClient.get(clientKey);
}

export function serializeAiSettings(state) {
  return {
    activeProvider: state.activeProvider,
    providers: state.providers.map((p) => ({
      id: p.id,
      name: p.name,
      models: p.models,
      model: p.model,
      hasKey: Boolean(p.apiKey && p.apiKey.trim()),
      keyPreview: maskApiKey(p.apiKey),
      activated: Boolean(p.activated && state.activeProvider === p.id)
    }))
  };
}

/**
 * Handle GET/POST /api/ai-settings.
 * Returns true if handled.
 */
export async function handleAiSettingsRoutes({
  req,
  res,
  method,
  lowerPathname,
  sendJson,
  readJsonBody,
  resolveAuditClientId,
  url
}) {
  if (method === 'GET' && lowerPathname === '/api/ai-settings') {
    const clientKey = resolveAuditClientId(req, url);
    const state = getAiSettingsForClient(clientKey);
    sendJson(res, 200, serializeAiSettings(state));
    return true;
  }

  if (method === 'POST' && lowerPathname === '/api/ai-settings') {
    try {
      const body = await readJsonBody(req);
      const providerId = typeof body?.providerId === 'string' ? body.providerId.trim() : '';
      const catalog = AI_PROVIDER_CATALOG.find((p) => p.id === providerId);
      if (!catalog) {
        sendJson(res, 400, {
          error: { code: 'invalid_provider', message: 'Unknown AI provider.' }
        });
        return true;
      }

      const clientKey = resolveAuditClientId(req, url);
      const state = getAiSettingsForClient(clientKey);
      const entry = state.providers.find((p) => p.id === providerId);
      if (!entry) {
        sendJson(res, 400, {
          error: { code: 'invalid_provider', message: 'Unknown AI provider.' }
        });
        return true;
      }

      const requestedModel = typeof body?.model === 'string' ? body.model.trim() : '';
      if (requestedModel) {
        const allowed = catalog.models.some((m) => m.id === requestedModel);
        if (!allowed) {
          sendJson(res, 400, {
            error: { code: 'invalid_model', message: 'Model not allowed for this provider.' }
          });
          return true;
        }
        entry.model = requestedModel;
      }

      if (typeof body?.apiKey === 'string' && body.apiKey.trim()) {
        entry.apiKey = body.apiKey.trim();
      }

      const shouldActivate = body?.activate !== false;
      if (shouldActivate) {
        if (!entry.apiKey || !entry.apiKey.trim()) {
          sendJson(res, 400, {
            error: {
              code: 'missing_api_key',
              message: 'Enter an API key before activating this provider.'
            }
          });
          return true;
        }
        for (const p of state.providers) {
          p.activated = p.id === providerId;
        }
        state.activeProvider = providerId;
      }

      aiSettingsByClient.set(clientKey, state);
      sendJson(res, 200, serializeAiSettings(state));
      return true;
    } catch (err) {
      sendJson(res, 400, {
        error: {
          code: 'bad_request',
          message: err instanceof Error ? err.message : 'Invalid request body'
        }
      });
      return true;
    }
  }

  return false;
}
