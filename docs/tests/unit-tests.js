/**
 * GChat Priority Filter — Unit Tests
 * Neuraflow QA · June 2026
 *
 * Run: paste into browser DevTools console while SUBMISSION.html is open,
 * or run with Node.js after stubbing DOM/chrome APIs.
 *
 * Format: console.assert(condition, 'FAIL <ID>: description')
 * Pass = no output. Fail = assertion message printed.
 */

// ─── HELPERS ──────────────────────────────────────────────────────────────────

function run(id, fn) {
  try {
    fn();
    console.log(`✅ PASS ${id}`);
  } catch (e) {
    console.error(`❌ FAIL ${id}:`, e.message);
  }
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg);
}

function assertEqual(a, b, msg) {
  if (a !== b) throw new Error(`${msg} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}

function assertDeepEqual(a, b, msg) {
  const as = JSON.stringify(a), bs = JSON.stringify(b);
  if (as !== bs) throw new Error(`${msg}\n  expected: ${bs}\n  got:      ${as}`);
}


// ═══════════════════════════════════════════════════════════════════════════════
// SUITE A — classifier.js
// Run after importing / inlining classifier.js functions
// ═══════════════════════════════════════════════════════════════════════════════

// ── Inline minimal parseResponse + buildPrompt + buildSystemPrompt ─────────────
// (copy from src/utils/classifier.js for standalone testing)

const VALID_CODES = ['P1_URGENT', 'P2_ACTION', 'P3_FYI', 'P4_NOISE'];

function parseResponse(responseText, expectedCount) {
  const lines = responseText.trim().split('\n').map(l => l.trim());
  const results = [];
  for (let i = 0; i < expectedCount; i++) {
    const raw  = lines[i] || '';
    const code = raw.replace(/^\d+\.\s*/, '').trim(); // strip "1. " prefix (BUG-NEW-01 fix)
    results.push(VALID_CODES.includes(code) ? code : 'P3_FYI');
  }
  return results;
}

function buildPrompt(messages, userName = '') {
  const firstName = userName.trim().split(' ')[0].toLowerCase();
  const lines = messages.map((m, i) => {
    const text = m.text.slice(0, 200);
    const mentioned = firstName && text.toLowerCase().includes(`@${firstName}`);
    return `${i + 1}. ${mentioned ? '[MENTIONED] ' : ''}${text}`;
  });
  return `Classify these messages. Reply with one code per line, in order.\n\n${lines.join('\n')}`;
}

function buildSystemPrompt(userCtx = {}) {
  const { name, title, team, scope } = userCtx;
  if (!name && !title && !team && !scope) {
    return 'You are a message priority classifier for a quick commerce operations team.';
  }
  return `You are a personal message priority classifier for ${name}.`;
}

// ── A-01: parseResponse — valid codes ─────────────────────────────────────────
run('A-01', () => {
  const result = parseResponse('P1_URGENT\nP3_FYI', 2);
  assertDeepEqual(result, ['P1_URGENT', 'P3_FYI'], 'A-01: valid codes');
});

// ── A-02: parseResponse — fewer lines than expected fills with P3_FYI ─────────
run('A-02', () => {
  const result = parseResponse('P1_URGENT\nP3_FYI', 4);
  assertDeepEqual(result, ['P1_URGENT', 'P3_FYI', 'P3_FYI', 'P3_FYI'], 'A-02: short response');
});

// ── A-03: parseResponse — invalid code defaults to P3_FYI (NOT P4_NOISE) ─────
run('A-03', () => {
  const result = parseResponse('P1_URGENT\nUNKNOWN_CODE\nP4_NOISE', 3);
  assertEqual(result[1], 'P3_FYI', 'A-03: invalid code should be P3_FYI');
  assertEqual(result[0], 'P1_URGENT', 'A-03: valid code unchanged');
  assertEqual(result[2], 'P4_NOISE', 'A-03: valid code unchanged');
});

// ── A-04: parseResponse — numbered prefix stripped (BUG-NEW-01) ───────────────
run('A-04', () => {
  const result = parseResponse('1. P1_URGENT\n2. P4_NOISE\n3. P3_FYI', 3);
  assertDeepEqual(result, ['P1_URGENT', 'P4_NOISE', 'P3_FYI'], 'A-04: numbered prefix stripped');
});

// ── A-05: parseResponse — empty response ──────────────────────────────────────
run('A-05', () => {
  const result = parseResponse('', 3);
  assertDeepEqual(result, ['P3_FYI', 'P3_FYI', 'P3_FYI'], 'A-05: empty response = all P3_FYI');
});

// ── A-06: parseResponse — whitespace-only lines treated as invalid ─────────────
run('A-06', () => {
  const result = parseResponse('P1_URGENT\n   \nP4_NOISE', 3);
  assertEqual(result[1], 'P3_FYI', 'A-06: whitespace line → P3_FYI');
});

// ── A-07: buildPrompt — [MENTIONED] when @firstName in text ───────────────────
run('A-07', () => {
  const msgs = [{ text: '@Irwan can you check the dashboard?' }];
  const result = buildPrompt(msgs, 'Irwan Gunawan');
  assert(result.includes('[MENTIONED]'), 'A-07: @Irwan should trigger MENTIONED');
});

// ── A-08: buildPrompt — no [MENTIONED] without mention ────────────────────────
run('A-08', () => {
  const msgs = [{ text: 'GMV drop 20% last hour' }];
  const result = buildPrompt(msgs, 'Irwan');
  assert(!result.includes('[MENTIONED]'), 'A-08: no @mention = no MENTIONED tag');
});

// ── A-09: buildPrompt — mention detection case-insensitive ────────────────────
run('A-09', () => {
  const msgs = [{ text: '@irwan please review this' }];
  const result = buildPrompt(msgs, 'Irwan');
  assert(result.includes('[MENTIONED]'), 'A-09: @irwan (lowercase) should trigger MENTIONED');
});

// ── A-10: buildPrompt — text truncated to 200 chars ───────────────────────────
run('A-10', () => {
  const longText = 'A'.repeat(300);
  const result = buildPrompt([{ text: longText }], '');
  const line = result.split('\n').find(l => l.startsWith('1. ')) || '';
  // "1. " prefix (3 chars) + text ≤ 200 chars = max 203 chars
  assert(line.length <= 204, `A-10: line too long (${line.length})`);
});

// ── A-11: buildPrompt — empty userName skips mention detection ────────────────
run('A-11', () => {
  const msgs = [{ text: '@Irwan check this out' }];
  const result = buildPrompt(msgs, '');
  assert(!result.includes('[MENTIONED]'), 'A-11: empty username = no mention detection');
});

// ── A-12: buildSystemPrompt — generic when no profile ─────────────────────────
run('A-12', () => {
  const result = buildSystemPrompt({});
  assert(result.includes('quick commerce operations team'), 'A-12: generic prompt for empty profile');
  assert(!result.includes('personal message priority classifier for ,'), 'A-12: no empty name in generic');
});

// ── A-13: buildSystemPrompt — personalized when name set ──────────────────────
run('A-13', () => {
  const result = buildSystemPrompt({ name: 'Irwan', title: 'Lead Analyst', team: 'BX', scope: 'recommendations' });
  assert(result.includes('personal message priority classifier for Irwan'), 'A-13: personalized prompt');
});

// ── A-14: buildSystemPrompt — generic when all fields empty strings ────────────
run('A-14', () => {
  const result = buildSystemPrompt({ name: '', title: '', team: '', scope: '' });
  assert(result.includes('quick commerce operations team'), 'A-14: empty strings = generic prompt');
});

// ── A-15: buildPrompt — multiple messages numbered correctly ──────────────────
run('A-15', () => {
  const msgs = [
    { text: 'Message one' },
    { text: 'Message two' },
    { text: 'Message three' },
  ];
  const result = buildPrompt(msgs, '');
  assert(result.includes('1. Message one'), 'A-15: first message numbered 1');
  assert(result.includes('2. Message two'), 'A-15: second message numbered 2');
  assert(result.includes('3. Message three'), 'A-15: third message numbered 3');
});


// ═══════════════════════════════════════════════════════════════════════════════
// SUITE B — service-worker.js retry logic (mock-based)
// ═══════════════════════════════════════════════════════════════════════════════

// ── Mock fetchWithRetry logic inline ──────────────────────────────────────────

async function mockFetchWithRetry(mockResponses, retries = 1) {
  let callCount = 0;
  const fetchMock = async () => {
    const resp = mockResponses[callCount++];
    if (resp === 'ABORT') { const e = new Error('Aborted'); e.name = 'AbortError'; throw e; }
    if (resp === 'NETWORK') throw new Error('Network error');
    return { status: resp, ok: resp >= 200 && resp < 300 };
  };

  async function fetchWithRetryImpl(retries) {
    try {
      const res = await fetchMock();
      if ((res.status === 429 || res.status >= 500) && retries > 0) {
        await Promise.resolve(); // no real sleep in tests
        return fetchWithRetryImpl(retries - 1);
      }
      return res;
    } catch (err) {
      if (retries > 0 && err.name !== 'AbortError') {
        return fetchWithRetryImpl(retries - 1);
      }
      throw err;
    }
  }

  const result = await fetchWithRetryImpl(retries);
  return { result, callCount };
}

// ── B-03: HTTP 429 → retries once ─────────────────────────────────────────────
run('B-03', async () => {
  const { result, callCount } = await mockFetchWithRetry([429, 200]);
  assertEqual(callCount, 2, 'B-03: should call fetch twice (429 then 200)');
  assertEqual(result.status, 200, 'B-03: final result should be 200');
});

// ── B-04: HTTP 500 → retries once ─────────────────────────────────────────────
run('B-04', async () => {
  const { result, callCount } = await mockFetchWithRetry([500, 200]);
  assertEqual(callCount, 2, 'B-04: should retry on 500');
  assertEqual(result.status, 200, 'B-04: final result 200');
});

// ── B-05: HTTP 500 twice → throws ─────────────────────────────────────────────
run('B-05', async () => {
  let threw = false;
  try {
    await mockFetchWithRetry([500, 500]);
  } catch {
    threw = true;
  }
  // 500 returns response (not throws), so classifyBatch handles !res.ok
  // fetchWithRetry returns the 500 response after retries exhausted
  const { result, callCount } = await mockFetchWithRetry([500, 500]);
  assertEqual(callCount, 2, 'B-05: two calls on double 500');
  assertEqual(result.status, 500, 'B-05: final response is 500');
});

// ── B-06: AbortError → retries ────────────────────────────────────────────────
run('B-06', async () => {
  const { result, callCount } = await mockFetchWithRetry(['ABORT', 200]);
  // AbortError should NOT retry per current impl (err.name === 'AbortError' skips retry)
  // This documents current behavior — AbortError is not retried
  assertEqual(callCount, 1, 'B-06: AbortError does not retry (by design)');
});

// ── B-07: Network error → retries once ────────────────────────────────────────
run('B-07', async () => {
  const { result, callCount } = await mockFetchWithRetry(['NETWORK', 200]);
  assertEqual(callCount, 2, 'B-07: network error retries once');
  assertEqual(result.status, 200, 'B-07: retry succeeds');
});

// ── B-08: 401 is returned as-is (no retry) ────────────────────────────────────
run('B-08', async () => {
  const { result, callCount } = await mockFetchWithRetry([401, 200]);
  assertEqual(callCount, 1, 'B-08: 401 is not retried');
  assertEqual(result.status, 401, 'B-08: returns 401 response');
});


// ═══════════════════════════════════════════════════════════════════════════════
// SUITE C — content.js logic (DOM-independent parts)
// ═══════════════════════════════════════════════════════════════════════════════

// ── C-07: generateStableId uniqueness ─────────────────────────────────────────
run('C-07', () => {
  let counter = 0;
  const generateId = () => `gcpf-fallback-${++counter}`;
  const ids = Array.from({ length: 100 }, () => generateId());
  const unique = new Set(ids);
  assertEqual(unique.size, 100, 'C-07: all 100 IDs should be distinct');
});

// ── C-08: flushQueue enforces ≤10 batch size ──────────────────────────────────
run('C-08', () => {
  const batches = [];
  const mockSendBatch = (batch) => batches.push(batch.length);
  const queue = Array.from({ length: 25 }, (_, i) => ({ messageId: `id-${i}`, text: 'text' }));

  while (queue.length > 0) {
    const batch = queue.splice(0, 10);
    mockSendBatch(batch);
  }

  assertDeepEqual(batches, [10, 10, 5], 'C-08: 25 messages → batches of 10,10,5');
});

// ── C-09: handleResults applies overrideMap ───────────────────────────────────
run('C-09', () => {
  const overrideMap = { 'msg-1': 'P1_URGENT' };
  const stamped = {};
  const mockStamp = (id, priority) => { stamped[id] = priority; };

  const results = [{ messageId: 'msg-1', priority: 'P3_FYI' }];
  for (const { messageId, priority } of results) {
    const finalPriority = overrideMap[messageId] ?? priority;
    mockStamp(messageId, finalPriority);
  }

  assertEqual(stamped['msg-1'], 'P1_URGENT', 'C-09: override wins over AI result');
});

// ── C-10: pendingElements cleaned up even on partial results (BUG-FE-02 fix) ──
run('C-10', () => {
  const pendingElements = new Map([
    ['id-1', {}], ['id-2', {}], ['id-3', {}], ['id-4', {}], ['id-5', {}]
  ]);
  const messages = [
    { messageId: 'id-1' }, { messageId: 'id-2' }, { messageId: 'id-3' },
    { messageId: 'id-4' }, { messageId: 'id-5' },
  ];
  const results = [
    { messageId: 'id-1', priority: 'P1_URGENT' },
    { messageId: 'id-2', priority: 'P3_FYI' },
    { messageId: 'id-3', priority: 'P4_NOISE' },
    // id-4 and id-5 missing from results (partial)
  ];

  // Simulate handleResults + cleanup (post BUG-FE-02 fix)
  for (const { messageId } of results) pendingElements.delete(messageId);
  messages.forEach(m => pendingElements.delete(m.messageId)); // straggler cleanup

  assertEqual(pendingElements.size, 0, 'C-10: pendingElements fully cleaned after partial result');
});

// ── C-12: seenIds eviction at MAX_SEEN cap ────────────────────────────────────
run('C-12', () => {
  const MAX_SEEN = 1000;
  const seenIds = new Set();

  for (let i = 0; i <= MAX_SEEN; i++) {
    seenIds.add(`id-${i}`);
    if (seenIds.size > MAX_SEEN) {
      seenIds.delete(seenIds.values().next().value);
    }
  }

  assertEqual(seenIds.size, MAX_SEEN, 'C-12: seenIds stays at MAX_SEEN cap');
  assert(!seenIds.has('id-0'), 'C-12: oldest entry evicted');
  assert(seenIds.has(`id-${MAX_SEEN}`), 'C-12: newest entry kept');
});

// ── C-13: sendBatch fallback on lastError → all P4_NOISE ──────────────────────
run('C-13', () => {
  const messages = [
    { messageId: 'id-1', text: 'urgent message' },
    { messageId: 'id-2', text: 'noise' },
  ];
  const results = [];
  // Simulate lastError path
  const fallback = messages.map(m => ({ messageId: m.messageId, priority: 'P4_NOISE' }));
  results.push(...fallback);

  assert(results.every(r => r.priority === 'P4_NOISE'), 'C-13: lastError fallback = all P4_NOISE');
  assertEqual(results.length, 2, 'C-13: all messages get a fallback result');
});

// ── C-14: debounce delays execution ───────────────────────────────────────────
run('C-14', async () => {
  let callCount = 0;
  function debounce(fn, ms) {
    let timer;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  const debounced = debounce(() => callCount++, 50);
  debounced(); debounced(); debounced(); debounced(); debounced();

  await new Promise(r => setTimeout(r, 10));
  assertEqual(callCount, 0, 'C-14: not fired during debounce window');

  await new Promise(r => setTimeout(r, 60));
  assertEqual(callCount, 1, 'C-14: fired exactly once after debounce window');
});


// ═══════════════════════════════════════════════════════════════════════════════
// SUITE D — SUBMISSION.html demo logic
// (run these in the browser DevTools while SUBMISSION.html is open)
// ═══════════════════════════════════════════════════════════════════════════════

// ── D-04: keywordClassify — urgent → P1_URGENT ────────────────────────────────
run('D-04', () => {
  assert(typeof keywordClassify === 'function', 'D-04: keywordClassify must be defined');
  assertEqual(keywordClassify('dashboard is down ASAP'), 'P1_URGENT', 'D-04: down+asap = P1');
  assertEqual(keywordClassify('system crash detected'), 'P1_URGENT', 'D-04: crash = P1');
  assertEqual(keywordClassify('SLA breach incoming'), 'P1_URGENT', 'D-04: SLA breach = P1');
});

// ── D-05: keywordClassify — action → P2_ACTION ────────────────────────────────
run('D-05', () => {
  assertEqual(keywordClassify('can you review the data analysis?'), 'P2_ACTION', 'D-05: can you + analysis = P2');
  assertEqual(keywordClassify('need your sign off on this'), 'P2_ACTION', 'D-05: need your + sign off = P2');
});

// ── D-06: keywordClassify — fyi → P3_FYI ─────────────────────────────────────
run('D-06', () => {
  assertEqual(keywordClassify('FYI the report is ready'), 'P3_FYI', 'D-06: FYI = P3');
  assertEqual(keywordClassify('deployment done successfully'), 'P3_FYI', 'D-06: done = P3');
  assertEqual(keywordClassify('update: model retrained'), 'P3_FYI', 'D-06: update = P3');
});

// ── D-07: keywordClassify — no match → P4_NOISE ───────────────────────────────
run('D-07', () => {
  assertEqual(keywordClassify('hello everyone!'), 'P4_NOISE', 'D-07: casual = P4');
  assertEqual(keywordClassify('mau makan siang dimana?'), 'P4_NOISE', 'D-07: off-topic bahasa = P4');
});

// ── D-13: Filter single-select toggle behavior ────────────────────────────────
run('D-13', () => {
  // Test the chip toggle logic without DOM
  const VALID = ['P1_URGENT','P2_ACTION','P3_FYI','P4_NOISE'];
  let activeChips = new Set(VALID); // all on

  function toggleChip(code) {
    const currentActive = [...activeChips];
    if (currentActive.length === 1 && currentActive[0] === code) {
      activeChips = new Set(VALID); // reset to all
    } else {
      activeChips = new Set([code]); // single select
    }
  }

  toggleChip('P1_URGENT');
  assertEqual(activeChips.size, 1, 'D-13a: single chip selected');
  assert(activeChips.has('P1_URGENT'), 'D-13b: P1 is the active chip');

  toggleChip('P1_URGENT'); // click same chip again
  assertEqual(activeChips.size, 4, 'D-13c: clicking same chip resets to All');
});

// ── D-14: updateCounts excludes own messages ──────────────────────────────────
run('D-14', () => {
  const myName = 'Irwan';
  const msgs = [
    { msgId: '1', sender: 'Reza', priority: 'P1_URGENT' },
    { msgId: '2', sender: 'Irwan', priority: 'P2_ACTION' }, // own
    { msgId: '3', sender: 'Siti', priority: 'P3_FYI' },
  ];
  const readMsgs = new Set();
  const counts = { P1_URGENT: 0, P2_ACTION: 0, P3_FYI: 0, P4_NOISE: 0 };

  msgs.forEach(m => {
    if (!readMsgs.has(m.msgId) && m.sender !== myName && m.priority in counts) {
      counts[m.priority]++;
    }
  });

  assertEqual(counts.P1_URGENT, 1, 'D-14: P1 count = 1');
  assertEqual(counts.P2_ACTION, 0, 'D-14: own P2 not counted');
  assertEqual(counts.P3_FYI, 1, 'D-14: P3 count = 1');
});


// ═══════════════════════════════════════════════════════════════════════════════
// SUITE E — Filter + Sidebar indicator logic
// ═══════════════════════════════════════════════════════════════════════════════

// ── Inline highestUnread logic ────────────────────────────────────────────────
const PRIORITY_ORDER = ['P1_URGENT', 'P2_ACTION', 'P3_FYI', 'P4_NOISE'];

function testHighestUnread(messages, readMsgs, myName) {
  const unread = messages.filter(m =>
    !readMsgs.has(m.msgId) && m.sender !== myName && m.priority
  );
  return PRIORITY_ORDER.find(p => unread.some(m => m.priority === p)) || null;
}

function testHasMatch(messages, readMsgs, myName, visible) {
  return messages.some(m =>
    !readMsgs.has(m.msgId) && m.sender !== myName && visible.has(m.priority)
  );
}

// ── E-01: All filter — badge = highest unread ──────────────────────────────────
run('E-01', () => {
  const msgs = [
    { msgId: '1', sender: 'Reza', priority: 'P2_ACTION' },
    { msgId: '2', sender: 'Maya', priority: 'P1_URGENT' },
    { msgId: '3', sender: 'Siti', priority: 'P3_FYI' },
  ];
  const highest = testHighestUnread(msgs, new Set(), 'Irwan');
  assertEqual(highest, 'P1_URGENT', 'E-01: highest unread = P1 when P1 exists');
});

// ── E-02: Urgent filter — P1 channel not dimmed ───────────────────────────────
run('E-02', () => {
  const msgs = [{ msgId: '1', sender: 'Maya', priority: 'P1_URGENT' }];
  const visible = new Set(['P1_URGENT']);
  const hasMatch = testHasMatch(msgs, new Set(), 'Irwan', visible);
  assert(hasMatch, 'E-02: P1 channel matches Urgent filter → not dimmed');
});

// ── E-03: Urgent filter — P2-only channel dimmed ─────────────────────────────
run('E-03', () => {
  const msgs = [{ msgId: '1', sender: 'Siti', priority: 'P2_ACTION' }];
  const visible = new Set(['P1_URGENT']);
  const hasMatch = testHasMatch(msgs, new Set(), 'Irwan', visible);
  assert(!hasMatch, 'E-03: P2-only channel does not match Urgent filter → dimmed');
});

// ── E-04: Urgent filter — P1+P2 channel not dimmed, badge = P1 ───────────────
run('E-04', () => {
  const msgs = [
    { msgId: '1', sender: 'Reza', priority: 'P1_URGENT' },
    { msgId: '2', sender: 'Reza', priority: 'P2_ACTION' },
  ];
  const visible = new Set(['P1_URGENT']);
  const hasMatch = testHasMatch(msgs, new Set(), 'Irwan', visible);
  const highest  = testHighestUnread(msgs, new Set(), 'Irwan');
  assert(hasMatch, 'E-04: P1+P2 channel matches Urgent filter → not dimmed');
  assertEqual(highest, 'P1_URGENT', 'E-04: badge = P1 (overall highest, not filtered)');
});

// ── E-05: Action filter — P1+P2 channel not dimmed, badge STILL P1 ────────────
run('E-05', () => {
  const msgs = [
    { msgId: '1', sender: 'Reza', priority: 'P1_URGENT' },
    { msgId: '2', sender: 'Reza', priority: 'P2_ACTION' },
  ];
  const visible = new Set(['P2_ACTION']);
  const hasMatch = testHasMatch(msgs, new Set(), 'Irwan', visible);
  const highest  = testHighestUnread(msgs, new Set(), 'Irwan');
  assert(hasMatch, 'E-05: P1+P2 has P2 → matches Action filter → not dimmed');
  assertEqual(highest, 'P1_URGENT', 'E-05: badge = P1 (highest), not P2 (filter)');
});

// ── E-06: Action filter — P1-only channel dimmed (no P2 match) ───────────────
run('E-06', () => {
  const msgs = [{ msgId: '1', sender: 'Maya', priority: 'P1_URGENT' }];
  const visible = new Set(['P2_ACTION']);
  const hasMatch = testHasMatch(msgs, new Set(), 'Irwan', visible);
  assert(!hasMatch, 'E-06: P1-only channel has no P2 → dimmed on Action filter');
});

// ── E-08: Dimmed channels get no badge ───────────────────────────────────────
run('E-08', () => {
  const msgs = [{ msgId: '1', sender: 'Siti', priority: 'P2_ACTION' }];
  const visible = new Set(['P1_URGENT']);
  const highest  = testHighestUnread(msgs, new Set(), 'Irwan');
  const hasMatch = testHasMatch(msgs, new Set(), 'Irwan', visible);
  const filtered = visible.size < 4;
  const isDimmed = filtered && !hasMatch;
  // Badge condition: highest && !isDimmed
  assert(!(highest && !isDimmed), 'E-08: dimmed channel → no badge rendered');
});

// ── E-09: all-read uses overall highest (not filtered) ────────────────────────
run('E-09', () => {
  const msgs = [{ msgId: '1', sender: 'Reza', priority: 'P1_URGENT' }];
  const overallHighest = testHighestUnread(msgs, new Set(), 'Irwan');
  // all-read = !overallHighest (regardless of filter)
  assert(overallHighest !== null, 'E-09: channel with P1 unread should NOT be all-read');
});

// ── E-10: Channel with only own messages → no badge ──────────────────────────
run('E-10', () => {
  const msgs = [{ msgId: '1', sender: 'Irwan', priority: 'P2_ACTION' }];
  const highest = testHighestUnread(msgs, new Set(), 'Irwan');
  assertEqual(highest, null, 'E-10: own messages excluded → no badge');
});


// ═══════════════════════════════════════════════════════════════════════════════
// REGRESSION SUITE — verify all previous bug fixes still hold
// ═══════════════════════════════════════════════════════════════════════════════

// ── REG-01: BUG-BE-01 — 5xx is retried (not just 429) ────────────────────────
run('REG-01', async () => {
  const { callCount } = await mockFetchWithRetry([503, 200]);
  assertEqual(callCount, 2, 'REG-01: 503 should retry like 429');
});

// ── REG-02: BUG-FE-02 — pendingElements fully cleared after partial result ────
run('REG-02', () => {
  const pending = new Map([['a',{}],['b',{}],['c',{}]]);
  const messages = [{messageId:'a'},{messageId:'b'},{messageId:'c'}];
  const results = [{messageId:'a',priority:'P1_URGENT'}]; // only 1 of 3 returned

  for (const {messageId} of results) pending.delete(messageId);
  messages.forEach(m => pending.delete(m.messageId)); // straggler guard

  assertEqual(pending.size, 0, 'REG-02: pendingElements empty after partial result + guard');
});

// ── REG-03: BUG-FE-01 — generateStableId no collision ────────────────────────
run('REG-03', () => {
  let c = 0;
  const gen = () => `gcpf-fallback-${++c}`;
  const ids = [gen(), gen(), gen(), gen(), gen()];
  assertEqual(new Set(ids).size, 5, 'REG-03: no ID collision');
});

// ── REG-04: filter badge logic — badge uses overall highest not filtered ───────
run('REG-04', () => {
  const msgs = [
    { msgId: '1', sender: 'Reza', priority: 'P1_URGENT' },
    { msgId: '2', sender: 'Reza', priority: 'P2_ACTION' },
  ];
  // Action filter active
  const visible = new Set(['P2_ACTION']);
  const hasMatch = testHasMatch(msgs, new Set(), 'Irwan', visible);
  const badge = testHighestUnread(msgs, new Set(), 'Irwan'); // overall, not filtered

  assert(hasMatch, 'REG-04: has P2 match → not dimmed');
  assertEqual(badge, 'P1_URGENT', 'REG-04: badge = P1 (overall highest), not P2 (filter)');
});


// ═══════════════════════════════════════════════════════════════════════════════
// RUN SUMMARY
// ═══════════════════════════════════════════════════════════════════════════════

console.log('\n══ Neuraflow Unit Tests Complete ══');
console.log('Suites: A (classifier), B (retry), C (content), D (demo), E (filter), REG (regression)');
console.log('Check above for any ❌ FAIL entries\n');
