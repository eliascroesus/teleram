const $ = (id) => document.getElementById(id);
const DEFAULT_COLS = ['name', 'username', 'peer_id', 'status', 'activity', 'first_name', 'last_name',
  'phone', 'bio', 'birthday', 'is_premium', 'is_bot', 'profile_link'];
const LABELS = {
  peer_id: 'ID', name: 'Name', username: 'Username', status: 'Status', activity: 'Activity',
  first_name: 'First name', last_name: 'Last name', phone: 'Phone', bio: 'Bio', birthday: 'Birthday',
  is_premium: 'Premium', is_bot: 'Bot', profile_link: 't.me link', web_link: 'Telegram Web link'
};
const ACT_ORDER = ['online now', 'today / recently', 'this week', 'this month', 'long ago', 'unknown'];

let all = [];
let state = {};
let cols = DEFAULT_COLS.slice();
let sort = { col: null, desc: false };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => /^https:\/\//.test(u || '') ? esc(u) : '';

function filtered() {
  const q = $('q').value.trim().toLowerCase();
  const act = $('act').value;
  const onlyUser = $('onlyUser').checked;
  let rows = all.filter((r) => {
    if (onlyUser && !r.username) return false;
    if (act && (r.activity || 'unknown') !== act) return false;
    if (!q) return true;
    return [r.name, r.username, r.first_name, r.last_name, r.bio, r.peer_id, r.phone, r.status]
      .some((v) => v && String(v).toLowerCase().includes(q));
  });
  if (sort.col) {
    const c = sort.col;
    const key = (r) => c === 'activity' ? ACT_ORDER.indexOf(r.activity || 'unknown') : cellText(r[c]).toLowerCase();
    rows = rows.slice().sort((a, b) => {
      const x = key(a), y = key(b);
      const n = typeof x === 'number' ? x - y : (x === '' ? 1 : y === '' ? -1 : x.localeCompare(y, undefined, { numeric: true }));
      return sort.desc ? -n : n;
    });
  }
  return rows;
}

function cell(r, c) {
  const v = r[c];
  if (c === 'name') {
    const ini = esc(r.avatar_initials || (r.name || '?').slice(0, 1));
    return `<div class="name"><span class="av ${esc(r.avatar_color || '')}">${ini}</span>${esc(r.name || '')}</div>`;
  }
  if (c === 'username' && v) return `<a href="https://t.me/${encodeURIComponent(v)}" target="_blank">@${esc(v)}</a>`;
  if ((c === 'profile_link' || c === 'web_link') && v) return `<a href="${safeUrl(v)}" target="_blank">${esc(v)}</a>`;
  if (c === 'activity') {
    const a = v || 'unknown';
    return `<span class="act act-${ACT_ORDER.indexOf(a)}">${esc(a)}</span>`;
  }
  return esc(cellText(v));
}

function render() {
  const rows = filtered();
  const head = '<tr><th class="num">#</th>' + cols.map((c) =>
    `<th data-col="${c}" class="${sort.col === c ? 'sorted' + (sort.desc ? ' desc' : '') : ''}">${esc(LABELS[c] || c)}</th>`).join('') + '</tr>';
  const body = rows.map((r, i) => '<tr><td class="num">' + (i + 1) + '</td>' +
    cols.map((c) => `<td title="${esc(cellText(r[c]))}">${cell(r, c)}</td>`).join('') + '</tr>').join('');
  $('t').innerHTML = '<thead>' + head + '</thead><tbody>' + body + '</tbody>';
  $('empty').hidden = all.length > 0;
  $('csv').textContent = rows.length === all.length ? `Download CSV (${rows.length})` : `Download CSV (${rows.length} filtered)`;
}

function renderStats() {
  const count = (f) => all.filter(f).length;
  const stats = [
    ['People', all.length],
    ['With username', count((r) => r.username)],
    ['Online now', count((r) => r.activity === 'online now')],
    ['Today / recently', count((r) => r.activity === 'today / recently')],
    ['This week', count((r) => r.activity === 'this week')],
    ['This month', count((r) => r.activity === 'this month')],
    ['Premium', count((r) => r.is_premium)]
  ];
  $('stats').innerHTML = stats.map(([l, n]) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`).join('');
  const running = state.status === 'running';
  $('pill').textContent = running ? 'scraping…' : 'idle';
  $('pill').className = 'pill' + (running ? ' running' : '');
  $('msg').textContent = state.message || '';
}

function renderColsPanel() {
  $('colsPanel').innerHTML = COLUMNS.map((c) =>
    `<label><input type="checkbox" value="${c}" ${cols.includes(c) ? 'checked' : ''}> ${esc(LABELS[c] || c)}</label>`).join('');
}

function setData(s) {
  state = s || {};
  all = state.rows || [];
  renderStats();
  render();
}

// ---- events ----
let t;
$('q').oninput = () => { clearTimeout(t); t = setTimeout(render, 120); };
$('act').onchange = render;
$('onlyUser').onchange = render;

$('t').onclick = (e) => {
  const th = e.target.closest('th[data-col]');
  if (!th) return;
  const c = th.dataset.col;
  sort = sort.col === c ? { col: c, desc: !sort.desc } : { col: c, desc: false };
  render();
};

$('cols').onclick = () => { renderColsPanel(); $('colsPanel').classList.toggle('open'); };
$('colsPanel').onchange = () => {
  cols = COLUMNS.filter((c) => $('colsPanel').querySelector(`input[value="${c}"]`).checked);
  chrome.storage.local.set({ tgCols: cols });
  render();
};
document.addEventListener('click', (e) => {
  if (!e.target.closest('#colsPanel, #cols')) $('colsPanel').classList.remove('open');
});

function toast(msg) {
  $('toast').textContent = msg;
  $('toast').classList.add('show');
  setTimeout(() => $('toast').classList.remove('show'), 1800);
}

$('copy').onclick = async () => {
  const names = filtered().filter((r) => r.username).map((r) => '@' + r.username);
  await navigator.clipboard.writeText(names.join('\n'));
  toast(`Copied ${names.length} usernames`);
};
$('csv').onclick = () => downloadCsv(filtered());
$('json').onclick = () => downloadJson(filtered());

chrome.storage.onChanged.addListener((ch) => { if (ch[KEY]) setData(ch[KEY].newValue); });
chrome.storage.local.get([KEY, 'tgCols']).then((d) => {
  if (Array.isArray(d.tgCols) && d.tgCols.length) cols = d.tgCols.filter((c) => COLUMNS.includes(c));
  setData(d[KEY]);
});
