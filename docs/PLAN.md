# Build Plan — GChat Priority Filter

> Execution roadmap. Check off tasks as you go. Each phase should be independently testable.

---

## Phase 1 — Foundation (Day 1)
Goal: Extension loads, connects to Chrome, reads API key.

- [x] **1.1** Create `manifest.json` (MV3, permissions: `activeTab`, `storage`, `scripting`)
- [x] **1.2** Create placeholder `src/background/service-worker.js`
- [x] **1.3** Create placeholder `src/content/content.js` + `content.css`
- [x] **1.4** Create `src/popup/popup.html` — settings page for API key input
- [x] **1.5** Create `src/utils/storage.js` — `getApiKey()`, `setApiKey()`, `getOverrides()`, `setOverride()`
- [ ] **1.6** Load extension in Chrome (`chrome://extensions` → Load unpacked) — confirm no errors
- [ ] **1.7** Verify API key saves/loads from `chrome.storage.local`

**Test:** Open Google Chat. Extension icon appears. API key can be saved in popup.

---

## Phase 2 — DOM Parsing (Day 2, morning)
Goal: Extension reads Google Chat messages in real time.

- [x] **2.1** In `content.js`, implement `MutationObserver` on `document.body`
- [x] **2.2** Write `parseMessages()` — extract `messageId`, `sender`, `text` (max 200 chars), `timestamp`
- [x] **2.3** Deduplicate already-processed messages via a `Set` of seen `messageId`s
- [x] **2.4** `console.log` parsed messages to verify correct extraction
- [x] **2.5** Handle edge cases: empty messages, image-only, system messages (skip these)

**Test:** Open Google Chat, send test messages, confirm they appear correctly parsed in DevTools console.

---

## Phase 3 — AI Classification (Day 2, afternoon)
Goal: Messages get classified by DeepSeek API.

- [x] **3.1** In `src/utils/classifier.js`, write `buildPrompt(messages[])` — batch format per SPECS
- [x] **3.2** Write `parseResponse(text)` — split response by line, validate each code
- [x] **3.3** In `service-worker.js`, write `classifyBatch(messages[])` — calls DeepSeek API
- [x] **3.4** Implement retry logic — 1 retry on network error, timeout 5s
- [x] **3.5** Cache classification results in `Map` keyed by `messageId` (session-scoped)
- [x] **3.6** `content.js` sends batches of ≤10 messages to service worker via `chrome.runtime.sendMessage`

**Test:** Messages classified and result logged. Verify correct P-codes returned.

---

## Phase 4 — Badge Injection (Day 3, morning)
Goal: Priority badges appear inline in Google Chat UI.

- [x] **4.1** In `content.css`, define `.gcpf-badge` and all variant classes (see CLAUDE.md UI Spec)
- [x] **4.2** In `content.js`, write `injectBadge(messageEl, priority)` — append badge after sender name
- [x] **4.3** Add `.gcpf-highlight--p1` class to P1 message rows (red left border)
- [x] **4.4** Show loading state (⏳ spinner) while waiting for API
- [x] **4.5** On API failure, inject neutral ⚪ badge — never crash or leave blank
- [x] **4.6** Badges must not break GChat layout — use `display: inline-flex`, no absolute positioning

**Test:** Open GChat, see badges on messages within 2s. P1 messages have red highlight.

---

## Phase 5 — Filter Popup (Day 3, afternoon)
Goal: User can filter messages by priority from the extension popup.

- [x] **5.1** Build `popup.html` filter panel — checkboxes for P1/P2/P3/P4
- [x] **5.2** `popup.js` sends filter state to `content.js` via `chrome.tabs.sendMessage`
- [x] **5.3** `content.js` handles filter message — hide/show message rows by priority class
- [x] **5.4** Persist filter state in `chrome.storage.session` (reset on browser close)
- [x] **5.5** Show message count per priority level in popup (e.g., "🔴 Urgent (3)")

**Test:** Toggle P4 off → noise messages hidden. Toggle back → visible again.

---

## Phase 6 — Manual Override (Day 4, morning)
Goal: User can correct wrong classifications.

- [x] **6.1** Add hover state on badges — show "✏️ Change" button on hover
- [x] **6.2** Click → show dropdown with P1/P2/P3/P4 options
- [x] **6.3** On select, update badge class and persist override via `storage.js`
- [x] **6.4** On page reload, re-apply overrides from storage

**Test:** Change a P3 to P1 → badge updates → highlight appears → persists after scroll.

---

## Phase 7 — Privacy & Polish (Day 4, afternoon)
Goal: Production-ready, privacy-safe, no console errors.

- [x] **7.1** Audit all API calls — verify message text truncated to 200 chars
- [x] **7.2** Verify no message content written to `chrome.storage` (only overrides by messageId)
- [x] **7.3** Add settings tab in popup — API key field, enable/disable toggle
- [x] **7.4** Handle GChat DOM changes gracefully — catch selector errors, log warnings only
- [x] **7.5** Remove all `console.log` debug statements (keep `console.warn` / `console.error`)
- [ ] **7.6** Run through Testing Checklist in `CLAUDE.md` ← manual

---

## Phase 8 — Demo & Submission (Day 5)
Goal: Submit to challenge.

- [ ] **8.1** Record a short screen recording demo (GChat → messages appear → badges → filter) ← manual
- [x] **8.2** Prepare submission HTML output → `docs/SUBMISSION.html`
- [ ] **8.3** Write the prompt used for classification (from CLAUDE.md) in submission form ← manual
- [ ] **8.4** Submit to https://bit.ly/AstroPersonalAI before 1 Jun 2026 ← manual

---

## Dependency Order

```
Phase 1 → Phase 2 → Phase 3 ─┐
                               ├→ Phase 4 → Phase 5 → Phase 6 → Phase 7 → Phase 8
                               └→ (parallel OK)
```
