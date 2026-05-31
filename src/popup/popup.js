// popup.js — filter UI, settings, stats

const PRIORITIES = ['P1_URGENT', 'P2_ACTION', 'P3_FYI', 'P4_NOISE'];

init();

async function init() {
  await Promise.all([loadApiKey(), loadFilter(), loadEnabled(), loadUserContext()]);
  loadStats();
  bindListeners();
}

// ─── API KEY ──────────────────────────────────────────────────────────────────

async function loadApiKey() {
  const { gcpf_api_key } = await chrome.storage.local.get('gcpf_api_key');
  if (gcpf_api_key) document.getElementById('api-key').value = gcpf_api_key;
}

document.getElementById('save-key').addEventListener('click', async () => {
  const key = document.getElementById('api-key').value.trim();
  if (!key) return;
  await chrome.storage.local.set({ gcpf_api_key: key });
  showStatus('✓ Saved');
});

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
  setToggleUI(gcpf_enabled !== false); // default true
}

function setToggleUI(enabled) {
  document.getElementById('toggle-enabled').classList.toggle('on', enabled);
  // Dim filter section when disabled so user knows it's paused
  document.querySelectorAll('.section').forEach(s => {
    s.style.opacity        = enabled ? '' : '0.5';
    s.style.pointerEvents  = enabled ? '' : 'none';
  });
}

// ─── FILTER ───────────────────────────────────────────────────────────────────

async function loadFilter() {
  const { gcpf_filter } = await chrome.storage.session.get('gcpf_filter');
  const active = gcpf_filter || PRIORITIES;
  document.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    cb.checked = active.includes(cb.value);
  });
}

async function sendFilter() {
  const visible = [...document.querySelectorAll('input[type="checkbox"]:checked')]
    .map(cb => cb.value);
  await chrome.storage.session.set({ gcpf_filter: visible });
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'SET_FILTER', visible });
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
  document.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    cb.addEventListener('change', sendFilter);
  });

  document.getElementById('toggle-enabled').addEventListener('click', async () => {
    const { gcpf_enabled } = await chrome.storage.local.get('gcpf_enabled');
    const next = gcpf_enabled === false; // flip
    await chrome.storage.local.set({ gcpf_enabled: next });
    setToggleUI(next);
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'SET_ENABLED', enabled: next });
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'API_KEY_INVALID') showStatus('⚠ Invalid API key', true);
  });
}

// ─── UTILS ────────────────────────────────────────────────────────────────────

function showStatus(msg, isError = false) {
  const el = document.getElementById('save-status');
  el.textContent  = msg;
  el.style.color  = isError ? '#d93025' : '#1e8e3e';
  setTimeout(() => { el.textContent = ''; }, 2000);
}
