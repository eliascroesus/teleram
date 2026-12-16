const $ = (id) => document.getElementById(id);
const KEY = 'tgScrape';

const COLUMNS = [
  'peer_id', 'type', 'name', 'username', 'all_usernames', 'first_name', 'last_name',
  'phone', 'status', 'is_online', 'last_seen', 'is_bot', 'is_premium', 'is_verified',
  'is_scam', 'is_fake', 'is_contact', 'is_mutual_contact', 'is_deleted', 'lang_code',
  'members_count', 'unread_count', 'is_muted', 'is_pinned', 'right_side_text',
  'bio', 'birthday', 'profile_checked', 'activity', 'avatar_initials', 'avatar_color', 'has_photo', 'has_video_avatar', 'has_stories',
  'has_emoji_status', 'emoji_status_id', 'profile_link', 'web_link',
  'list_position', 'first_seen_at'
];

function render(state) {
  state = state || {};
  const rows = state.rows || [];
  $('count').textContent = rows.length;
  $('status').textContent = state.message || 'Open a list in Telegram Web, then press Start.';
  const running = state.status === 'running';
  $('start').hidden = running;
  $('stop').hidden = !running;
  $('csv').disabled = $('json').disabled = rows.length === 0;
}

async function load() {
  const data = await chrome.storage.local.get(KEY);
  return data[KEY] || {};
}

async function activeTelegramTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https:\/\/web\.telegram\.org\//.test(tab.url || '')) {
    $('status').textContent = 'Go to web.telegram.org first, then press Start.';
    return null;
  }
  return tab;
}

async function send(type, extra = {}) {
  const tab = await activeTelegramTab();
  if (!tab) return;
  // Inject the scraper (it ignores repeat injections), then send the command.
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['page.js'], world: 'MAIN' });
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  await chrome.tabs.sendMessage(tab.id, { type, ...extra });
}

$('start').onclick = () => send('start', { keep: $('keep').checked, deep: $('deep').checked, cutoff: Number($('cutoff').value) }).catch((e) => {
  $('status').textContent = 'Could not start: ' + e.message;
});
$('stop').onclick = () => send('stop').catch(() => {});

$('clear').onclick = async () => {
  if (!confirm('Delete all saved results?')) return;
  await chrome.storage.local.remove(KEY);
  render({});
};

function download(name, text, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function stamp() {
  return new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
}

function csvCell(v) {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) v = v.join(' ');
  v = String(v);
  return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}

$('csv').onclick = async () => {
  const { rows = [] } = await load();
  const lines = [COLUMNS.join(',')];
  for (const r of rows) lines.push(COLUMNS.map((c) => csvCell(r[c])).join(','));
  // BOM so Excel opens names with emoji/accents correctly
  download(`telegram-list-${stamp()}.csv`, '﻿' + lines.join('\r\n'), 'text/csv');
};

$('json').onclick = async () => {
  const { rows = [] } = await load();
  download(`telegram-list-${stamp()}.json`, JSON.stringify(rows, null, 2), 'application/json');
};

chrome.storage.onChanged.addListener((changes) => {
  if (changes[KEY]) render(changes[KEY].newValue);
});

// remember the "who to include" choice
chrome.storage.local.get('tgCutoff').then((d) => { if (d.tgCutoff !== undefined) $('cutoff').value = d.tgCutoff; });
$('cutoff').onchange = () => chrome.storage.local.set({ tgCutoff: $('cutoff').value });

load().then(render);
