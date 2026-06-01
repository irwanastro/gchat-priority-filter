# GChat Priority Filter — Test Plan
> **Version:** 1.0 · **Date:** June 2026 · **Author:** Neuraflow QA  
> **Scope:** Full classification flow — DOM observation → AI classification → badge → filter → sidebar

---

## 1 · Test Scope

| Layer | Files Under Test |
|---|---|
| Prompt Builder | `src/utils/classifier.js` |
| API + Retry | `src/background/service-worker.js` |
| DOM Observer | `src/content/content.js` |
| Storage | `src/utils/storage.js` |
| Demo End-to-End | `docs/SUBMISSION.html` |

---

## 2 · Test Suites

### Suite A — `classifier.js` Unit Tests

| ID | Test Case | Input | Expected | Priority |
|---|---|---|---|---|
| A-01 | `parseResponse` — valid codes | `"P1_URGENT\nP3_FYI"`, n=2 | `['P1_URGENT','P3_FYI']` | P1 |
| A-02 | `parseResponse` — fewer lines than expected | `"P1_URGENT\nP3_FYI"`, n=4 | `['P1_URGENT','P3_FYI','P3_FYI','P3_FYI']` | P1 |
| A-03 | `parseResponse` — invalid code defaults to P3_FYI | `"P1_URGENT\nUNKNOWN\nP4_NOISE"`, n=3 | `['P1_URGENT','P3_FYI','P4_NOISE']` | P1 |
| A-04 | `parseResponse` — numbered response `"1. P1_URGENT"` | `"1. P1_URGENT\n2. P4_NOISE"`, n=2 | `['P1_URGENT','P4_NOISE']` (strip prefix) | P1 |
| A-05 | `parseResponse` — empty response | `""`, n=3 | `['P3_FYI','P3_FYI','P3_FYI']` | P2 |
| A-06 | `parseResponse` — whitespace-only lines | `"P1_URGENT\n   \nP4_NOISE"`, n=3 | `['P1_URGENT','P3_FYI','P4_NOISE']` | P2 |
| A-07 | `buildPrompt` — `[MENTIONED]` prepended when `@firstName` in text | msgs with `@Irwan`, userName=`Irwan` | Line starts with `[MENTIONED]` | P1 |
| A-08 | `buildPrompt` — no `[MENTIONED]` without mention | msgs without `@Irwan`, userName=`Irwan` | No `[MENTIONED]` tag | P1 |
| A-09 | `buildPrompt` — mention detection is case-insensitive | text=`@irwan can you check?` | `[MENTIONED]` prepended | P1 |
| A-10 | `buildPrompt` — text truncated to 200 chars | msg.text of 300 chars | Prompt line ≤ ~215 chars | P1 |
| A-11 | `buildPrompt` — empty userName skips mention detection | msgs with `@Irwan`, userName=`""` | No `[MENTIONED]` tag | P2 |
| A-12 | `buildSystemPrompt` — generic when no profile | `{}` | Contains "quick commerce operations team" | P1 |
| A-13 | `buildSystemPrompt` — personalized when name set | `{name:'Irwan', title:'Analyst', team:'BX', scope:'recommendations'}` | Contains "personal message priority classifier for Irwan" | P1 |
| A-14 | `buildSystemPrompt` — scope included in personalized prompt | `{name:'Irwan', scope:'fraud detection'}` | Contains "fraud detection" in output | P2 |
| A-15 | `buildSystemPrompt` — generic when all fields empty strings | `{name:'',title:'',team:'',scope:''}` | Returns GENERIC prompt | P1 |

---

### Suite B — `service-worker.js` Integration Tests

| ID | Test Case | Setup | Expected | Priority |
|---|---|---|---|---|
| B-01 | Missing API key → P4_NOISE fallback | `DEFAULT_API_KEY = ''` | All messages return P4_NOISE; `gcpf_api_status = 'no_key'` written to session storage | P1 |
| B-02 | HTTP 401 → invalid_key status + throw | Mock fetch returns `{status:401}` | `gcpf_api_status = 'invalid_key'`; error thrown; catch returns P4_NOISE | P1 |
| B-03 | HTTP 429 → retry after 3s | Mock fetch: first call 429, second call 200+valid response | One retry occurs; final result is valid classification | P1 |
| B-04 | HTTP 500 → retry after 3s | Mock fetch: first call 500, second call 200+valid response | One retry occurs; final result is valid classification | P1 |
| B-05 | HTTP 500 twice → P4_NOISE fallback | Mock fetch: both calls return 500 | No more retries; catch block returns P4_NOISE | P1 |
| B-06 | Network timeout (AbortError) → retry | Mock fetch: first call throws AbortError, second call succeeds | Retry fires; valid result returned | P1 |
| B-07 | Network timeout twice → throw | Mock fetch: both calls throw AbortError | Error propagates; catch returns P4_NOISE | P2 |
| B-08 | Cache hit → no API call | Classify same messageId twice | Second call returns cached result; fetch called only once | P2 |
| B-09 | Mixed cached + uncached batch | 5 cached + 5 uncached messages | API called with 5 only; total 10 results returned | P2 |
| B-10 | Batch of 10 messages → single API call | 10 messages in one batch | 1 fetch call; 10 results | P1 |
| B-11 | `return true` in message listener | Send `CLASSIFY_BATCH` async | `sendResponse` called after await; no "channel closed" error | P1 |
| B-12 | 401 does NOT retry | Mock: 401 on first call | No second fetch call; error thrown immediately | P2 |

---

### Suite C — `content.js` Unit Tests

| ID | Test Case | Setup | Expected | Priority |
|---|---|---|---|---|
| C-01 | `seenIds` dedup prevents re-classification | Mark message ID as seen; scan again | Same element not added to pendingQueue | P1 |
| C-02 | `data-gcpf-seen` attribute prevents re-discovery | Set `data-gcpf-seen="1"` on element | Element not returned by `findMessageElements` | P1 |
| C-03 | `extractText` strips injected badges | Element contains `.gcpf-badge` child | Badge text excluded from returned string | P2 |
| C-04 | `extractText` truncates to 200 chars | Element innerText = 300 chars | Returns exactly 200 chars | P1 |
| C-05 | `isSystemMessage` returns true for separator | Element with `role="separator"` | Returns true; skipped by parseMessage | P2 |
| C-06 | `isSystemMessage` returns true for join notice | Element with aria-label containing "joined" | Returns true; skipped | P2 |
| C-07 | `generateStableId` is unique per call | Call generateStableId() 100 times | All 100 IDs are distinct | P1 |
| C-08 | `flushQueue` enforces ≤10 batch size | 25 messages in pendingQueue | sendBatch called 3 times (10+10+5) | P1 |
| C-09 | `handleResults` applies override from overrideMap | overrideMap has `{msgId: 'P1_URGENT'}`; result says `P3_FYI` | `stampPriority` called with `P1_URGENT` | P1 |
| C-10 | `handleResults` cleans pendingElements | Batch of 5 sent; only 3 results returned | `pendingElements` is empty after call | P1 |
| C-11 | `stampPriority` skips disconnected elements | Element not in DOM | No error thrown; data attribute not set | P2 |
| C-12 | `seenIds` eviction at 1000 cap | Add 1001 IDs | Size stays at 1000; oldest ID removed from Set | P2 |
| C-13 | `sendBatch` fallback on `lastError` | Mock `chrome.runtime.lastError` is set | All messages fall back to P4_NOISE | P1 |
| C-14 | `debounce` delays execution | Call debounced fn 5 times rapidly | fn executes exactly once after delay | P2 |

---

### Suite D — `SUBMISSION.html` End-to-End Tests

| ID | Test Case | Steps | Expected | Priority |
|---|---|---|---|---|
| D-01 | Demo loads with pre-read messages | Open SUBMISSION.html | OPS_HISTORY messages in read state; SAMPLES not yet classified (loading state) | P1 |
| D-02 | Unread separator appears on initial load | Open SUBMISSION.html | Separator appears above first SAMPLE message in ops-analytics | P1 |
| D-03 | Demo mode classifies without API key | No API key; click "+ Add More Samples" | Messages get dummyPriority or keywordClassify result after ~1s | P1 |
| D-04 | keywordClassify — urgent keywords → P1 | Type "dashboard is down ASAP" | Returns P1_URGENT | P1 |
| D-05 | keywordClassify — action keywords → P2 | Type "can you review this PR?" | Returns P2_ACTION | P1 |
| D-06 | keywordClassify — fyi keywords → P3 | Type "FYI deployment done" | Returns P3_FYI | P1 |
| D-07 | keywordClassify — no keywords → P4 | Type "hello everyone!" | Returns P4_NOISE | P2 |
| D-08 | Switch channel → marks previous as read | Open ops-analytics, switch to dm-reza | Separator gone when returning to ops-analytics | P1 |
| D-09 | Unread separator stays on same channel | Stay on ops-analytics, don't switch | Separator still present | P1 |
| D-10 | Filter "Urgent" — only P1 channels show badge | Click Urgent chip | P2-only channels dimmed with no badge; P1 channels show 🔴 | P1 |
| D-11 | Filter "Action" — P1+P2 channel keeps 🔴 badge | Reza has P1+P2 unread; click Action filter | Reza not dimmed; badge shows 🔴 (highest, not Action) | P1 |
| D-12 | Filter reset — All button restores all channels | Filter to Urgent, click All | All channels restored, no dimming | P2 |
| D-13 | Single-select chip toggle — click same chip twice → resets to All | Click Urgent twice | First click: Urgent only; second click: All restored | P2 |
| D-14 | Unread counts exclude own messages | Send own message; check counts | Own message not counted in any priority chip | P2 |
| D-15 | Override menu — click badge shows options | Hover + click a badge | Dropdown shows 4 options; current priority highlighted | P2 |
| D-16 | Override menu — change updates badge + sidebar | Change P3 → P1 via override menu | Badge updates; sidebar indicator for channel updates | P2 |
| D-17 | Settings profile saves and restores | Save name="Irwan"; reload | Name field still "Irwan" on reload | P2 |
| D-18 | callAPI timeout — AbortError falls back to P4_NOISE | Mock fetch that never resolves; API key set | After 5s, messages get P4_NOISE | P2 |
| D-19 | Mentions shortcut — aggregates @mentions | Load demo; click Mentions | Only messages containing "@Irwan" shown | P2 |
| D-20 | Starred shortcut — aggregates P1 messages | Load demo; click Starred | Only P1_URGENT messages across all channels shown | P2 |

---

### Suite E — Filter + Sidebar Indicator Tests

| ID | Test Case | Expected | Priority |
|---|---|---|---|
| E-01 | All filter active — all channels show badge (highest unread) | Each channel badge = highest priority unread from others | P1 |
| E-02 | Urgent filter — channel with P1 only → not dimmed, 🔴 badge | hasMatch=true, badge=🔴 | P1 |
| E-03 | Urgent filter — channel with P2 only → dimmed, no badge | hasMatch=false, isDimmed=true | P1 |
| E-04 | Urgent filter — channel with P1+P2 → not dimmed, 🔴 badge | hasMatch=true (P1 exists), badge=🔴 | P1 |
| E-05 | Action filter — channel with P1+P2 → not dimmed, 🔴 badge | hasMatch=true (P2 exists), badge=🔴 (highest still P1) | P1 |
| E-06 | Action filter — channel with P1 only → dimmed, no badge | hasMatch=false, isDimmed=true | P1 |
| E-07 | Current channel never dimmed regardless of filter | currentChannel with P4 only, Urgent filter active | Not dimmed; no badge (no P1 unread) | P1 |
| E-08 | Badge not shown on dimmed channel | Any dimmed channel | `isDimmed=true` → no `.ch-ind` element appended | P1 |
| E-09 | all-read styling uses overall highest (not filtered) | Channel with P1 unread; FYI filter active | `all-read` class NOT applied (has unread); `dimmed` applied | P2 |
| E-10 | Channel with only own messages → no badge | DM where only Irwan has sent messages | No badge, `all-read` class applied | P2 |

---

## 3 · Edge Cases to Verify Manually

| Scenario | What to Check |
|---|---|
| GChat DOM update mid-session | Extension still classifies new messages; no console errors |
| 11 messages arrive simultaneously | Two batches sent: 10 + 1; both classified |
| Same message re-appears in DOM (GChat re-render) | Not re-classified due to `data-gcpf-seen` attribute |
| Override applied before classification | overrideMap wins over AI result |
| API returns extra whitespace or CRLF line endings | `parseResponse` handles correctly |
| User name with multi-part name (e.g., "Irwan Gunawan") | Only first name used for @mention detection |
| Empty profile fields | Generic system prompt used, not personalized |

---

## 4 · Regression Checks (fixes from previous QA round)

| Fix | Regression Test |
|---|---|
| BUG-BE-01: 5xx retry | Mock 500 → should retry once → confirm 2 fetch calls |
| BUG-FE-02: pendingElements cleanup | Send batch of 5, get 3 results → `pendingElements.size` should be 0 |
| BUG-FE-03: callAPI timeout | Mock hanging fetch → confirm P4_NOISE after 5s |
| BUG-FE-04: scroll conflict | `loadSamples` calls `injectUnreadSeparator(false)` → separator in DOM, scrollBottom wins |
| Previous visual bug: `.ch-ind` sizing | No width/height on `.ch-ind` CSS class |
| Filter badge logic | Action filter + Reza (P1+P2) → badge is 🔴, not 🟡 |

---

## 5 · Out of Scope

- GChat live DOM testing (requires Chrome + extension installed + Google account)
- API key validity testing against real DeepSeek endpoint
- Performance profiling (covered by TRD section 11 budgets)
- Cross-browser testing (Chrome only per requirements)
