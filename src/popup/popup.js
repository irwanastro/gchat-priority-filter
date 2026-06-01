// popup.js — filter UI, stats, user profile, enable/disable

const PRIORITIES = ['P1_URGENT', 'P2_ACTION', 'P3_FYI', 'P4_NOISE'];

init();

async function init() {
  await Promise.all([loadFilter(), loadEnabled(), loadUserContext(), loadApiStatus()]);
  loadStats();
  bindListeners();
}

async function loadApiStatus() {
  const { gcpf_api_status } = await chrome.storage.session.get('gcpf_api_status');
  const banner = document.getElementById('api-warning');
  const text   = document.getElementById('api-warning-text');
  if (gcpf_api_status === 'no_key') {
    text.textContent = 'API key missing — add it to service-worker.js';
    banner.style.display = '';
  } else if (gcpf_api_status === 'invalid_key') {
    text.textContent = 'Invalid API key (401) — check service-worker.js';
    banner.style.display = '';
  }
}

// ─── USER PROFILE ─────────────────────────────────────────────────────────────

async function loadUserContext() {
  const { gcpf_user_context } = await chrome.storage.local.get('gcpf_user_context');
  if (!gcpf_user_context) return;
  document.getElementById('user-name').value  = gcpf_user_context.name  || '';
  document.getElementById('user-title').value = gcpf_user_context.title || '';
  document.getElementById('user-team').value  = gcpf_user_context.team  || '';
  document.getElementById('user-scope').value = gcpf_user_context.scope || '';
}

document.getElementById('save-profile').addEventListener('click', async () => {
  const ctx = {
    name:  document.getElementById('user-name').value.trim(),
    title: document.getElementById('user-title').value.trim(),
    team:  document.getElementById('user-team').value.trim(),
    scope: document.getElementById('user-scope').value.trim(),
  };
  await chrome.storage.local.set({ gcpf_user_context: ctx });
  const el = document.getElementById('profile-status');
  el.textContent = '✓ Saved';
  el.style.color = '#1e8e3e';
  setTimeout(() => { el.textContent = ''; }, 2000);
});

// ─── ENABLE / DISABLE ─────────────────────────────────────────────────────────

async function loadEnabled() {
  const { gcpf_enabled } = await chrome.storage.local.get('gcpf_enabled');
  setToggleUI(gcpf_enabled !== false);
}

function setToggleUI(enabled) {
  document.getElementById('toggle-enabled').classList.toggle('on', enabled);
  document.querySelectorAll('.section').forEach(s => {
    s.style.opacity       = enabled ? '' : '0.5';
    s.style.pointerEvents = enabled ? '' : 'none';
  });
}

// ─── FILTER ───────────────────────────────────────────────────────────────────

async function loadFilter() {
  const { gcpf_filter_focus } = await chrome.storage.session.get('gcpf_filter_focus');
  const active = gcpf_filter_focus || 'ALL';
  const radio = document.querySelector(`input[name="filter"][value="${active}"]`);
  if (radio) radio.checked = true;
}

async function sendFilter() {
  const selected = document.querySelector('input[name="filter"]:checked')?.value || 'ALL';
  await chrome.storage.session.set({ gcpf_filter_focus: selected });
  // Filter is a popup-level focus indicator — does not hide GChat messages
}

// ─── STATS ────────────────────────────────────────────────────────────────────

async function loadStats() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  chrome.tabs.sendMessage(tab.id, { type: 'GET_STATS' }, (response) => {
    if (chrome.runtime.lastError || !response?.counts) return;
    const c = response.counts;
    document.getElementById('count-p1').textContent = c.P1_URGENT ?? 0;
    document.getElementById('count-p2').textContent = c.P2_ACTION ?? 0;
    document.getElementById('count-p3').textContent = c.P3_FYI    ?? 0;
    document.getElementById('count-p4').textContent = c.P4_NOISE  ?? 0;
  });
}

// ─── LISTENERS ────────────────────────────────────────────────────────────────

function bindListeners() {
  document.querySelectorAll('input[name="filter"]').forEach(r => {
    r.addEventListener('change', sendFilter);
  });

  document.getElementById('toggle-enabled').addEventListener('click', async () => {
    const { gcpf_enabled } = await chrome.storage.local.get('gcpf_enabled');
    const next = gcpf_enabled === false;
    await chrome.storage.local.set({ gcpf_enabled: next });
    setToggleUI(next);
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'SET_ENABLED', enabled: next });
  });
}
