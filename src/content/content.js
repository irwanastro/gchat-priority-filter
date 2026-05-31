// content.js — DOM observation, message parsing, badge injection, filter control

// ─── STATE ────────────────────────────────────────────────────────────────────

const seenIds         = new Set();                                           // messageId dedup
const MAX_SEEN        = 1000;                                                // evict oldest when exceeded
const pendingQueue    = [];                                                  // messages awaiting classification
const pendingElements = new Map();                                           // messageId → DOM element
let   currentFilter   = ['P1_URGENT', 'P2_ACTION', 'P3_FYI', 'P4_NOISE']; // active visibility list
let   overrideMap     = {};                                                 // messageId → user-chosen priority
let   activeMenu      = null;                                               // one menu open at a time
let   isEnabled       = true;                                               // master on/off switch

// ─── BOOT ─────────────────────────────────────────────────────────────────────

const observer = new MutationObserver(debounce(scanForNewMessages, 500));
observer.observe(document.body, { childList: true, subtree: true });

// Load overrides + filter together, then do first scan
Promise.all([
  chrome.storage.local.get(['gcpf_overrides', 'gcpf_enabled']),
  chrome.storage.session.get('gcpf_filter'),
]).then(([{ gcpf_overrides, gcpf_enabled }, { gcpf_filter }]) => {
  if (gcpf_overrides)             overrideMap   = gcpf_overrides;
  if (Array.isArray(gcpf_filter)) currentFilter = gcpf_filter;
  if (gcpf_enabled === false)     isEnabled     = false;
  scanForNewMessages();
});

// Dismiss override menu when clicking anywhere outside it
document.addEventListener('click', (e) => {
  if (activeMenu && !activeMenu.contains(e.target)) dismissMenu();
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
    generateStableId(el);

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

function generateStableId(el) {
  // Session-stable fallback: sibling index + text length
  const idx = Array.from(el.parentElement?.children || []).indexOf(el);
  const len = (el.innerText || '').length;
  return `gcpf-${idx}-${len}`;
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

// ─── BADGE INJECTION ──────────────────────────────────────────────────────────

const BADGE_LABEL = {
  P1_URGENT: '🔴 Urgent',
  P2_ACTION: '🟡 Action',
  P3_FYI:    '🟢 FYI',
  P4_NOISE:  '⚪ Noise',
};

const BADGE_MOD = {
  P1_URGENT: 'gcpf-badge--p1',
  P2_ACTION: 'gcpf-badge--p2',
  P3_FYI:    'gcpf-badge--p3',
  P4_NOISE:  'gcpf-badge--p4',
};

function injectLoadingBadge(el) {
  try {
    if (!el || el.querySelector('.gcpf-badge')) return;
    const anchor = findSenderEl(el);
    if (!anchor) return;
    const badge = document.createElement('span');
    badge.className   = 'gcpf-badge gcpf-badge--loading';
    badge.textContent = '⏳';
    anchor.insertAdjacentElement('afterend', badge);
  } catch (err) {
    console.warn('[GCPF] Loading badge error:', err.message);
  }
}

function injectBadge(el, priority) {
  try {
    if (!el || !el.isConnected) return;

    el.querySelector('.gcpf-badge')?.remove();

    const badge = document.createElement('span');
    badge.className   = `gcpf-badge ${BADGE_MOD[priority] ?? 'gcpf-badge--p4'}`;
    badge.textContent = BADGE_LABEL[priority] ?? '⚪';
    badge.dataset.gcpfPriority = priority;

    el.dataset.gcpfPriority = priority;

    if (priority === 'P1_URGENT') el.classList.add('gcpf-highlight--p1');
    else                          el.classList.remove('gcpf-highlight--p1');

    el.classList.toggle('gcpf-hidden', !currentFilter.includes(priority));

    const anchor = findSenderEl(el);
    if (anchor) anchor.insertAdjacentElement('afterend', badge);
    else        el.prepend(badge);

    badge.addEventListener('click', (e) => {
      e.stopPropagation();
      showOverrideMenu(badge, el);
    });
  } catch (err) {
    console.warn('[GCPF] Badge injection error:', err.message);
  }
}

function findSenderEl(el) {
  return (
    el.querySelector('[data-hovercard-id]') ||
    el.querySelector('[data-name]') ||
    null
  );
}

// ─── QUEUE & BATCH ────────────────────────────────────────────────────────────

function enqueueBatch(messages) {
  for (const msg of messages) {
    pendingElements.set(msg.messageId, msg.element);
    pendingQueue.push({ messageId: msg.messageId, text: msg.text });
    injectLoadingBadge(msg.element); // immediate ⏳ feedback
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
      }
    }
  );
}

function handleResults(results) {
  for (const { messageId, priority } of results) {
    // User override wins over AI classification
    const finalPriority = overrideMap[messageId] ?? priority;
    injectBadge(pendingElements.get(messageId), finalPriority);
    pendingElements.delete(messageId);
  }
}

// ─── MANUAL OVERRIDE ──────────────────────────────────────────────────────────

const OVERRIDE_OPTIONS = [
  { code: 'P1_URGENT', label: '🔴 Urgent' },
  { code: 'P2_ACTION', label: '🟡 Action Needed' },
  { code: 'P3_FYI',    label: '🟢 FYI' },
  { code: 'P4_NOISE',  label: '⚪ Noise' },
];

function showOverrideMenu(badge, rowEl) {
  dismissMenu();

  const messageId     = rowEl.dataset.gcpfMessageId;
  const currentCode   = rowEl.dataset.gcpfPriority;
  const { bottom, left } = badge.getBoundingClientRect();

  const menu = document.createElement('div');
  menu.className  = 'gcpf-override-menu';
  menu.style.top  = `${bottom + 4}px`;
  menu.style.left = `${left}px`;

  for (const { code, label } of OVERRIDE_OPTIONS) {
    const btn = document.createElement('button');
    btn.textContent  = code === currentCode ? `${label} ✓` : label;
    btn.style.fontWeight = code === currentCode ? '700' : '';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      applyOverride(rowEl, messageId, code);
      dismissMenu();
    });
    menu.appendChild(btn);
  }

  document.body.appendChild(menu);
  activeMenu = menu;
}

function dismissMenu() {
  activeMenu?.remove();
  activeMenu = null;
}

function applyOverride(rowEl, messageId, priority) {
  // Update in-memory map
  overrideMap[messageId] = priority;

  // Persist to storage (content scripts write chrome.storage.local directly)
  chrome.storage.local.get('gcpf_overrides', ({ gcpf_overrides }) => {
    chrome.storage.local.set({
      gcpf_overrides: { ...(gcpf_overrides || {}), [messageId]: priority },
    });
  });

  // Re-inject badge with new priority (also updates highlight + filter)
  injectBadge(rowEl, priority);
}

// ─── FILTER & STATS ───────────────────────────────────────────────────────────

function applyFilter(visible) {
  currentFilter = visible;
  document.querySelectorAll('[data-gcpf-priority]').forEach(el => {
    el.classList.toggle('gcpf-hidden', !visible.includes(el.dataset.gcpfPriority));
  });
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
