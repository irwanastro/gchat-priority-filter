// content.js — DOM observation, message parsing, badge injection, filter control

// ─── STATE ────────────────────────────────────────────────────────────────────

const seenIds         = new Set();   // messageId dedup
const MAX_SEEN        = 1000;        // evict oldest when exceeded
const pendingQueue    = [];          // messages awaiting classification
const pendingElements = new Map();   // messageId → DOM element
let   overrideMap     = {};          // messageId → user-chosen priority
let   isEnabled       = true;        // master on/off switch

// ─── BOOT ─────────────────────────────────────────────────────────────────────

const observer = new MutationObserver(debounce(scanForNewMessages, 500));
observer.observe(document.body, { childList: true, subtree: true });

// Load overrides + enabled state, then do first scan
chrome.storage.local.get(['gcpf_overrides', 'gcpf_enabled']).then(({ gcpf_overrides, gcpf_enabled }) => {
  if (gcpf_overrides)         overrideMap = gcpf_overrides;
  if (gcpf_enabled === false) isEnabled   = false;
  scanForNewMessages();
});

// ─── SCAN ─────────────────────────────────────────────────────────────────────

function scanForNewMessages() {
  if (!isEnabled) return;
  try {
    const elements = findMessageElements();
    const fresh = [];

    for (const el of elements) {
      const msg = parseMessage(el);
      if (!msg) continue;
      markSeen(el, msg.messageId);
      fresh.push(msg);
    }

    if (fresh.length > 0) enqueueBatch(fresh);
  } catch (err) {
    console.warn('[GCPF] DOM scan error:', err.message);
  }
}

// ─── ELEMENT DISCOVERY ────────────────────────────────────────────────────────

function findMessageElements() {
  // Strategy 1: data-message-id (most stable across GChat updates)
  const byDataAttr = document.querySelectorAll('[data-message-id]:not([data-gcpf-seen])');
  if (byDataAttr.length) return Array.from(byDataAttr);

  // Strategy 2: ARIA listitem role
  const byRole = document.querySelectorAll('[role="listitem"]:not([data-gcpf-seen])');
  if (byRole.length) return Array.from(byRole);

  return [];
}

// ─── PARSING ──────────────────────────────────────────────────────────────────

function parseMessage(el) {
  const text = extractText(el);

  // Skip empties, image-only posts, system rows (date separators, join notices)
  if (!text || text.length < 3) return null;
  if (isSystemMessage(el))      return null;

  const messageId =
    el.dataset.messageId ||
    el.getAttribute('data-id') ||
    generateStableId();

  if (seenIds.has(messageId)) return null;

  return {
    messageId,
    sender:    extractSender(el),
    text,
    timestamp: Date.now(),
    element:   el,
  };
}

function extractText(el) {
  const clone = el.cloneNode(true);
  // Strip any badges we already injected so they don't pollute the text
  clone.querySelectorAll('[class^="gcpf-"]').forEach(n => n.remove());
  return (clone.innerText || clone.textContent || '')
    .replace(/\n+/g, ' ')
    .trim()
    .slice(0, 200);
}

function extractSender(el) {
  // GChat renders sender name in elements with data-hovercard-id or data-name
  const byHovercard = el.querySelector('[data-hovercard-id]');
  if (byHovercard) return byHovercard.textContent.trim();

  const byDataName = el.querySelector('[data-name]');
  if (byDataName) return byDataName.getAttribute('data-name').trim();

  // Fallback: first short text node (sender lines are typically < 60 chars)
  for (const span of el.querySelectorAll('span')) {
    const t = span.textContent.trim();
    if (t.length > 1 && t.length < 60) return t;
  }

  return '';
}

function isSystemMessage(el) {
  // System rows (date dividers, "X joined the space") carry these roles
  const role = el.getAttribute('role');
  if (role === 'separator' || role === 'presentation') return true;

  // GChat marks system notifications with aria-label containing "joined" / "left"
  const label = (el.getAttribute('aria-label') || '').toLowerCase();
  return label.includes('joined') || label.includes('left the space');
}

let _fallbackIdCounter = 0;
function generateStableId() {
  return `gcpf-fallback-${++_fallbackIdCounter}`;
}

// ─── DEDUPLICATION ────────────────────────────────────────────────────────────

function markSeen(el, messageId) {
  el.dataset.gcpfSeen      = '1';
  el.dataset.gcpfMessageId = messageId; // needed by override click handler
  seenIds.add(messageId);

  // Evict oldest entry when cap is reached
  if (seenIds.size > MAX_SEEN) {
    seenIds.delete(seenIds.values().next().value);
  }
}

// ─── PRIORITY STAMPING ────────────────────────────────────────────────────────
// Classification result is stamped on the DOM element via data-gcpf-priority.
// Priority is surfaced in the popup stats — not injected visually into GChat.

function stampPriority(el, priority) {
  try {
    if (!el || !el.isConnected) return;
    el.dataset.gcpfPriority = priority;
  } catch (err) {
    console.warn('[GCPF] Priority stamp error:', err.message);
  }
}

// ─── QUEUE & BATCH ────────────────────────────────────────────────────────────

function enqueueBatch(messages) {
  for (const msg of messages) {
    pendingElements.set(msg.messageId, msg.element);
    pendingQueue.push({ messageId: msg.messageId, text: msg.text });
  }
  scheduleFlush();
}

// Debounce flush so a burst of messages goes in one batch, not many small ones
const scheduleFlush = debounce(flushQueue, 800);

function flushQueue() {
  while (pendingQueue.length > 0) {
    const batch = pendingQueue.splice(0, 10);
    sendBatch(batch);
  }
}

function sendBatch(messages) {
  chrome.runtime.sendMessage(
    { type: 'CLASSIFY_BATCH', messages },
    (response) => {
      if (chrome.runtime.lastError) {
        console.warn('[GCPF] sendMessage error:', chrome.runtime.lastError.message);
        // Fallback: treat all as P4_NOISE so badges aren't left blank
        handleResults(messages.map(m => ({ messageId: m.messageId, priority: 'P4_NOISE' })));
        return;
      }
      if (response?.type === 'CLASSIFY_RESULT') {
        handleResults(response.results);
        // Clean up any pendingElements not covered by the response (partial result guard)
        messages.forEach(m => pendingElements.delete(m.messageId));
      }
    }
  );
}

function handleResults(results) {
  for (const { messageId, priority } of results) {
    const finalPriority = overrideMap[messageId] ?? priority;
    stampPriority(pendingElements.get(messageId), finalPriority);
    pendingElements.delete(messageId);
  }
}

// ─── FILTER & STATS ───────────────────────────────────────────────────────────

function applyFilter(_visible) {
  // Filter controls sidebar dimming in popup — no DOM changes in content script (F-29)
}

function getStats() {
  const counts = { P1_URGENT: 0, P2_ACTION: 0, P3_FYI: 0, P4_NOISE: 0 };
  document.querySelectorAll('[data-gcpf-priority]').forEach(el => {
    const p = el.dataset.gcpfPriority;
    if (p in counts) counts[p]++;
  });
  return counts;
}

// ─── MESSAGE LISTENER ─────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'SET_FILTER') {
    applyFilter(msg.visible);
    return;
  }
  if (msg.type === 'GET_STATS') {
    sendResponse({ counts: getStats() });
    return;
  }
  if (msg.type === 'SET_ENABLED') {
    isEnabled = msg.enabled;
    if (isEnabled) scanForNewMessages(); // catch up on any messages while paused
    return;
  }
});

// ─── UTILITIES ────────────────────────────────────────────────────────────────

function debounce(fn, ms) {
  let timer;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), ms);
  };
}
