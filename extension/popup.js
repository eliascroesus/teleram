const $ = (id) => document.getElementById(id);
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

$('csv').onclick = async () => downloadCsv((await load()).rows || []);
$('json').onclick = async () => downloadJson((await load()).rows || []);
$('view').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('preview.html') });

chrome.storage.onChanged.addListener((changes) => {
  if (changes[KEY]) render(changes[KEY].newValue);
});

// remember the "who to include" choice
chrome.storage.local.get('tgCutoff').then((d) => { if (d.tgCutoff !== undefined) $('cutoff').value = d.tgCutoff; });
$('cutoff').onchange = () => chrome.storage.local.set({ tgCutoff: $('cutoff').value });

load().then(render);
