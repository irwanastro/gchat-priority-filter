# Technical Specifications — GChat Priority Filter

> Detailed technical contracts. Any implementation must conform to these specs exactly.
> When in doubt, refer to CLAUDE.md for the "why" and this file for the "how".

---

## 1. manifest.json

```json
{
  "manifest_version": 3,
  "name": "GChat Priority Filter",
  "version": "1.0.0",
  "description": "AI-powered message priority classifier for Google Chat",
  "permissions": [
    "activeTab",
    "storage",
    "scripting"
  ],
  "host_permissions": [
    "https://chat.google.com/*",
    "https://api.deepseek.com/*"
  ],
  "background": {
    "service_worker": "src/background/service-worker.js"
  },
  "content_scripts": [
    {
      "matches": ["https://chat.google.com/*"],
      "js": ["src/content/content.js"],
      "css": ["src/content/content.css"],
      "run_at": "document_idle"
    }
  ],
  "action": {
    "default_popup": "src/popup/popup.html",
    "default_icon": {
      "16": "assets/icons/icon16.png",
      "48": "assets/icons/icon48.png",
      "128": "assets/icons/icon128.png"
    }
  }
}
```

---

## 2. Message Data Model

```typescript
// The internal representation of a parsed GChat message
interface GChatMessage {
  messageId: string;       // Unique ID from DOM attribute
  sender: string;          // Display name of sender
  text: string;            // Truncated to 200 chars
  timestamp: number;       // Unix ms, from DOM or Date.now()
  element: HTMLElement;    // Reference to DOM node (not serialized)
}

// Classification result
interface ClassificationResult {
  messageId: string;
  priority: 'P1_URGENT' | 'P2_ACTION' | 'P3_FYI' | 'P4_NOISE';
  source: 'ai' | 'override';  // 'override' if user manually changed it
}
```

---

## 3. Chrome Extension Message Protocol

All communication between content script ↔ service worker uses `chrome.runtime.sendMessage`.

### content.js → service-worker.js: Classify request

```json
{
  "type": "CLASSIFY_BATCH",
  "messages": [
    { "messageId": "abc123", "text": "Orders are stuck in pending state for 15 min" },
    { "messageId": "def456", "text": "Anyone wants to grab lunch?" }
  ]
}
```

### service-worker.js → content.js: Classify response

```json
{
  "type": "CLASSIFY_RESULT",
  "results": [
    { "messageId": "abc123", "priority": "P1_URGENT" },
    { "messageId": "def456", "priority": "P4_NOISE" }
  ]
}
```

### popup.js → content.js (via tabs.sendMessage): Filter update

```json
{
  "type": "SET_FILTER",
  "visible": ["P1_URGENT", "P2_ACTION", "P3_FYI"]
}
```

### content.js → popup.js: Stats update

```json
{
  "type": "PRIORITY_STATS",
  "counts": {
    "P1_URGENT": 2,
    "P2_ACTION": 5,
    "P3_FYI": 12,
    "P4_NOISE": 31
  }
}
```

---

## 4. DeepSeek API Call Spec

**Endpoint:** `POST https://api.deepseek.com/v1/chat/completions`

**Headers:**
```
Authorization: Bearer {user_api_key}
Content-Type: application/json
```

**Request body:**
```json
{
  "model": "deepseek-chat",
  "max_tokens": 50,
  "temperature": 0,
  "messages": [
    {
      "role": "system",
      "content": "You are a personal message priority classifier for {user_name}..."
    },
    {
      "role": "user",
      "content": "Classify these messages. Reply with one code per line, in order.\n\n1. Orders are stuck in pending state for 15 min\n2. Anyone wants to grab lunch?"
    }
  ]
}
```

**Expected response:**
```
P1_URGENT
P4_NOISE
```

**Error handling:**
- HTTP 401 → show "Invalid API key" warning in popup
- HTTP 429 → back-off 3s, retry once
- HTTP 500 / timeout → classify all as `P4_NOISE` (safe default), show warning badge
- Invalid response format → log warning, default to `P3_FYI`

---

## 5. Storage Schema

```javascript
// chrome.storage.local — persists across sessions
{
  "gcpf_api_key": "sk-ant-...",           // Encrypted at rest by Chrome
  "gcpf_overrides": {                      // User manual overrides
    "messageId_abc": "P1_URGENT",
    "messageId_def": "P2_ACTION"
  },
  "gcpf_enabled": true                     // Master on/off switch
}

// chrome.storage.session — cleared on browser close
{
  "gcpf_filter": ["P1_URGENT", "P2_ACTION", "P3_FYI", "P4_NOISE"]  // Active filter
}
```

---

## 6. CSS Badge Spec

```css
/* Base badge — injected after sender name */
.gcpf-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 12px;
  font-size: 11px;
  font-weight: 600;
  margin-left: 6px;
  vertical-align: middle;
  user-select: none;
  cursor: pointer;
  transition: opacity 0.2s;
}

.gcpf-badge--p1 { background: #fce8e6; color: #d93025; }
.gcpf-badge--p2 { background: #fef7e0; color: #b06000; }
.gcpf-badge--p3 { background: #e6f4ea; color: #1e8e3e; }
.gcpf-badge--p4 { background: #f1f3f4; color: #5f6368; }
.gcpf-badge--loading { background: #f1f3f4; color: #9aa0a6; }

/* P1 message row highlight */
.gcpf-highlight--p1 {
  border-left: 3px solid #d93025 !important;
  padding-left: 8px;
  background: rgba(217, 48, 37, 0.04);
}

/* Override dropdown */
.gcpf-override-menu {
  position: absolute;
  z-index: 9999;
  background: white;
  border: 1px solid #dadce0;
  border-radius: 8px;
  box-shadow: 0 4px 12px rgba(0,0,0,0.15);
  padding: 4px 0;
  min-width: 140px;
}

/* Hidden by filter */
.gcpf-hidden {
  display: none !important;
}
```

---

## 7. DOM Parsing Strategy

Google Chat uses dynamic class names that change with updates. Use this resilient approach:

```javascript
// Strategy 1: data attributes (most stable)
document.querySelectorAll('[data-message-id]')

// Strategy 2: ARIA roles
document.querySelectorAll('[role="listitem"]')

// Strategy 3: MutationObserver config
const observerConfig = {
  childList: true,
  subtree: true,
  attributes: false
};

// Debounce: only process after 500ms quiet period
// to avoid firing on every keystroke
```

**Text extraction:**
```javascript
function extractText(el) {
  // Get innerText, strip markdown/emoji artifacts, truncate
  return el.innerText
    .replace(/\n+/g, ' ')
    .trim()
    .slice(0, 200);
}
```

---

## 8. Batching Logic

```
New messages arrive
       ↓
Push to pendingQueue[]
       ↓
Debounce 800ms (wait for burst to settle)
       ↓
Slice queue into batches of max 10
       ↓
Send each batch to service worker
       ↓
Show ⏳ loading badge while waiting
       ↓
On result, inject priority badge
```

If a message arrives while a batch is in-flight, it joins the next batch.

---

## 9. File Responsibilities

| File | Responsibility |
|---|---|
| `content.js` | DOM observation, message extraction, badge injection, filter application, message passing |
| `service-worker.js` | DeepSeek API calls, batching, retry logic, caching results |
| `popup.js` | Filter UI, settings UI, stats display, relay messages to content |
| `classifier.js` | Build prompt string, parse API response string → array of codes |
| `storage.js` | Typed wrappers around `chrome.storage.local` and `.session` |
| `content.css` | All injected styles — badges, highlights, override menus |
| `popup.html/css` | Extension popup UI only |

**No file should do another file's job.** Keep concerns separated.

---

## 10. Performance Constraints

| Metric | Limit |
|---|---|
| Badge render time | < 2 seconds from message DOM insertion |
| API call payload | < 2000 chars total per batch |
| Memory (Set of seen IDs) | Cap at 1000 entries — evict oldest when exceeded |
| MutationObserver callback | Debounced — never fire more than once per 500ms |
| Popup load time | < 300ms |
