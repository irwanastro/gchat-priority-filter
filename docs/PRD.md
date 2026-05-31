# GChat Priority Filter — Product Requirements Document

> **Status:** Draft · v1.0 · May 2026

| Field | Value |
|---|---|
| Author | Irwan Gunawan |
| Role | Data Analyst, Quick Commerce |
| Target Platform | Chrome Extension (MV3) |
| AI Engine | DeepSeek API (deepseek-chat / V3) |
| Submission Deadline | 1 June 2026 |

---

## 1 · Problem Statement

As a Lead Data Analyst owning buyer experience at a quick commerce app — recommendation systems, search ranking, campaigns, marketing, customer segmentation, and fraud — I sit at the intersection of many teams and stakeholders. On a typical day I receive **~500 messages across ~20 different contexts**: product discussions, data requests, campaign performance alerts, A/B test results, fraud flags, and general team chatter, all in Google Chat, all arriving at the same time.

The problem is that Google Chat treats every message identically. A CVR drop or data pipeline issue that needs an immediate response looks exactly the same as a weekly KPI report or a social ping. I end up opening each thread manually to triage, which compounds across hundreds of conversations a day and eats into the focused time I need for actual analytical work.

This tool exists to bring priority clarity to any high-volume chat environment — whether you're a data analyst, ops lead, product manager, or engineer. If your day runs through Google Chat and the signal-to-noise ratio feels broken, this is built for you.

**Impact:**
- ⏱ ~45–60 min/day lost manually triaging messages that could be auto-classified
- 🚨 Critical alerts (CVR drops, data issues, broken campaigns) missed because they're buried in noise
- 🧠 Constant context-switching reduces capacity for deep analytical and decision-making work

---

## 2 · Objective

Build a Chrome Extension that overlays on top of Google Chat and uses an AI model to automatically classify each message by priority level — rendering a visual priority badge inline so the user can triage their inbox at a glance without leaving the Google Chat UI.

---

## 3 · Priority Classification Framework

| Level | Label | Definition | Quick Commerce Examples |
|---|---|---|---|
| 🔴 P1 | **Urgent** | Requires action **now**. Ops or data impact, escalation, SLA breach risk. | "Orders stuck in pending since 10 min", "Dashboard down", "Incident ongoing" |
| 🟡 P2 | **Action Needed** | Requires a response or decision today — not critical but time-sensitive. | "Can you check GMV drop yesterday?", "Need your sign-off on promo logic" |
| 🟢 P3 | **FYI** | Informational. Good to read but no action required. | "Weekly KPI report attached", "Team standup notes" |
| ⚪ P4 | **Noise** | Social, off-topic, or irrelevant to work. | "Weekend trip photos", "Anyone wants lunch?", memes |

---

## 4 · User Stories

1. **As a data analyst**, I want to see a priority badge next to each Google Chat message so I can immediately identify which ones need my attention without reading everything.
   - *Acceptance:* Badge rendered inline within 2s of message appearing on screen.

2. **As a user**, I want urgent messages to be visually highlighted so they don't get buried under lower-priority chats.
   - *Acceptance:* P1 messages have a distinct red left-border highlight in the chat list.

3. **As a user**, I want to filter my chat view to show only P1 or P2 messages so I can do a quick priority sweep in under 5 minutes.
   - *Acceptance:* A filter panel is accessible from the extension popup with one click.

4. **As a user**, I want to manually override a priority label if AI misclassified a message.
   - *Acceptance:* Hover menu allows re-labeling; override persists per session.

5. **As a user**, I want message content to stay private — no full message text stored on external servers.
   - *Acceptance:* Only truncated snippets (max 200 chars) sent to AI API. No logging on server.

---

## 5 · How It Works (Flow)

```
🌐 Detect          📝 Extract         🤖 Classify        🏷️ Badge           🎛️ Filter
MutationObserver → Parse sender +  → DeepSeek API   → Inject badge    → User hides/shows
on GChat DOM       text (200 chars)   (V3, batch)      inline in chat     by priority
```

---

## 6 · Technical Architecture

| Component | Role |
|---|---|
| **Chrome Extension (MV3)** | Content script for DOM manipulation, service worker for background API calls, popup UI for filter panel |
| **DeepSeek API — deepseek-chat (V3)** | Fast, cheap inference for real-time classification. Custom system prompt with quick commerce domain context |
| **MutationObserver** | Watches Google Chat DOM for new messages without polling, minimal performance overhead |
| **Privacy-first Design** | API key in `chrome.storage.local`. Message text truncated to 200 chars. No persistent storage of message data |

---

## 7 · AI System Prompt Design

```
You are a message priority classifier for a quick commerce operations team.

Classify the message into exactly ONE of these categories:
- P1_URGENT: Operational incidents, system down, SLA breach, urgent escalation
- P2_ACTION: Requires response/decision today, data requests, approvals
- P3_FYI: Updates, reports, announcements — no action needed
- P4_NOISE: Social, off-topic, casual conversation

Quick commerce context: GMV, orders, riders, dark stores, cancellations,
promotions, dashboards, data pipelines are high-signal keywords.

Reply with ONLY the category code. No explanation.
```

---

## 8 · Risks & Mitigations

| Risk | Level | Mitigation |
|---|---|---|
| Google Chat DOM changes break selectors | 🔴 High | Use semantic/attribute-based selectors (`[data-message-id]`, `[role="listitem"]`); catch errors gracefully |
| AI API latency causes badge delay | 🔴 High | Batch ≤10 messages per call; show ⏳ loading badge immediately while API is in-flight |
| Misclassification of domain-specific messages | 🟡 Med | Quick commerce glossary in system prompt; allow user override; persist overrides in storage |
| Data privacy concerns from IT/security | 🟡 Med | Only truncated snippets leave the browser; API key user-managed; no backend logging |
| API cost at scale | 🟢 Low | DeepSeek-V3 ~$0.07/M tokens; 200-char snippets ≈ 60 tokens each → ~$0.0004/user/day |

---

## 9 · Success Metrics

| Metric | Target |
|---|---|
| Badge render time after message appears | < 2 seconds |
| Classification accuracy (user-validated sample) | ≥ 85% |
| Reduction in time spent on low-priority messages | -30% per day |

---

## 10 · Build Timeline

| Day | Phase | Work |
|---|---|---|
| Day 1 | Foundation | Scaffold Chrome Extension MV3, content script, service worker. Connect to DeepSeek API. |
| Day 2 | Core Feature | MutationObserver, batch classification, badge injection. Tune system prompt. |
| Day 3 | UI & Filter | Popup filter panel, P1 highlight, manual override menu. |
| Day 4 | Polish & Privacy | Privacy audit, error handling, settings page for API key, loading states. |
| Day 5 | Demo & Submit | Record demo video, prepare submission, submit to https://bit.ly/AstroPersonalAI |

---

## 11 · Out of Scope (v1)

- ✗ Multi-language support (Bahasa Indonesia) — planned v2
- ✗ Push notifications for P1 messages — planned v2
- ✗ Learning from user overrides / fine-tuned model — planned v3
- ✗ Support for Google Chat mobile app
- ✗ Integration with task management tools (Jira, Asana)

---

*GChat Priority Filter · Personal AI Challenge · Astro · May 2026 · Author: Irwan Gunawan*
