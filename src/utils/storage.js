// storage.js — typed wrappers around chrome.storage
// See SPECS.md section 5 for full schema

export async function getApiKey() {
  const { gcpf_api_key } = await chrome.storage.local.get('gcpf_api_key');
  return gcpf_api_key || null;
}

export async function setApiKey(key) {
  await chrome.storage.local.set({ gcpf_api_key: key });
}

export async function isEnabled() {
  const { gcpf_enabled } = await chrome.storage.local.get('gcpf_enabled');
  return gcpf_enabled !== false; // default true
}

export async function setEnabled(val) {
  await chrome.storage.local.set({ gcpf_enabled: val });
}

export async function getOverrides() {
  const { gcpf_overrides } = await chrome.storage.local.get('gcpf_overrides');
  return gcpf_overrides || {};
}

export async function setOverride(messageId, priority) {
  const overrides = await getOverrides();
  overrides[messageId] = priority;
  await chrome.storage.local.set({ gcpf_overrides: overrides });
}

export async function getFilter() {
  const { gcpf_filter } = await chrome.storage.session.get('gcpf_filter');
  return gcpf_filter || ['P1_URGENT', 'P2_ACTION', 'P3_FYI', 'P4_NOISE'];
}

export async function setFilter(priorities) {
  await chrome.storage.session.set({ gcpf_filter: priorities });
}

export async function getUserContext() {
  const { gcpf_user_context } = await chrome.storage.local.get('gcpf_user_context');
  return gcpf_user_context || { name: '', title: '', team: '', scope: '' };
}

export async function setUserContext(ctx) {
  await chrome.storage.local.set({ gcpf_user_context: ctx });
}
