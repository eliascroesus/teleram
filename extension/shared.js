// Shared by the popup and the spreadsheet page.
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

function cellText(v) {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) return v.join(' ');
  if (v === true) return 'yes';
  if (v === false) return '';
  return String(v);
}

function csvCell(v) {
  v = cellText(v);
  return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}

function downloadCsv(rows, columns = COLUMNS) {
  const lines = [columns.join(',')];
  for (const r of rows) lines.push(columns.map((c) => csvCell(r[c])).join(','));
  // BOM so Excel opens names with emoji/accents correctly
  download(`telegram-list-${stamp()}.csv`, '\ufeff' + lines.join('\r\n'), 'text/csv');
}

function downloadJson(rows) {
  download(`telegram-list-${stamp()}.json`, JSON.stringify(rows, null, 2), 'application/json');
}
