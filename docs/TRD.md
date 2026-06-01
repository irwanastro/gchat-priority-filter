# GChat Priority Filter — Technical Requirements Document

> **Status:** Final · v1.0 · June 2026  
> **Author:** Irwan Gunawan  
> **Scope:** Chrome Extension (MV3) + standalone demo page  
> **References:** [PRD.md](PRD.md) · [SPECS.md](SPECS.md) · [CLAUDE.md](../CLAUDE.md)

---

## 1 · System Overview

GChat Priority Filter is a Chrome Extension (Manifest V3) that injects a classification layer on top of Google Chat. It uses a content script to observe the GChat DOM, extracts messages, delegates classification to a service worker which calls the DeepSeek AI API, and surfaces the result as priority indicators in the sidebar and popup — without modifying the GChat UI itself.

A standalone HTML demo (`docs/SUBMISSION.html`) replicates the full classification loop in a self-contained single-page app using the same AI API, for demonstration purposes without requiring Chrome extension installation.

### System Boundary

```
┌─────────────────────── Browser ───────────────────────────────┐
│                                                                 │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ chat.google.com                                          │  │
│  │                                                          │  │
│  │   ┌──────────────┐   chrome.runtime    ┌──────────────┐ │  │
│  │   │ content.js   │ ◄──────────────────► │service-worker│ │  │
│  │   │ content.css  │   sendMessage()      │  .js         │ │  │
│  │   └──────────────┘                      └──────┬───────┘ │  │
│  │          ▲                                      │         │  │
│  │          │ MutationObserver                     │ fetch() │  │
│  │          ▼                                      │         │  │
│  │     GChat DOM                                   ▼         │  │
│  │                                    api.deepseek.com       │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                 │
│  ┌──────────────────┐   chrome.tabs      ┌──────────────────┐  │
│  │  popup.html/.js  │ ◄─────────────────► │  content.js      │  │
│  │  (extension UI)  │   sendMessage()     │  (active tab)    │  │
│  └──────────────────┘                    └──────────────────┘  │
│                                                                 │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │  chrome.storage.local / .session                         │  │
│  │  (user profile, overrides, filter state)                 │  │
│  └──────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

---

## 2 · Technology Stack

| Layer | Technology | Rationale |
|---|---|---|
| Extension Platform | Chrome Manifest V3 | Required for modern Chrome; service worker model enforces async-only background |
| Runtime | Vanilla JS (ES2022) | No build step; no bundler dependency; runs directly in Chrome |
| AI Classification | DeepSeek API (`deepseek-chat` / V3) | OpenAI-compatible API; multilingual (EN + Bahasa Indonesia); low cost ($0.07/M tokens); fast inference |
| DOM Observation | Native `MutationObserver` | Zero dependency; lower overhead than polling; fires only on actual DOM changes |
| Persistence | `chrome.storage.local` / `chrome.storage.session` | MV3-compatible; `session` auto-clears on browser close for ephemeral state |
| Styling | Vanilla CSS (custom properties) | No CSS framework; extension popup has tight size constraints |
| Demo Page | Single-file HTML (no framework) | Self-contained for submission; mirrors extension logic in pure browser JS |

### Explicitly Excluded

| Technology | Reason for Exclusion |
|---|---|
| `npm` / bundler (webpack, vite, esbuild) | Not needed; adds maintenance overhead with no benefit for a vanilla JS extension |
| `eval()` | Violates MV3 Content Security Policy |
| Background page (`background.html`) | Deprecated in MV3; replaced by service worker |
| `chrome.storage.sync` | Avoided — syncs across devices, which could leak message metadata |
| External logging / analytics SDK | Privacy constraint — no third-party data egress |

---

## 3 · Chrome Extension Architecture (MV3)

### 3.1 Manifest Requirements

```json
{
  "manifest_version": 3,
  "permissions": ["activeTab", "storage", "scripting"],
  "host_permissions": [
    "https://chat.google.com/*",
    "https://api.deepseek.com/*"
  ],
  "background": {
    "service_worker": "src/background/service-worker.js",
    "type": "module"
  },
  "content_scripts": [{
    "matches": ["https://chat.google.com/*"],
    "js": ["src/content/content.js"],
    "css": ["src/content/content.css"],
    "run_at": "document_idle"
  }]
}
```

**`"type": "module"` on service worker** is required to use ES `import` statements in the background script. Without this, `import` from `classifier.js` / `storage.js` will throw a syntax error.

### 3.2 Service Worker Lifecycle (MV3 Constraint)

MV3 service workers are ephemeral — Chrome can terminate them after 30 seconds of inactivity and restart them on demand. This has two implications:

1. **No in-memory state** can be assumed to survive between message handler invocations. Classification cache must be written to `chrome.storage.session` if it needs to survive a service worker restart.
2. **`chrome.runtime.sendMessage` from popup to service worker** does not apply — the service worker only responds to incoming messages, it does not initiate them.

Current implementation uses an in-memory `Map` for classification cache. This is acceptable for v1 (cache is session-scoped and loss is graceful — message gets re-classified on next DOM event).

### 3.3 Content Script Isolation

Content scripts run in an isolated world: they share the page DOM but not the JS context of the page. This means:
- Cannot access Google Chat's internal React/framework state
- Can only read/write DOM attributes and elements
- `window.location` works; `window.__GCHAT_INTERNAL__` does not
- `chrome.runtime` APIs are available; `chrome.tabs` is not (popup-only)

---

## 4 · Component Specifications

### 4.1 `content.js` — DOM Observer & Classifier Client

**Responsibilities:**
- Attach `MutationObserver` to `document.body` after `document_idle`
- Parse new message elements from DOM mutations
- Deduplicate via a `Set<messageId>` of already-processed messages
- Batch pending messages (≤10) and send `CLASSIFY_BATCH` to service worker
- Receive `CLASSIFY_RESULT` and stamp `data-gcpf-priority` on message elements
- Respond to `GET_STATS` from popup with current counts
- Apply filter visibility updates from `SET_FILTER` messages

**MutationObserver Config:**
```javascript
const observer = new MutationObserver(debounce(handleMutations, 500));
observer.observe(document.body, { childList: true, subtree: true });
```

Debounce at 500ms prevents thrashing during fast DOM updates (typing, scrolling, GChat loading).

**Message Extraction:**
```javascript
function parseMessages(mutations) {
  const newNodes = mutations.flatMap(m => [...m.addedNodes]);
  return newNodes
    .filter(n => n.nodeType === Node.ELEMENT_NODE)
    .flatMap(n => [...n.querySelectorAll('[data-message-id]')])
    .filter(el => !seenIds.has(el.dataset.messageId))
    .map(el => ({
      messageId: el.dataset.messageId,
      sender:    el.querySelector('[data-sender-name]')?.textContent?.trim() || 'Unknown',
      text:      el.innerText.replace(/\n+/g, ' ').trim().slice(0, 200),
      element:   el,
    }));
}
```

**Priority Stamping:**
```javascript
function stampPriority(messageId, priority) {
  const el = document.querySelector(`[data-message-id="${messageId}"]`);
  if (!el) return;
  el.dataset.gcpfPriority = priority;
}
```

No visual classes are applied to GChat message rows. The `data-gcpf-priority` attribute is the single source of truth — popup reads it for stats.

### 4.2 `service-worker.js` — Classification Engine

**Responsibilities:**
- Listen for `CLASSIFY_BATCH` messages from content script
- Call DeepSeek API with constructed prompt
- Implement retry logic (1 retry after 3s on 429/5xx)
- Return `CLASSIFY_RESULT` to the sending tab
- Cache results by `messageId` to avoid re-classification

**Message Handler:**
```javascript
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'CLASSIFY_BATCH') {
    classifyBatch(msg.messages, sender.tab.id)
      .then(results => sendResponse({ type: 'CLASSIFY_RESULT', results }))
      .catch(() => sendResponse({ type: 'CLASSIFY_RESULT', results: msg.messages.map(m => ({
        messageId: m.messageId, priority: 'P4_NOISE'
      }))}));
    return true; // keep channel open for async response
  }
});
```

**`return true`** from the message listener is required to keep the response channel open for async operations. Without it, `sendResponse` called after an `await` will silently fail.

**Retry Logic:**
```javascript
async function callWithRetry(body, apiKey) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(ENDPOINT, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body });
    if (res.ok) return res.json();
    if (res.status === 401) throw new Error('AUTH_FAILURE');
    if (attempt === 0 && (res.status === 429 || res.status >= 500)) {
      await new Promise(r => setTimeout(r, 3000));
      continue;
    }
    throw new Error(`API_ERROR_${res.status}`);
  }
}
```

**Classification Cache:**
```javascript
const classificationCache = new Map(); // messageId → priority

// Before API call: filter out already-classified messages
const uncached = messages.filter(m => !classificationCache.has(m.messageId));

// After API call: populate cache
results.forEach(r => classificationCache.set(r.messageId, r.priority));
```

Cache is in-memory only. On service worker restart, cache is empty — messages will be re-classified if they trigger another DOM mutation, which is acceptable.

### 4.3 `popup.js` — Filter & Settings UI

**Responsibilities:**
- Render priority filter chips with real-time unread counts
- Send `SET_FILTER` message to content script on chip toggle
- Render user profile settings form (Name, Title, Team, Scope)
- Read/write user profile via `storage.js`
- Display API status indicator

**Stats Query Flow:**
```javascript
async function refreshStats() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const response = await chrome.tabs.sendMessage(tab.id, { type: 'GET_STATS' });
  updateCountBadges(response.counts);
  updateApiStatus(response.apiStatus);
}
```

Popup calls `refreshStats()` on open and every 2 seconds while open (via `setInterval`).

### 4.4 `classifier.js` — Prompt Builder

**Responsibilities:**
- `buildSystemPrompt(userCtx)` → string: returns personalized or generic system prompt based on whether profile fields are populated
- `buildPrompt(messages[], userName)` → string: formats numbered batch list, prepends `[MENTIONED]` tag when `@firstName` appears in message text
- `parseResponse(text, n)` → string[]: splits response by newline, validates each line against `VALID_CODES`, falls back to `P3_FYI` for unrecognized tokens

**Mention Detection:**
```javascript
function buildPrompt(messages, userName) {
  const fn = (userName || '').trim().split(' ')[0].toLowerCase();
  return 'Classify these messages. Reply with one code per line, in order.\n\n' +
    messages.map((m, i) => {
      const mentioned = fn && m.text.toLowerCase().includes('@' + fn);
      return `${i + 1}. ${mentioned ? '[MENTIONED] ' : ''}${m.text}`;
    }).join('\n');
}
```

**Response Parser:**
```javascript
const VALID_CODES = new Set(['P1_URGENT', 'P2_ACTION', 'P3_FYI', 'P4_NOISE']);

function parseResponse(text, n) {
  const lines = text.trim().split('\n').map(l => l.trim());
  return Array.from({ length: n }, (_, i) =>
    VALID_CODES.has(lines[i]) ? lines[i] : 'P3_FYI'
  );
}
```

Fallback to `P3_FYI` (not `P4_NOISE`) on unparseable lines — keeps the message visible in FYI tier rather than hiding it as noise. This is a deliberate conservative choice.

### 4.5 `storage.js` — Typed Storage Wrappers

```javascript
// chrome.storage.local
async function getApiKey()                  → string | null
async function setApiKey(key: string)       → void
async function getUserContext()             → UserContext
async function setUserContext(ctx)          → void
async function getOverrides()               → Record<string, Priority>
async function setOverride(id, priority)    → void

// chrome.storage.session
async function getFilter()                  → Priority[]
async function setFilter(codes: Priority[]) → void
```

All functions wrap the `chrome.storage` callback API in Promises. Callers always `await` — no callback hell in calling code.

---

## 5 · AI API Integration

### 5.1 Endpoint & Auth

```
POST https://api.deepseek.com/v1/chat/completions
Authorization: Bearer {DEFAULT_API_KEY}
Content-Type: application/json
```

The DeepSeek API uses the OpenAI-compatible completions format. The API key is stored as a constant `DEFAULT_API_KEY` in `service-worker.js`. It is never sent to any endpoint other than `api.deepseek.com` and never written to storage.

### 5.2 Request Parameters

| Parameter | Value | Reason |
|---|---|---|
| `model` | `deepseek-chat` | DeepSeek-V3; best accuracy/cost ratio in the DeepSeek lineup |
| `max_tokens` | `50` | 8 messages × ~12 chars/code = 96 chars max; 50 tokens is safe headroom |
| `temperature` | `0` | Deterministic output; classification should not vary across identical inputs |
| `stream` | `false` (default) | Response needed in full before parsing; streaming adds complexity with no benefit |

### 5.3 Token Cost Model

| Variable | Value |
|---|---|
| Message text cap | 200 chars ≈ 50 tokens |
| System prompt | ~150 tokens (personalized) |
| Batch size | ≤ 10 messages |
| Input tokens per batch | ~150 + (10 × 50) = ~650 tokens |
| Output tokens per batch | 10 codes × ~3 tokens = ~30 tokens |
| Total per batch | ~680 tokens |
| DeepSeek-V3 input price | $0.07 / 1M tokens |
| Cost per batch | ~$0.00005 |
| Batches per active user/day | ~50 (500 msgs ÷ 10) |
| **Cost per user per day** | **~$0.0025** |

### 5.4 System Prompt: Generic vs Personalized

**Decision tree:**
```
getUserContext() → has name OR title OR team OR scope?
  ├── YES → buildPersonalizedPrompt(ctx)
  └── NO  → buildGenericPrompt()
```

Personalized prompt includes the user's scope so the model can apply relevance-based classification. Without scope, classification is absolute (is this message urgent to anyone?) rather than relative (is this message urgent to *me*?).

### 5.5 Batch Assembly

```
pendingQueue = []                 ← messages waiting to be classified

On new messages:
  1. Push to pendingQueue
  2. Show ⏳ loading indicator on message badge
  3. Debounce 800ms

On debounce fire:
  1. Drain pendingQueue into batches of ≤10
  2. For each batch: call service worker
  3. On result: stamp priorities; update sidebar
```

The 800ms debounce absorbs message bursts (e.g., 5 messages sent in rapid succession). Without debounce, each message would trigger a separate API call.

---

## 6 · DOM Strategy

### 6.1 Target Selectors (Priority Order)

Google Chat uses auto-generated CSS class names that change with deployments. Use stable selectors:

| Priority | Selector | Stability |
|---|---|---|
| 1st choice | `[data-message-id]` | Stable — used internally for GChat features |
| 2nd choice | `[role="listitem"]` within message list | ARIA role — relatively stable |
| 3rd choice | `[jslog]` with message context | Internal logging attribute — less stable |

Avoid: `.abc123` class-based selectors. These change without warning.

### 6.2 Non-Destructive DOM Operations

The extension MUST only add to the DOM, never modify or remove GChat nodes:

```javascript
// ALLOWED
el.insertAdjacentElement('afterend', badgeEl);
el.appendChild(spinnerEl);
el.dataset.gcpfPriority = 'P1_URGENT';  // data attribute on existing node

// FORBIDDEN
el.remove();
el.textContent = '...';
el.className = '...';
el.parentNode.replaceChild(newEl, el);
```

Violating this rule can break GChat's internal state and cause rendering artifacts or event listener failures.

### 6.3 Layout Safety

All injected elements MUST use:
```css
display: inline-flex;
vertical-align: middle;
position: static;       /* never absolute/fixed inside message rows */
```

Do not use `position: absolute` or `position: fixed` inside message rows. GChat uses flex layout for message rows; absolute positioning inside a flex container causes unpredictable overflow behavior.

### 6.4 Selector Miss Handling

If a target element cannot be found (DOM changed, GChat updated):
```javascript
const el = document.querySelector(`[data-message-id="${id}"]`);
if (!el) {
  console.warn('[GCPF] Element not found for messageId:', id);
  return; // silent skip — do not throw
}
```

Never throw in content script code. An uncaught exception in a content script can break the entire page script context.

---

## 7 · Storage Architecture

### 7.1 Storage Type Selection

| Data | Storage Type | Reason |
|---|---|---|
| User profile (name, title, team, scope) | `chrome.storage.local` | Persists across sessions; user sets once |
| Manual overrides (messageId → priority) | `chrome.storage.local` | Persists; user expects corrections to survive reload |
| Filter state (visible priorities) | `chrome.storage.session` | Reset on browser close is acceptable; avoids stale filter on next session |
| API key | Hardcoded constant | Not stored at all — reduces attack surface |
| Message text | Never stored | Privacy constraint — see Section 10 |
| Classification results | In-memory `Map` | Session-scoped; loss is graceful |
| Read message IDs | In-memory `Set` | Session-scoped; separator reset on page reload is acceptable |

### 7.2 Storage Keys

```
chrome.storage.local:
  gcpf_user_context    → { name, title, team, scope }
  gcpf_overrides       → { [messageId]: priority }
  gcpf_enabled         → boolean

chrome.storage.session:
  gcpf_filter          → string[]  // active priority codes
```

### 7.3 Storage Size Limits

`chrome.storage.local` has a 5MB quota. The override map (`messageId → priority`) stores ~50 bytes per entry. At 500 messages/day, 100 days before reaching 2.5MB. In practice, old overrides are never cleaned up in v1 — this is an acceptable risk for personal use.

---

## 8 · Message Protocol (Full Contract)

All inter-component communication uses Chrome's messaging APIs. Messages are plain JSON objects.

### content.js → service-worker.js

```typescript
// Request
{ type: 'CLASSIFY_BATCH', messages: Array<{ messageId: string, text: string }> }

// Response (async, via sendResponse)
{ type: 'CLASSIFY_RESULT', results: Array<{ messageId: string, priority: Priority }> }
```

### popup.js → content.js (via `chrome.tabs.sendMessage`)

```typescript
// Filter update
{ type: 'SET_FILTER', visible: Priority[] }

// Stats request
{ type: 'GET_STATS' }

// Override
{ type: 'SET_OVERRIDE', messageId: string, priority: Priority }
```

### content.js → popup.js (response to GET_STATS)

```typescript
{
  counts: { P1_URGENT: number, P2_ACTION: number, P3_FYI: number, P4_NOISE: number },
  apiStatus: 'ok' | 'error' | 'no_key'
}
```

### Type Definition

```typescript
type Priority = 'P1_URGENT' | 'P2_ACTION' | 'P3_FYI' | 'P4_NOISE';
```

---

## 9 · Error Handling Matrix

| Condition | Detection | Behavior | User Visible? |
|---|---|---|---|
| API key missing | `DEFAULT_API_KEY === ''` | Classify all as `P4_NOISE`; show "Add API key" in popup | Yes — popup warning |
| HTTP 401 | `res.status === 401` | Log `console.warn`; flag popup; classify as `P4_NOISE` | Yes — popup badge |
| HTTP 429 | `res.status === 429` | Wait 3s; retry once; fallback `P4_NOISE` | No |
| HTTP 5xx | `res.status >= 500` | Wait 3s; retry once; fallback `P4_NOISE` | No |
| Network timeout | `fetch` rejects after 5s | Fallback `P4_NOISE`; log `console.warn` | No |
| Response not parseable | Lines not in `VALID_CODES` | Default per-line to `P3_FYI` | No |
| Response line count mismatch | `lines.length !== n` | Fill missing with `P3_FYI` | No |
| DOM element not found | `querySelector` returns null | `console.warn` and skip | No |
| MutationObserver callback throws | Uncaught exception | Caught at observer level; log `console.error`; observer continues | No |
| `chrome.storage` write fails | Promise rejects | Log `console.warn`; continue without saving | No |
| GChat page not active | `chrome.tabs.sendMessage` rejects | Log `console.warn`; popup shows stale data | Partial |

---

## 10 · Privacy & Security Constraints

### Data Minimization

| Data Type | Handling |
|---|---|
| Message full text | Truncated to 200 chars before API call; never written to storage; never logged |
| Message metadata (sender, timestamp) | Used in memory for display only; not sent to API; not stored |
| Message IDs | Stored only as deduplication keys; no content associated |
| Override map | Stores `{ messageId: priority }` — no sender/text association |
| User profile | Stored locally in `chrome.storage.local`; never sent except as part of system prompt |

### API Key Security

- Key stored as a constant in source code (`DEFAULT_API_KEY` in `service-worker.js`)
- Never stored in `chrome.storage` (reduces exposure surface)
- Only transmitted over HTTPS to `api.deepseek.com`
- CSP on MV3 service workers blocks `eval()` by default — no dynamic code execution

### XSS Prevention

All user-generated or externally-sourced text rendered to DOM must be escaped:

```javascript
function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Usage: always use esc() when inserting user text into innerHTML
el.innerHTML = `<span>${esc(sender)}</span>`;
```

Never use `innerHTML` with unescaped external data.

---

## 11 · Performance Budgets

| Metric | Budget | Enforcement |
|---|---|---|
| Badge render time (P95) | < 2,000ms from DOM insertion | Measured manually; API batching + debounce must fit |
| API call round-trip (P95) | < 1,500ms | DeepSeek-V3 median latency ~500ms; 3× buffer |
| MutationObserver debounce | 500ms minimum | Prevents thrashing on rapid DOM changes |
| Batch queue debounce | 800ms minimum | Absorbs message bursts before API call |
| `seenIds` Set cap | 1,000 entries | Evict oldest 100 when cap exceeded to prevent memory leak |
| Content script JS payload | < 50KB | Single file; no framework |
| Popup load time | < 300ms | Minimal DOM; no remote resources |
| API batch size | ≤ 10 messages | Keeps prompt under 2,000 chars; prevents timeout |

---

## 12 · Standalone Demo Architecture (`docs/SUBMISSION.html`)

The demo page is a single self-contained HTML file that replicates the extension's classification behavior without requiring installation.

### Key Differences from Extension

| Aspect | Chrome Extension | Standalone Demo |
|---|---|---|
| API calls | `service-worker.js` via `chrome.runtime.sendMessage` | Direct `fetch()` in page JS |
| Storage | `chrome.storage.local` | `localStorage` |
| DOM observation | `MutationObserver` on GChat DOM | Not needed — messages injected programmatically |
| Classification trigger | Real GChat messages | User types a message or clicks "Add More Samples" |
| Demo mode (no key) | Falls back to `P4_NOISE` | Uses `dummyPriority` field + keyword classifier fallback |

### Demo Mode (No API Key)

When `DEFAULT_API_KEY` is empty, the demo uses two fallback mechanisms:

1. **Pre-defined priorities** (`dummyPriority` field on SAMPLES) — exact priority for each sample message, simulates what AI would return
2. **Keyword classifier** for user-typed messages:
```javascript
function keywordClassify(text) {
  const t = text.toLowerCase();
  if (/urgent|asap|down|crash|drop|incident|breach|failed|spike/.test(t)) return 'P1_URGENT';
  if (/can you|need your|sign off|approve|request|review|analysis/.test(t))  return 'P2_ACTION';
  if (/fyi|update|report|summary|ready|shared|deployed|done/.test(t))         return 'P3_FYI';
  return 'P4_NOISE';
}
```

This ensures the demo is fully functional even without an API key, for submission evaluation purposes.

### Channel & Conversation Data Model

The demo uses an in-memory `channelStore: Map<channelId, MessageRecord[]>` and `readMsgs: Set<msgId>` to simulate the read/unread state that the extension derives from actual GChat DOM state.

**Pre-read history pattern:**
- On load, "old" messages are appended to each channel's store and their IDs immediately added to `readMsgs`
- "New" messages (unread) are appended after
- When a channel is opened, `injectUnreadSeparator()` finds the first message whose ID is not in `readMsgs` and inserts the separator before it
- When the user leaves a channel, `markChannelRead(channelId)` adds all its message IDs to `readMsgs`
- On return, no messages are unread → no separator

---

## 13 · Testing Requirements

### Unit Test Coverage (Manual)

| Component | Test Cases |
|---|---|
| `classifier.js` · `parseResponse` | Valid codes returned; invalid lines default to P3_FYI; fewer lines than n fills with P3_FYI |
| `classifier.js` · `buildPrompt` | `[MENTIONED]` prepended when `@firstName` in text; not prepended otherwise; text truncated to 200 |
| `classifier.js` · `buildSystemPrompt` | Generic prompt returned when no profile; personalized prompt includes name/title/team/scope |
| `service-worker.js` · retry logic | 429 triggers 3s wait + retry; 401 throws AUTH_FAILURE; 2nd failure returns P4_NOISE |
| `content.js` · deduplication | Same messageId not re-classified; cleared Set allows re-processing |

### Integration Tests (Manual)

| Scenario | Expected Behavior |
|---|---|
| Load extension on Google Chat | No errors in chrome://extensions; no console errors on chat.google.com |
| Send test message in GChat | Badge appears within 2s; correct priority |
| API key invalid | Popup shows error badge; no extension crash |
| Disable extension mid-session | GChat renders normally; no orphaned DOM elements |
| GChat navigation (switch Space) | Observer reattaches; new messages classified |
| Override P3 → P1 on a message | Badge updates; sidebar indicator updates; persists after scroll |

### Demo-Specific Tests

| Scenario | Expected Behavior |
|---|---|
| Open demo without API key | Pre-defined priorities applied; no API call |
| Open demo with valid API key | Real AI classification on samples |
| Type "dashboard is down" | Keyword classifier → P1_URGENT within 1s |
| Switch channel and return | Unread separator gone on return |
| Open Mentions shortcut | Shows only messages containing `@Irwan` across all channels |
| Open Starred shortcut | Shows all P1_URGENT messages across all channels |
| Set user profile | Next classification uses personalized prompt |

---

## 14 · File Structure

```
gchat-priority-filter/
├── manifest.json
├── assets/
│   └── icons/
│       ├── icon16.png
│       ├── icon48.png
│       └── icon128.png
├── src/
│   ├── background/
│   │   └── service-worker.js    ← DeepSeek API, retry, cache
│   ├── content/
│   │   ├── content.js           ← MutationObserver, DOM parsing, badge stamping
│   │   └── content.css          ← Intentionally minimal
│   ├── popup/
│   │   ├── popup.html
│   │   ├── popup.js             ← Filter chips, stats, profile form
│   │   └── popup.css
│   └── utils/
│       ├── classifier.js        ← Prompt building, response parsing
│       └── storage.js           ← chrome.storage wrappers
└── docs/
    ├── PLAN.md
    ├── PRD.md
    ├── SPECS.md
    ├── TRD.md                   ← this file
    └── SUBMISSION.html          ← standalone demo
```

---

## 15 · Build & Deployment

### No Build Step

This extension requires no compilation, transpilation, or bundling. Load it directly:

```
chrome://extensions → Enable Developer Mode → Load unpacked → select repo root
```

### After Any Code Change

```
chrome://extensions → click refresh icon on extension card
```

For content script changes: also hard-reload the Google Chat tab (`Ctrl+Shift+R` / `Cmd+Shift+R`).

### Service Worker Debug

```
chrome://extensions → click "service worker" link under extension card
```

Opens a dedicated DevTools window for the service worker context.

### Deployment Checklist

- [ ] `DEFAULT_API_KEY` set in `service-worker.js`
- [ ] No `console.log` statements remaining (only `console.warn` / `console.error`)
- [ ] `manifest.json` version bumped if re-publishing
- [ ] Extension tested on latest stable Chrome
- [ ] `docs/SUBMISSION.html` opens correctly as a local file (`file://`)

---

*GChat Priority Filter · Technical Requirements Document · v1.0 · June 2026*
