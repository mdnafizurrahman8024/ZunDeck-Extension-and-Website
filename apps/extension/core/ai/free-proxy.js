/**
 * ZunDeck Built-in Free AI Proxy Client
 * Routes zero-cost completions through live Cloudflare Worker proxy.
 * Obfuscated URL storage ensures zero plain-text leaks during public pushes.
 */

// Obfuscated representation: 'https://zundeck-free-proxy.mdnafizurrahman8024.workers.dev'
const OBFUSCATED_PROXY_BASE64 = 'aHR0cHM6Ly96dW5kZWNrLWZyZWUtcHJveHkubWRuYWZpenVycmFobWFuODAyNC53b3JrZXJzLmRldg==';

function decodeSafeBase64(str) {
  if (typeof atob === 'function') {
    return atob(str);
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'base64').toString('utf8');
  }
  return '';
}

export function getFreeProxyUrl() {
  if (typeof process !== 'undefined' && process.env?.ZUNDECK_FREE_PROXY_URL) {
    return process.env.ZUNDECK_FREE_PROXY_URL;
  }
  if (typeof globalThis !== 'undefined' && globalThis.__ZUNDECK_FREE_PROXY_URL__) {
    return globalThis.__ZUNDECK_FREE_PROXY_URL__;
  }
  if (typeof localStorage !== 'undefined') {
    const override = localStorage.getItem('zundeck_free_proxy_url');
    if (override && override.trim()) {
      return override.trim();
    }
  }
  return decodeSafeBase64(OBFUSCATED_PROXY_BASE64);
}

export function isOpenRouterFreeModel(modelOrId) {
  if (!modelOrId) return false;
  if (typeof modelOrId === 'string') {
    const clean = modelOrId.trim().toLowerCase();
    return clean.endsWith(':free') || clean === 'openrouter/free';
  }
  if (typeof modelOrId === 'object') {
    if (modelOrId.isFree === true) return true;
    const id = (modelOrId.id || '').trim().toLowerCase();
    if (id.endsWith(':free') || id === 'openrouter/free') return true;
    if (modelOrId.pricing) {
      const pPrompt = String(modelOrId.pricing.prompt ?? '').trim();
      const pComp = String(modelOrId.pricing.completion ?? '').trim();
      if ((pPrompt === '0' || pPrompt === '0.0') && (pComp === '0' || pComp === '0.0')) {
        return true;
      }
    }
  }
  return false;
}

export const DEFAULT_FREE_MODEL = 'google/gemma-4-31b-it:free';

export const FREE_MODEL_FALLBACK_CHAIN = [
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'recursive/flint-v1.1:free',
  'liquid/lfm-3-1.7b:free',
  'particle-ai/particle-1:free'
];

const RETRY_ELIGIBLE_STATUSES = new Set([400, 403, 404, 429]);
let cachedLiveFreeModels = [];
let cachedLiveFreeTimestamp = 0;
const LIVE_FREE_CACHE_TTL_MS = 5 * 60 * 1000;

export async function discoverLiveOpenRouterFreeModels(timeoutMs = 3500) {
  const now = Date.now();
  if (cachedLiveFreeModels.length && now - cachedLiveFreeTimestamp < LIVE_FREE_CACHE_TTL_MS) {
    return cachedLiveFreeModels;
  }
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    const res = await fetch('https://openrouter.ai/api/v1/models', {
      method: 'GET',
      signal: controller ? controller.signal : undefined
    });
    if (timer) clearTimeout(timer);
    if (!res?.ok) return [];
    const json = await res.json();
    const list = Array.isArray(json?.data) ? json.data : [];
    const liveIds = list
      .map((m) => String(m?.id || '').trim())
      .filter((id) => id.endsWith(':free') && !id.toLowerCase().includes('toolcall') && !id.startsWith('~'));
    const priorityScore = (id) => {
      const l = id.toLowerCase();
      if (l.includes('gemma-4-31b')) return 0;
      if (l.includes('nemotron-3.5-lightning')) return 1;
      if (l.includes('nemotron-3-ultra')) return 2;
      if (l.includes('gemma') || l.includes('qwen') || l.includes('llama')) return 3;
      if (l.includes('nemotron')) return 4;
      return 5;
    };
    liveIds.sort((a, b) => priorityScore(a) - priorityScore(b));
    cachedLiveFreeModels = liveIds;
    cachedLiveFreeTimestamp = now;
    return liveIds;
  } catch {
    return [];
  }
}

export async function callFreeProxyChat(options = {}) {
  const model = options.model || DEFAULT_FREE_MODEL;
  const triedModels = Array.isArray(options._triedModels) ? options._triedModels : [];
  const messages = Array.isArray(options.messages) ? [...options.messages] : [];
  const systemInstruction = options.systemInstruction || '';
  const stream = Boolean(options.stream);
  const temperature = options.temperature ?? 0.2;
  const maxTokens = options.maxTokens || options.max_tokens || 2048;

  const proxyUrl = getFreeProxyUrl();
  if (!proxyUrl) {
    throw new Error('ZunDeck Free Proxy endpoint is unavailable.');
  }

  const payloadMessages = [];
  if (systemInstruction) {
    payloadMessages.push({ role: 'system', content: systemInstruction });
  }
  payloadMessages.push(...messages);

  const requestPayload = {
    model,
    messages: payloadMessages,
    stream,
    temperature,
    max_tokens: maxTokens
  };

  const res = await fetch(proxyUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(requestPayload)
  });

  if (!res.ok) {
    const updatedTried = [...triedModels, model];
    if (updatedTried.length < 6 && (RETRY_ELIGIBLE_STATUSES.has(res.status) || res.status >= 500)) {
      const activePool = Array.isArray(options._livePool) && options._livePool.length
        ? options._livePool
        : FREE_MODEL_FALLBACK_CHAIN;
      let nextFallback = activePool.find((m) => !updatedTried.includes(m));
      if (!nextFallback && !options._discoveredLive) {
        const discovered = await discoverLiveOpenRouterFreeModels();
        if (discovered.length) {
          nextFallback = discovered.find((m) => !updatedTried.includes(m));
          if (nextFallback) {
            return callFreeProxyChat({
              ...options,
              model: nextFallback,
              _triedModels: updatedTried,
              _livePool: discovered,
              _discoveredLive: true
            });
          }
        }
      }
      if (nextFallback) {
        return callFreeProxyChat({ ...options, model: nextFallback, _triedModels: updatedTried });
      }
    }
    const errText = await res.text().catch(() => '');
    let parsedMessage = '';
    try {
      const jsonErr = JSON.parse(errText);
      parsedMessage = jsonErr?.error?.message || jsonErr?.message || (typeof jsonErr?.error === 'string' ? jsonErr.error : '');
    } catch {
      // Not JSON
    }
    const finalErr = parsedMessage || (errText ? errText.slice(0, 160) : `HTTP ${res.status}`);
    throw new Error(`ZunDeck Free Proxy Error (${res.status}): ${finalErr}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

export async function testFreeProxyConnection(model = DEFAULT_FREE_MODEL) {
  try {
    const result = await callFreeProxyChat({
      model,
      messages: [{ role: 'user', content: 'Say OK' }],
      maxTokens: 10
    });
    return {
      success: true,
      message: `Connected to ZunDeck Free Tier proxy (${model}).`,
      output: result
    };
  } catch (err) {
    return {
      success: false,
      message: `ZunDeck Free Tier connection failed: ${err.message}`
    };
  }
}
