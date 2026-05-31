# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

---

## Project

Chrome Extension (Manifest V3) that injects priority badges into Google Chat using DeepSeek AI (deepseek-chat / V3) to classify messages. Owner: Irwan Gunawan, Data Analyst Quick Commerce. Submission deadline: 1 Jun 2026.

---

## Loading & Testing (no build step)

```
chrome://extensions → Enable Developer Mode → Load unpacked → select repo root
```

After any JS/CSS change: click the refresh icon on the extension card. No compiler, no bundler — edit and reload.

To inspect the service worker: chrome://extensions → click "service worker" link under the extension.

---

## Architecture

```
manifest.json               MV3 config — "type": "module" on service worker required for ES imports
src/
  content/
    content.js              MutationObserver, DOM parsing, badge injection, filter hiding (Phases 2–6)
    content.css             All injected styles — badges, highlight, override menu, .gcpf-hidden
  background/
    service-worker.js       DeepSeek API calls, batch classification, retry logic
  popup/
    popup.html / .js / .css Extension popup — filter checkboxes, stats counts, API key input
  utils/
    classifier.js           buildPrompt(messages[]) → string, parseResponse(text, n) → string[]
    storage.js              Typed chrome.storage wrappers — getApiKey, setApiKey, getFilter, getOverrides, setOverride
docs/
  PLAN.md                   Phase checklist (1–8) — check off tasks as completed
  SPECS.md                  Data models, message protocol, API contract, CSS spec, DOM strategy
  UI_DESIGN.html            Visual reference for all UI components and states
```

**Message flow:** `content.js` observes DOM → batches ≤10 messages → `chrome.runtime.sendMessage({type:'CLASSIFY_BATCH'})` → `service-worker.js` calls DeepSeek API → returns `{type:'CLASSIFY_RESULT', results:[]}` → `content.js` injects badges.

**Popup → content:** `chrome.tabs.sendMessage({type:'SET_FILTER', visible:[]})` to show/hide message rows.

---

## Non-Negotiable Rules

1. **Privacy** — truncate message text to 200 chars before any API call. Never write message content to storage.
2. **Non-destructive DOM** — only `insertAdjacentElement` / `appendChild`. Never mutate or remove GChat nodes.
3. **No npm / no bundler** — vanilla JS only. No `eval()`.
4. **API key** — `chrome.storage.local` only. Never hardcoded, never sent anywhere except `api.deepseek.com`.
5. **Graceful degradation** — on any API failure show neutral `⚪` badge. Never throw uncaught errors in content script.
6. **MV3** — service workers not background pages.

---

## Priority Codes

| Code | Badge | Trigger |
|---|---|---|
| `P1_URGENT` | 🔴 Urgent | Incident, system down, SLA breach, escalation |
| `P2_ACTION` | 🟡 Action | Decision/response needed today, data request, approval |
| `P3_FYI` | 🟢 FYI | Update, report, announcement |
| `P4_NOISE` | ⚪ Noise | Social, off-topic |

Quick commerce high-signal keywords: GMV, orders, riders, dark store, cancellation rate, promo, dashboard, pipeline, incident, SLA, OPS, escalate, ASAP.

---

## AI API

- Model: `deepseek-chat` (DeepSeek-V3)
- Endpoint: `https://api.deepseek.com/v1/chat/completions`
- Auth: `Authorization: Bearer {key}` header (OpenAI-compatible format)
- System prompt: `buildSystemPrompt(userCtx)` in `classifier.js` — personalised when user profile is set, generic fallback otherwise
- Mention detection: `buildPrompt(messages, userName)` prepends `[MENTIONED]` when `@firstName` found in text
- Error defaults: 401 → warn in popup; 429/5xx → retry once after 3s then fall back to `P4_NOISE`; bad parse → `P3_FYI`

---

## CSS Classes (injected into GChat DOM)

`.gcpf-badge` + modifier `--p1/--p2/--p3/--p4/--loading` — inline priority badge  
`.gcpf-highlight--p1` — red left-border on P1 message rows  
`.gcpf-hidden` — `display:none !important` applied by filter  
`.gcpf-override-menu` — absolute-positioned dropdown for manual re-label  

All styles defined in `content.css`. Do not add inline styles to injected elements.

---

## Current Phase Status

See `docs/PLAN.md` for the live checklist. Phase 1 (foundation) is complete — all files scaffolded, icons generated, extension loads in Chrome.
