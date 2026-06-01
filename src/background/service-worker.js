// service-worker.js — DeepSeek API calls, caching, retry logic
// Model: deepseek-chat (DeepSeek-V3, ~$0.07/M tokens)

import { getUserContext } from '../utils/storage.js';
import { buildSystemPrompt, buildPrompt, parseResponse } from '../utils/classifier.js';

const API_URL = 'https://api.deepseek.com/v1/chat/completions';

// TODO: Paste your DeepSeek API key here for single-key deployment
const DEFAULT_API_KEY = '';

// Session-scoped cache: messageId → priority
const resultCache = new Map();

// ─── MESSAGE LISTENER ─────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'CLASSIFY_BATCH') {
    classifyBatch(msg.messages)
      .then(results => sendResponse({ type: 'CLASSIFY_RESULT', results }))
      .catch(err => {
        console.warn('[GCPF] Classification failed:', err.message);
        sendResponse({
          type: 'CLASSIFY_RESULT',
          results: msg.messages.map(m => ({ messageId: m.messageId, priority: 'P4_NOISE' }))
        });
      });
    return true; // keep channel open for async response
  }
});

// ─── CLASSIFICATION ───────────────────────────────────────────────────────────

async function classifyBatch(messages) {
  const userCtx = await getUserContext();
  const apiKey  = DEFAULT_API_KEY;
  if (!apiKey) {
    chrome.storage.session.set({ gcpf_api_status: 'no_key' }).catch(() => {});
    throw new Error('No API key configured');
  }

  // Serve cached results immediately, only call API for uncached
  const cached   = messages.filter(m => resultCache.has(m.messageId));
  const uncached = messages.filter(m => !resultCache.has(m.messageId));

  const cachedResults = cached.map(m => ({
    messageId: m.messageId,
    priority:  resultCache.get(m.messageId),
  }));

  if (uncached.length === 0) return cachedResults;

  const res = await fetchWithRetry(API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type':  'application/json',
    },
    body: JSON.stringify({
      model:       'deepseek-chat',
      max_tokens:  50,
      temperature: 0,
      messages: [
        { role: 'system', content: buildSystemPrompt(userCtx) },
        { role: 'user',   content: buildPrompt(uncached, userCtx.name) },
      ],
    }),
  });

  if (res.status === 401) {
    chrome.storage.session.set({ gcpf_api_status: 'invalid_key' }).catch(() => {});
    throw new Error('Invalid API key (401)');
  }

  if (!res.ok) throw new Error(`API error ${res.status}`);

  const data = await res.json();
  const codes = parseResponse(data.choices[0].message.content, uncached.length);

  const freshResults = uncached.map((m, i) => {
    resultCache.set(m.messageId, codes[i]);
    return { messageId: m.messageId, priority: codes[i] };
  });

  return [...cachedResults, ...freshResults];
}

// ─── FETCH HELPERS ────────────────────────────────────────────────────────────

async function fetchWithRetry(url, options, retries = 1) {
  try {
    const res = await fetchWithTimeout(url, options, 5000);

    // 429 rate-limit or 5xx server error: back off and retry once
    if ((res.status === 429 || res.status >= 500) && retries > 0) {
      await sleep(3000);
      return fetchWithRetry(url, options, retries - 1);
    }

    return res;
  } catch (err) {
    if (retries > 0 && err.name !== 'AbortError') {
      await sleep(3000);
      return fetchWithRetry(url, options, retries - 1);
    }
    throw err;
  }
}

async function fetchWithTimeout(url, options, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}
