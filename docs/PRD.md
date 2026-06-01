# GChat Priority Filter — Product Requirements Document

> **Status:** Final · v2.0 · June 2026

| Field | Value |
|---|---|
| Author | Irwan Gunawan |
| Role | Data Analyst, Quick Commerce — Buyer Experience Team |
| Target Platform | Chrome Extension (Manifest V3) |
| AI Engine | DeepSeek API (deepseek-chat / V3) |
| Submission Deadline | 1 June 2026 |
| Repository | gchat-priority-filter |

---

## 1 · Problem Statement

### Context

As a Lead Data Analyst owning buyer experience at a quick commerce app — recommendation systems, search ranking, campaigns, marketing, customer segmentation, and fraud — I sit at the intersection of many teams and stakeholders. On a typical day I receive **~500 messages across ~20 different contexts**: product discussions, data requests, campaign performance alerts, A/B test results, fraud flags, and general team chatter, all arriving in Google Chat simultaneously.

### Core Problem

Google Chat has no priority layer. Every message — a CVR incident that needs immediate action and a lunch invitation — looks identical in the sidebar. The only signal is bold text for unread, which says nothing about urgency.

This forces a manual triage loop:
1. Open each thread
2. Read enough to assess urgency
3. Decide whether to respond now or later
4. Repeat across 20+ active threads

This loop happens many times per day, across every context switch, and it compounds.

### Quantified Impact

| Pain Point | Estimated Cost |
|---|---|
| Manual triage time | ~45–60 min/day |
| P1 alerts missed or delayed | High risk: CVR drops, pipeline failures, fraud spikes |
| Context switching overhead | 15–20 min/recovery per switch (Gloria Mark, UC Irvine) |
| Meeting under-preparation | Data requests buried in noise arrive too late to act on |

### Who Else Has This Problem

This is not unique to data analysts. Anyone whose primary work communication runs through Google Chat and who receives high message volume across multiple spaces faces the same triage problem: ops leads, product managers, engineering leads, support managers. The tool is built for a data analyst's domain knowledge but generalizable to any high-volume Google Chat user.

---

## 2 · Objectives

### Primary Objective
Build a Chrome Extension that automatically classifies Google Chat messages by priority using AI, and surfaces priority indicators in the sidebar — so users can decide which conversation to open first, without touching the chat view itself.

### Design Principles
1. **Non-intrusive** — classification lives in the sidebar and popup, never inside the GChat message thread
2. **Privacy-first** — no full message content leaves the browser; only truncated snippets reach the AI API
3. **Graceful degradation** — if the AI API fails, the extension fails silently with a safe default
4. **Personalized** — classification is relative to the user's role, team, and scope — not generic

---

## 3 · User Persona

**Irwan Gunawan** — Lead Data Analyst, Buyer Experience, Quick Commerce

| Attribute | Detail |
|---|---|
| Daily message volume | ~500 messages/day across 20+ spaces and DMs |
| Primary domains | Recommendation system, search ranking, campaigns, fraud, customer segmentation |
| Pain points | Buried P1 alerts, time lost to triage, broken focus blocks |
| Tech comfort | High — comfortable with Chrome extensions, APIs, developer tools |
| Context | Jakarta-based, mix of English and Bahasa Indonesia messages |

**Secondary Persona:** Any knowledge worker in a high-volume Google Chat environment — ops lead, PM, engineering manager — who needs to triage before they can respond.

---

## 4 · Priority Classification Framework

| Level | Code | Badge | Definition | Quick Commerce Examples |
|---|---|---|---|---|
| 🔴 Urgent | `P1_URGENT` | 🔴 Urgent | Requires action **now**. Active incident, SLA breach, system down, direct escalation to the user. | "Orders stuck in pending", "Dashboard 500ing", "CVR drop 22% last hour", "ASAP fraud spike" |
| 🟡 Action Needed | `P2_ACTION` | 🟡 Action | Requires a response or decision **today**. Time-sensitive but not critical. | "Can you pull GMV breakdown?", "Need sign-off on promo logic", "A/B test reached significance — ship?" |
| 🟢 FYI | `P3_FYI` | 🟢 FYI | Informational. Worth reading when available but no action required. | "Weekly KPI deck attached", "Model retrained, precision +4%", "Pipeline completed" |
| ⚪ Noise | `P4_NOISE` | ⚪ Noise | Social, off-topic, casual — unrelated to work tasks. | "Anyone wants lunch?", "Happy birthday!", weekend plans |

### Classification Rules for Personalized Mode

When a user profile is set, classification is relative to the user's scope:

- A "dashboard is down" message classifies as **P1** for the dashboard owner, **P3** for everyone else
- An `@mention` elevates attention but does NOT automatically raise priority — content still determines the level
- A casual `@mention` ("@Irwan have a great weekend!") → P4, not P1
- A message about a domain outside the user's scope (e.g., rider logistics for a buyer-experience analyst) → P3 at most

---

## 5 · Functional Requirements

### 5.1 — Message Classification

| ID | Requirement |
|---|---|
| F-01 | System SHALL classify each incoming message into exactly one of: `P1_URGENT`, `P2_ACTION`, `P3_FYI`, `P4_NOISE` |
| F-02 | Classification SHALL be performed in batches of ≤10 messages per API call |
| F-03 | Message text sent to API SHALL be truncated to 200 characters maximum |
| F-04 | System SHALL detect `@firstName` mentions and prepend `[MENTIONED]` tag to the message before classification |
| F-05 | On API failure (network error, 5xx), system SHALL retry once after 3 seconds then fall back to `P4_NOISE` |
| F-06 | On invalid API key (401), system SHALL show a warning in the popup — no crash |
| F-07 | On rate limit (429), system SHALL retry once after 3 seconds then fall back to `P4_NOISE` |
| F-08 | On unparseable API response, system SHALL default to `P3_FYI` |
| F-09 | Already-classified messages SHALL NOT be re-classified on DOM re-render |
| F-10 | System SHALL support a generic (no profile) and personalized (with profile) system prompt |

### 5.2 — Sidebar Priority Indicators

| ID | Requirement |
|---|---|
| F-11 | Each channel/DM in the sidebar SHALL display a priority badge (🔴🟡🟢⚪) indicating the **highest unread priority** among unread messages from other users |
| F-12 | Sidebar badge SHALL update within 2 seconds of a message being classified |
| F-13 | Own messages SHALL NOT contribute to the sidebar badge calculation |
| F-14 | When all unread messages in a channel are read, the sidebar badge SHALL be removed |
| F-15 | When a filter is active, channels with no unread messages matching the filter SHALL be visually dimmed |
| F-16 | The currently active channel SHALL never be dimmed regardless of filter state |

### 5.3 — Unread Separator

| ID | Requirement |
|---|---|
| F-17 | When opening a channel with unread messages, the system SHALL inject an "Unread" separator line above the first unread message |
| F-18 | The separator SHALL scroll into view automatically when the channel is opened |
| F-19 | The separator SHALL remain visible for the entire session in that channel (does not auto-dismiss) |
| F-20 | When the user leaves the channel (switches to another), all messages in the channel SHALL be marked as read |
| F-21 | On returning to a previously-visited channel, no separator SHALL appear — all messages are considered read |
| F-22 | New messages received while the user is in the channel SHALL appear below the separator (already read context) |

### 5.4 — Priority Filter

| ID | Requirement |
|---|---|
| F-23 | The popup SHALL display four filter chips: Urgent / Action / FYI / Noise, each with a real-time unread count |
| F-24 | Clicking a chip SHALL enter single-select mode: only that priority is "active", others dim |
| F-25 | Clicking the same chip again while it's the only active one SHALL reset to "All" (all chips active) |
| F-26 | "All" button SHALL always reset all chips to active |
| F-27 | Unread counts SHALL include messages from all channels, not just the current channel |
| F-28 | Unread counts SHALL exclude own messages and already-read messages |
| F-29 | Filter state SHALL affect the sidebar indicators and channel dimming — it SHALL NOT hide messages inside the chat view |

### 5.5 — Manual Override

| ID | Requirement |
|---|---|
| F-30 | In the demo/popup, hovering over a priority badge SHALL reveal an edit affordance (✏️) |
| F-31 | Clicking the badge SHALL show a dropdown menu with all four priority options |
| F-32 | The current priority SHALL be visually highlighted in the dropdown |
| F-33 | Selecting a new priority SHALL immediately update the badge, the channel store, and the sidebar indicator |
| F-34 | Overrides SHALL persist for the duration of the browser session |

### 5.6 — User Profile & Personalization

| ID | Requirement |
|---|---|
| F-35 | Settings panel SHALL allow the user to input: Name, Title, Team, Scope (free-text, their domains/systems) |
| F-36 | Name field SHALL be used for `@mention` detection (first-name match, case-insensitive) |
| F-37 | Profile SHALL be stored in `localStorage` (demo) / `chrome.storage.local` (extension) and restored on load |
| F-38 | When a profile is set, the AI SHALL receive a personalized system prompt that classifies from the user's perspective |
| F-39 | When no profile is set, the AI SHALL receive a generic team-level system prompt |
| F-40 | Saving the profile SHALL take effect on the next classification batch — already-classified messages are not re-classified |

### 5.7 — Shortcuts & Navigation (Demo)

| ID | Requirement |
|---|---|
| F-41 | **Home** shortcut SHALL navigate to the primary channel (`#ops-analytics`) |
| F-42 | **Mentions** shortcut SHALL aggregate all messages across all channels that contain `@userName` and display them in a virtual view |
| F-43 | **Starred** shortcut SHALL aggregate all `P1_URGENT` messages across channels |
| F-44 | Mention badge count in sidebar SHALL reflect the total number of `@mention` messages across all channels |

---

## 6 · Non-Functional Requirements

### Performance
- Classification badge MUST appear within **2 seconds** of a message entering the viewport
- Batch API calls MUST complete within **5 seconds**; timeout triggers a single retry then fallback
- MutationObserver callback MUST not block the main thread — classification is async

### Privacy & Security
- Message text MUST be truncated to **200 characters** before any API call
- Message content MUST NOT be written to any persistent storage (only message IDs for deduplication)
- API key MUST only be sent to `api.deepseek.com` — no other endpoint
- No telemetry, no analytics, no third-party scripts

### Compatibility
- Chrome 114+ (Manifest V3 service worker support)
- Requires active Google Chat session at `chat.google.com`
- No build step — vanilla JS, no bundler, no transpiler

### Reliability
- Extension MUST NOT throw uncaught errors in the content script
- On any unhandled exception, default classification to `P4_NOISE` and log a `console.warn`
- Extension MUST NOT mutate or remove existing GChat DOM nodes

---

## 7 · AI System Prompt Design

### Generic Mode (no user profile)

```
You are a message priority classifier for a quick commerce operations team.
Classify each message into exactly ONE category:
- P1_URGENT: Operational incidents, system down, SLA breach, urgent escalation
- P2_ACTION: Requires response or decision today, data requests, approvals
- P3_FYI: Updates, reports, announcements — no action needed
- P4_NOISE: Social, off-topic, casual conversation

Quick commerce context: GMV, orders, riders, dark stores, cancellations,
promotions, dashboards, data pipelines are high-signal keywords.

Reply with ONLY the category code per message, one per line, in order. No explanation.
```

### Personalized Mode (with user profile)

```
You are a personal message priority classifier for {name}, {title} on the {team} team.
Responsibilities: {scope}

Classify from {name}'s perspective:
- P1_URGENT: Time-critical in their domain OR [MENTIONED] + urgent content
- P2_ACTION: Work request in their domain or directed at them OR [MENTIONED] + action content
- P3_FYI: Informational in their field, or urgent issues outside their domain (NOT their P1)
- P4_NOISE: Social/off-topic, or [MENTIONED] + casual content — mention alone does NOT increase priority

Quick commerce context: GMV, orders, riders, dark stores, cancellations, promotions,
dashboards, data pipelines.

Reply with ONLY the category code per message, one per line. No explanation.
```

### User Prompt (per batch)

```
Classify these messages. Reply with one code per line, in order.

1. [MENTIONED] @Irwan can you pull GMV breakdown for yesterday?
2. Dashboard is down — 500 errors on main buyer feed
3. Anyone wants lunch at the new place?
```

### Design Decisions

| Decision | Rationale |
|---|---|
| `[MENTIONED]` tag | Lets the model know the user is directly addressed without exposing full context |
| `max_tokens: 50` | 8 messages × 12 chars per code = ~100 tokens max; 50 is safe with little waste |
| `temperature: 0` | Classification is deterministic — we don't want creative variation |
| Domain keyword list | Quick commerce terminology is niche; without priming, the model defaults to generic office context |
| Mention ≠ priority boost | A social @mention should not trigger P1 — content must justify the priority |

---

## 8 · UX & Interaction Design

### Sidebar State Machine

```
Channel has unread messages
├── Unclassified → no badge (loading state implicit)
├── Classified + unread → badge shows highest priority (🔴 > 🟡 > 🟢 > ⚪)
├── Filter active + no matching unread → channel dimmed (opacity 0.38)
└── All unread read → badge removed, channel label turns gray (all-read state)
```

### Chat Open Flow

```
User opens channel
  ↓
[Old messages] — all previously read
━━━━━━━━━━━━━━ Unread ━━━━━━━━━━━━━━   ← separator injected
[New messages] — unread, priority badges
  ↓
User switches to another channel
  ↓
All messages in previous channel → marked read
Separator → removed on next visit
```

### Filter Chip Behavior

```
Initial state: all chips ON (show all)
  ↓
User clicks 🔴 Urgent chip
  → Single-select: only Urgent is active
  → Other chips dim, sidebar updates
  ↓
User clicks 🔴 Urgent chip again (only active chip)
  → Resets to All
```

### Priority Badge Override Flow

```
User hovers badge → ✏️ appears
  ↓
User clicks → dropdown opens with 4 options, current highlighted
  ↓
User selects new priority
  → Badge updates
  → Channel store updates
  → Sidebar indicators update
  → Dropdown closes
```

---

## 9 · Data Models

### Message Record (in-memory, channelStore)

```javascript
{
  msgId:    string,    // unique ID for deduplication
  sender:   string,    // display name
  text:     string,    // full text (display only — never stored to disk)
  time:     string,    // display timestamp
  priority: string | null,  // P1_URGENT | P2_ACTION | P3_FYI | P4_NOISE | null (pending)
  read:     boolean    // true once user has visited the channel containing this message
}
```

### User Profile (localStorage / chrome.storage.local)

```javascript
{
  name:  string,   // first name — used for @mention detection
  title: string,   // job title — personalizes AI system prompt
  team:  string,   // squad/team name
  scope: string    // free-text: domains and systems the user owns
}
```

### Filter State (runtime only — not persisted)

```javascript
visible: Set<'P1_URGENT' | 'P2_ACTION' | 'P3_FYI' | 'P4_NOISE'>
// All 4 = show all; subset = single-select filter active
```

### Read State (runtime only)

```javascript
readMsgs: Set<msgId>
// Populated when user leaves a channel (markChannelRead)
// Never written to storage
```

---

## 10 · Technical Architecture

### Component Map

```
manifest.json
├── content_scripts: content.js + content.css
│     MutationObserver → parseMessages() → sendMessage(CLASSIFY_BATCH)
│     Receives CLASSIFY_RESULT → stamps data-gcpf-priority on DOM
│     Receives FILTER_UPDATE → updateSidebarIndicators()
│
├── background: service-worker.js
│     Handles CLASSIFY_BATCH → calls DeepSeek API → returns CLASSIFY_RESULT
│     Retry logic: 1 retry on 429/5xx after 3s; fallback P4_NOISE
│     In-memory classification cache keyed by messageId (session-scoped)
│
├── popup: popup.html / popup.js
│     Priority filter chips + unread counts
│     User profile settings form
│     Reads stats via GET_STATS message to content script
│
└── utils/
      classifier.js  — buildPrompt(), buildSystemPrompt(), parseResponse()
      storage.js     — getApiKey(), setApiKey(), getUserContext(), setUserContext()
                       getOverrides(), setOverride()
```

### Message Protocol (Chrome Extension)

| Message Type | Direction | Payload |
|---|---|---|
| `CLASSIFY_BATCH` | content → service-worker | `{ messages: [{msgId, text}] }` |
| `CLASSIFY_RESULT` | service-worker → content | `{ results: [{msgId, priority}] }` |
| `GET_STATS` | popup → content | `{}` |
| `STATS_RESULT` | content → popup | `{ counts: {P1,P2,P3,P4}, apiStatus }` |
| `FILTER_UPDATE` | popup → content | `{ visible: string[] }` |
| `SET_OVERRIDE` | popup → content | `{ msgId, priority }` |

### API Call Spec

```
POST https://api.deepseek.com/v1/chat/completions
Authorization: Bearer {apiKey}
Content-Type: application/json

{
  "model": "deepseek-chat",
  "max_tokens": 50,
  "temperature": 0,
  "messages": [
    { "role": "system", "content": "<systemPrompt>" },
    { "role": "user",   "content": "<userPrompt with batch>" }
  ]
}
```

---

## 11 · Privacy & Security

| Concern | Mitigation |
|---|---|
| Message content exposure | Truncated to 200 chars before API call; no storage of text |
| API key exposure | Stored in `chrome.storage.local`; only sent to `api.deepseek.com` |
| DOM injection safety | Only `insertAdjacentElement` / `appendChild`; never modify/remove GChat nodes |
| XSS via message content | All user-generated text escaped via `esc()` before DOM insertion |
| Data at rest | Only message IDs (for deduplication) and overrides (by ID) written to storage |
| Third-party data sharing | No analytics, no telemetry, no external scripts besides `api.deepseek.com` |

---

## 12 · Error Handling

| Scenario | Behavior |
|---|---|
| API key missing | Badge shows ⚪ Noise (safe default); popup shows "Add API key" prompt |
| API 401 Unauthorized | Log `console.warn`; show warning chip in popup; classify as P4_NOISE |
| API 429 Rate Limited | Wait 3s, retry once; if still 429, fallback to P4_NOISE |
| API 5xx Server Error | Wait 3s, retry once; fallback to P4_NOISE |
| Network timeout (>5s) | Abort, fallback to P4_NOISE |
| Response unparseable | Default to P3_FYI (safer than P4 — keeps it visible) |
| GChat DOM selector miss | Log `console.warn`; skip message silently |
| Content script exception | Caught at top level; log `console.error`; extension continues running |

---

## 13 · Risks & Mitigations

| Risk | Level | Mitigation |
|---|---|---|
| Google Chat DOM changes break selectors | 🔴 High | Semantic/attribute selectors (`[data-message-id]`, `[role="listitem"]`); errors caught, logged as warnings |
| AI API latency > 2s per batch | 🔴 High | Batch ≤10 messages; show ⏳ loading state immediately; target P95 < 1.5s |
| Misclassification in Bahasa Indonesia | 🟡 Med | DeepSeek-V3 is multilingual; quick commerce keywords in prompt; user override available |
| Misclassification of domain-specific messages | 🟡 Med | Domain glossary in system prompt; personalized mode for role-specific context |
| Data privacy concerns from security/IT | 🟡 Med | Only snippets leave browser; no backend; open source — auditable |
| API cost at scale | 🟢 Low | DeepSeek-V3 ~$0.07/M tokens; 200-char snippet ≈ 60 tokens → ~$0.0004/user/day |
| Extension breaks GChat layout | 🟢 Low | Non-destructive DOM; no visual injection into chat rows; classification only surfaces in popup |

---

## 14 · Success Metrics

| Metric | Target | How Measured |
|---|---|---|
| Badge render time (P95) | < 2 seconds after message appears | Manual observation with DevTools |
| Classification accuracy | ≥ 85% on user-validated sample (20 messages) | Manual review of AI output vs ground truth |
| Zero GChat layout regressions | 100% — GChat must render correctly | Visual inspection after loading extension |
| Extension load errors | 0 errors in `chrome://extensions` | Chrome extension error log |
| Time saved on triage (subjective) | -30% perceived time on low-priority messages | User self-report after 1 day use |

---

## 15 · Build Timeline

| Day | Phase | Deliverables |
|---|---|---|
| Day 1 | Foundation | Manifest V3, content + service worker + popup scaffolded; API key saves/loads; extension loads in Chrome |
| Day 2 AM | DOM Parsing | MutationObserver live; `parseMessages()` extracting correct fields; deduplication working |
| Day 2 PM | Classification | DeepSeek API connected; batch classification working; retry logic implemented |
| Day 3 AM | Badge Injection | Priority badges appear on classified messages; P1 highlight row; loading state |
| Day 3 PM | Filter Popup | Filter chips with counts; filter applies to sidebar; user profile settings form |
| Day 4 AM | Manual Override | Badge hover → edit menu; override persists session |
| Day 4 PM | Privacy & Polish | 200-char truncation audit; no message text in storage; `console.log` removed; graceful errors |
| Day 5 | Demo & Submit | Standalone `SUBMISSION.html` demo; screen recording; submit to challenge |

---

## 16 · Out of Scope (v1)

| Feature | Notes |
|---|---|
| Bahasa Indonesia message display | Text content in Indonesian is supported by DeepSeek-V3; no special handling needed in v1 |
| Push / desktop notifications for P1 | Planned v2 — requires Notification API permission |
| Learning from overrides | Planned v3 — would require fine-tuning or few-shot examples from stored corrections |
| Google Chat mobile app | Extension APIs not available on mobile |
| Integration with task managers (Jira, Asana) | Out of scope for personal tool — v2 consideration |
| Support for other chat platforms (Slack, Teams) | DOM approach is GChat-specific |
| Multi-user / shared classification config | Single-user personal tool by design |

---

*GChat Priority Filter · Personal AI Challenge · Astro · June 2026 · Author: Irwan Gunawan, Data Analyst — Quick Commerce Buyer Experience*
