// classifier.js — prompt builder & response parser

const VALID_CODES = ['P1_URGENT', 'P2_ACTION', 'P3_FYI', 'P4_NOISE'];

// Generic fallback — used when user has not set up their profile
const GENERIC_SYSTEM_PROMPT = `You are a message priority classifier for a quick commerce operations team.

Classify the message into exactly ONE of these categories:
- P1_URGENT: Operational incidents, system down, SLA breach, urgent escalation, anything needing immediate action
- P2_ACTION: Requires response or decision today, data requests, approvals, questions directed at you
- P3_FYI: Updates, reports, announcements, informational — no action needed
- P4_NOISE: Social, off-topic, casual conversation, memes, non-work chat

Quick commerce context: GMV, orders, riders, dark stores, cancellations, promotions, dashboards, data pipelines are high-signal keywords.

Reply with ONLY the category code per message, one per line, in order. No explanation.`;

/**
 * Build a personalised system prompt when the user has set up their profile.
 * The prompt teaches DeepSeek to classify from this specific user's perspective:
 * - Urgent issues outside their domain/not mentioning them → P3_FYI, not P1
 * - @mentions bump up priority relevance
 */
export function buildSystemPrompt(userCtx = {}) {
  const { name, title, team, scope } = userCtx;
  if (!name && !title && !team && !scope) return GENERIC_SYSTEM_PROMPT;

  const identity = [name, title && `a ${title}`, team && `on the ${team} team`]
    .filter(Boolean).join(', ');

  return `You are a personal message priority classifier for ${identity}.
${scope ? `Their areas of responsibility: ${scope}\n` : ''}
Classify each message from ${name || 'this user'}'s personal perspective:

Priority rules:

P1_URGENT — requires their immediate action:
  • Time-critical issue directly within their domain (CVR drop, broken feature, data incident)
  • [MENTIONED] + urgent content (e.g. "@Irwan dashboard down can you check now?")

P2_ACTION — requires their response or decision today:
  • Work request, approval, or question within their domain or directed at them
  • [MENTIONED] + action-required content (e.g. "@Irwan can you share the report?")

P3_FYI — good to know, no action needed:
  • Informational updates relevant to their field
  • Urgent incidents outside their domain — someone else handles it, NOT their P1
  • [MENTIONED] + informational content (e.g. "@Irwan FYI the deck is ready")

P4_NOISE — safely ignored:
  • Social chat, off-topic, unrelated to their work
  • [MENTIONED] + social/casual content (e.g. "@Irwan mau makan apa?") — mention does NOT change this

Key rule: [MENTIONED] is a relevance signal, not an automatic priority boost. The content and urgency of the message still determine the level.

Quick commerce context: GMV, orders, riders, dark stores, cancellations, promotions, dashboards, data pipelines are high-signal keywords.

Reply with ONLY the category code per message, one per line, in order. No explanation.`;
}

/**
 * Build user message for batch classification.
 * Prepends [MENTIONED] when the user's name appears in the message text,
 * so DeepSeek can distinguish personally-directed messages from general noise.
 */
export function buildPrompt(messages, userName = '') {
  const firstName = userName.trim().split(' ')[0].toLowerCase();
  const lines = messages.map((m, i) => {
    const text = m.text.slice(0, 200);
    const mentioned = firstName && text.toLowerCase().includes(`@${firstName}`);
    return `${i + 1}. ${mentioned ? '[MENTIONED] ' : ''}${text}`;
  });
  return `Classify these messages. Reply with one code per line, in order.\n\n${lines.join('\n')}`;
}

/**
 * Parse API response text into array of priority codes.
 */
export function parseResponse(responseText, expectedCount) {
  const lines = responseText.trim().split('\n').map(l => l.trim());
  const results = [];
  for (let i = 0; i < expectedCount; i++) {
    const code = (lines[i] || '').replace(/^\d+\.\s*/, '').trim();
    results.push(VALID_CODES.includes(code) ? code : 'P3_FYI');
  }
  return results;
}
