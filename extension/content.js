// Runs inside web.telegram.org. Auto-scrolls the list you're looking at and
// collects every row (a.chatlist-chat[data-peer-id]).
//
// Two data sources are combined:
//   1. The page itself (name, status line, avatar, badges...).
//   2. Telegram Web's own local database (IndexedDB), which already holds the
//      full profile of everyone it has shown you: username, first/last name,
//      phone (if visible to you), bot/premium/verified flags, etc.
(() => {
  if (window.__tgListScraper) return;
  window.__tgListScraper = true;

  const KEY = 'tgScrape';
  const ROW_SELECTOR = 'a.chatlist-chat[data-peer-id], .chatlist-chat[data-peer-id]';
  const STEP_DELAY_MS = 700;      // wait after each scroll for Telegram to load more
  const IDLE_LIMIT = 8;           // stop after this many scrolls at the bottom with nothing new
  const SAVE_EVERY = 3;           // save to storage every N steps
  const PROFILE_DELAY_MS = 900;
  const OLD_STREAK_STOP = 40;     // stop scrolling after this many people in a row are past the cutoff   // pause between opened profiles (be gentle with Telegram)

  let running = false;
  let rows = new Map();           // peer_id -> record
  let profiles = { users: new Map(), chats: new Map() };
  const live = { users: new Map(), chats: new Map() };   // from Telegram's app code (page.js)
  let liveInfo = null;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

  // ---------- storage ----------
  async function save(status, message) {
    await chrome.storage.local.set({
      [KEY]: { status, message, rows: [...rows.values()], updatedAt: new Date().toISOString() }
    });
  }

  // ---------- Telegram's local database ----------
  function openDb(name) {
    return new Promise((resolve) => {
      const req = indexedDB.open(name);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onupgradeneeded = () => { req.transaction.abort(); resolve(null); }; // don't create DBs
    });
  }

  function getAll(db, store) {
    return new Promise((resolve) => {
      try {
        const req = db.transaction(store, 'readonly').objectStore(store).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch { resolve([]); }
    });
  }

  async function loadProfiles() {
    const users = new Map();
    const chats = new Map();
    try {
      const dbs = indexedDB.databases ? await indexedDB.databases() : [{ name: 'tweb' }];
      for (const { name } of dbs) {
        if (!name || !/tweb/i.test(name)) continue;
        const db = await openDb(name);
        if (!db) continue;
        const stores = [...db.objectStoreNames];
        for (const store of stores) {
          const isUsers = /^users$/i.test(store);
          const isChats = /^chats$/i.test(store);
          if (!isUsers && !isChats) continue;
          for (let v of await getAll(db, store)) {
            if (v && v.value && typeof v.value === 'object') v = v.value; // wrapped records
            if (!v || v.id === undefined) continue;
            (isUsers ? users : chats).set(String(Math.abs(Number(v.id))), v);
          }
        }
        db.close();
      }
    } catch (e) {
      console.warn('[scraper] could not read Telegram database', e);
    }
    profiles = { users, chats };
  }

  const flag = (o, k) => !!(o && ((o.pFlags && o.pFlags[k]) || o[k] === true));

  function profileFields(peerId) {
    const n = Number(peerId);
    if (n > 0) {
      const u = live.users.get(String(n)) || profiles.users.get(String(n));
      if (!u) return {};
      const names = (u.usernames || [])
        .map((x) => x.username)
        .filter(Boolean);
      if (u.username && !names.includes(u.username)) names.unshift(u.username);
      const st = u.status || {};
      let lastSeen = '';
      if (st.was_online) lastSeen = new Date(st.was_online * 1000).toISOString();
      else if (st._) lastSeen = st._.replace(/^userStatus/, '');
      return {
        username: names[0] || '',
        all_usernames: names,
        first_name: u.first_name || '',
        last_name: u.last_name || '',
        phone: u.phone ? '+' + String(u.phone).replace(/^\+/, '') : '',
        last_seen: lastSeen,
        is_bot: flag(u, 'bot'),
        is_premium: flag(u, 'premium'),
        is_verified: flag(u, 'verified'),
        is_scam: flag(u, 'scam'),
        is_fake: flag(u, 'fake'),
        is_contact: flag(u, 'contact'),
        is_mutual_contact: flag(u, 'mutual_contact'),
        is_deleted: flag(u, 'deleted'),
        lang_code: u.lang_code || ''
      };
    }
    const c = live.chats.get(String(Math.abs(n))) || profiles.chats.get(String(Math.abs(n)));
    if (!c) return {};
    const names = (c.usernames || []).map((x) => x.username).filter(Boolean);
    if (c.username && !names.includes(c.username)) names.unshift(c.username);
    return {
      username: names[0] || '',
      all_usernames: names,
      members_count: c.participants_count || '',
      is_verified: flag(c, 'verified'),
      is_scam: flag(c, 'scam'),
      is_fake: flag(c, 'fake'),
      type: c._ === 'channel' ? (flag(c, 'megagroup') ? 'group' : 'channel') : 'group'
    };
  }

  // ---------- Telegram's app code (via page.js) ----------
  let reqSeq = 0;
  function pageLookup(ids) {
    return new Promise((resolve) => {
      const reqId = ++reqSeq + '-' + Date.now();
      const timer = setTimeout(() => { removeEventListener('message', onMsg); resolve(null); }, 20000);
      function onMsg(e) {
        if (e.source !== window || !e.data || e.data.__tgScraper !== 'lookupResult' || e.data.reqId !== reqId) return;
        clearTimeout(timer);
        removeEventListener('message', onMsg);
        resolve(e.data);
      }
      addEventListener('message', onMsg);
      postMessage({ __tgScraper: 'lookup', reqId, ids }, '*');
    });
  }

  async function lookupLive(ids) {
    for (let i = 0; i < ids.length && running; i += 100) {
      const out = await pageLookup(ids.slice(i, i + 100));
      if (!out) continue;
      liveInfo = out.info;
      for (const [id, obj] of Object.entries(out.res || {})) {
        (Number(id) > 0 ? live.users : live.chats).set(String(Math.abs(Number(id))), obj);
      }
    }
  }

  function applyProfiles() {
    for (const [id, rec] of rows) {
      for (const [k, v] of Object.entries(profileFields(id))) {
        if (v !== '' && v !== undefined && !(Array.isArray(v) && !v.length)) rec[k] = v;
      }
      rec.profile_link = rec.username ? 'https://t.me/' + rec.username : '';
    }
  }

  // ---------- backup: open each profile and read the "Username" line ----------
  const PROFILE_LABELS = {
    username: 'username', bio: 'bio', birthday: 'birthday', mobile: 'phone', phone: 'phone'
  };

  function profilePanelFor(peerId, root) {
    const titles = document.querySelectorAll(`.peer-title[data-peer-id="${peerId}"], .avatar[data-peer-id="${peerId}"]`);
    for (const t of titles) {
      if (root.contains(t) || !isVisible(t)) continue;
      const panel = t.closest('#column-right, .sidebar-right, .profile-content, .sidebar-content');
      if (panel) return panel;
    }
    return null;
  }

  function readPanel(panel) {
    const out = {};
    for (const row of panel.querySelectorAll('.row')) {
      const label = text(row.querySelector('.row-subtitle')).toLowerCase();
      const key = PROFILE_LABELS[label];
      if (!key || out[key]) continue;
      let val = text(row.querySelector('.row-title'));
      if (key === 'username') val = val.replace(/^@/, '').split(/[\s,]+/)[0];
      if (val) out[key] = val;
    }
    return out;
  }

  async function openProfiles(root) {
    const todo = [...rows.values()].filter((r) => !r.username && Number(r.peer_id) > 0);
    let done = 0;
    for (const rec of todo) {
      if (!running) break;
      const el = root.querySelector(`[data-peer-id="${rec.peer_id}"].chatlist-chat`);
      done++;
      if (!el) continue;
      el.scrollIntoView({ block: 'center' });
      await sleep(150);
      el.click();
      let panel = null, info = {};
      for (let t = 0; t < 25 && running; t++) {   // up to ~5s
        await sleep(200);
        panel = panel || profilePanelFor(rec.peer_id, root);
        if (panel) {
          info = readPanel(panel);
          if (info.username || t > 15) break;
        }
      }
      Object.assign(rec, info);
      rec.profile_checked = panel ? 'yes' : 'panel not found';
      rec.profile_link = rec.username ? 'https://t.me/' + rec.username : '';
      if (done % 5 === 0) await save('running', `Opening profiles... ${done}/${todo.length}`);
      await sleep(PROFILE_DELAY_MS);
    }
  }

  // ---------- reading one row from the page ----------
  function readRow(el, position) {
    const peerId = el.getAttribute('data-peer-id');
    const titleEl = el.querySelector('.peer-title') || el.querySelector('.row-title');
    const avatar = el.querySelector('.avatar, .dialog-avatar');
    const img = avatar && avatar.querySelector('img.avatar-photo, img');
    const subtitle = text(el.querySelector('.row-subtitle, .dialog-subtitle'));
    const badge = el.querySelector('.dialog-subtitle-badge-unread, .badge-unread, .unread');
    const n = Number(peerId);

    const rec = {
      peer_id: peerId,
      type: n > 0 ? 'user' : 'group',
      name: text(el.querySelector('.peer-title-inner')) || text(titleEl) || (avatar && avatar.getAttribute('aria-label')) || '',
      status: subtitle,
      is_online: /^online$/i.test(subtitle) || !!(avatar && avatar.classList.contains('is-online')),
      unread_count: badge ? text(badge) : '',
      is_muted: el.classList.contains('is-muted'),
      is_pinned: !!el.querySelector('.is-pinned, .dialog-pinned') || el.classList.contains('is-pinned'),
      right_side_text: text(el.querySelector('.row-title-right, .dialog-title-details')),
      avatar_initials: avatar && !img ? text(avatar) : '',
      avatar_color: (avatar && avatar.getAttribute('data-color')) || '',
      has_photo: !!img,
      is_verified: !!el.querySelector('.verified-icon, [class*="verified"]'),
      is_premium: !!el.querySelector('.premium-icon, [class*="premium"]'),
      has_emoji_status: !!el.querySelector('.emoji-status'),
      emoji_status_id: (el.querySelector('.emoji-status[data-doc-id]') || { getAttribute: () => '' }).getAttribute('data-doc-id') || '',
      has_stories: !!(avatar && avatar.classList.contains('has-stories')),
      has_video_avatar: !!(avatar && avatar.querySelector('video')),
      web_link: location.origin + location.pathname + '#' + peerId,
      list_position: position
    };

    // Telegram's database knows more; it wins where it has a value.
    for (const [k, v] of Object.entries(profileFields(peerId))) {
      if (v !== '' && v !== undefined && !(Array.isArray(v) && !v.length)) rec[k] = v;
      else if (!(k in rec)) rec[k] = v;
    }
    rec.profile_link = rec.username ? 'https://t.me/' + rec.username : '';
    return rec;
  }

  // ---------- finding the list you're looking at ----------
  function isVisible(el) {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight &&
      r.right > 0 && r.left < innerWidth;
  }

  function scrollParent(el) {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const oy = getComputedStyle(p).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 2) return p;
    }
    return null;
  }

  // The list to scrape is the <ul class="chatlist"> inside a
  // ".sidebar-left-section" box (e.g. a group's member list). If several are
  // open, the one with the most rows on screen wins. Returns the list itself
  // (`root`, where rows are read from) and the box that scrolls (`scroller`).
  function findList() {
    const pick = (lists) => {
      let best = null, bestN = 0;
      for (const ul of lists) {
        const n = [...ul.querySelectorAll(ROW_SELECTOR)].filter(isVisible).length;
        if (n > bestN) { best = ul; bestN = n; }
      }
      return best;
    };
    let root = pick(document.querySelectorAll('.sidebar-left-section ul.chatlist'));
    // Fallback: any visible chat list on the page.
    if (!root) root = pick(document.querySelectorAll('ul.chatlist'));
    if (!root) return null;
    const scroller = scrollParent(root) || root.closest('.scrollable') || null;
    return { root, scroller };
  }

  // ---------- how recently someone was online ----------
  // 0 online now, 1 today / "recently", 2 this week, 3 this month, 4 longer ago.
  // null = can't tell (bots, groups, other languages) -> always kept.
  const ACTIVITY_NAMES = ['online now', 'today / recently', 'this week', 'this month', 'long ago'];
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

  function rankFromDays(days) {
    if (days < 1) return 1;
    if (days <= 7) return 2;
    if (days <= 31) return 3;
    return 4;
  }

  function activityRank(status) {
    const t = (status || '').toLowerCase().trim();
    if (!t) return null;
    if (/^online$/.test(t)) return 0;
    if (/just now|minutes? ago|hours? ago|today|last seen recently|^recently$/.test(t)) return 1;
    if (/yesterday/.test(t)) return 2;
    if (/within a week|last week/.test(t)) return 2;
    if (/within a month|last month/.test(t)) return 3;
    if (/long time ago/.test(t)) return 4;
    // "Dec 14 at 00:50", "Nov 1", "Dec 14, 2024"
    let m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:,? (\d{4}))?/);
    let d = null;
    if (m) {
      const now = new Date();
      d = new Date(m[3] ? +m[3] : now.getFullYear(), MONTHS.indexOf(m[1]), +m[2]);
      if (!m[3] && d > now) d.setFullYear(d.getFullYear() - 1);
    } else if ((m = t.match(/(\d{1,2})[./](\d{1,2})[./](\d{2,4})/))) {
      // "14.12.24" or "12/14/2024"
      let [, a, b, y] = m; y = +y < 100 ? 2000 + +y : +y;
      d = t.includes('/') ? new Date(y, a - 1, +b) : new Date(y, b - 1, +a);
    }
    if (d && !isNaN(d)) return rankFromDays((Date.now() - d) / 86400000);
    return null;
  }

  function seenIdsReset() { seenIds = new Set(); oldStreak = 0; }
  let seenIds = new Set();
  let oldStreak = 0;   // how many people in a row (newest first) were past the cutoff

  function collect(container) {
    let added = 0;
    for (const el of container.querySelectorAll(ROW_SELECTOR)) {
      const id = el.getAttribute('data-peer-id');
      if (!id) continue;
      const isNew = !seenIds.has(id);
      seenIds.add(id);
      const rank = activityRank(text(el.querySelector('.row-subtitle, .dialog-subtitle')));
      if (isNew) {
        added++;
        if (rank !== null && rank > maxRank) oldStreak++;
        else if (rank !== null) oldStreak = 0;
      }
      if (rank !== null && rank > maxRank) continue;   // too long since they were online
      const old = rows.get(id);
      const rec = readRow(el, old ? old.list_position : rows.size + 1);
      rec.activity = rank === null ? 'unknown' : ACTIVITY_NAMES[rank];
      rec.first_seen_at = old ? old.first_seen_at : new Date().toISOString();
      if (!old) added++;
      // keep the richest version we've seen of each person
      rows.set(id, old ? { ...old, ...Object.fromEntries(Object.entries(rec).filter(([, v]) => v !== '' && v !== undefined && v !== false)) } : rec);
    }
    return added;
  }

  // ---------- main loop ----------
  let maxRank = 4;

  async function run(keep, deep, cutoff) {
    if (running) return;
    running = true;
    maxRank = Number.isInteger(cutoff) ? cutoff : 4;
    seenIdsReset();

    if (keep) {
      const prev = (await chrome.storage.local.get(KEY))[KEY];
      rows = new Map((prev && prev.rows || []).map((r) => [r.peer_id, r]));
    } else {
      rows = new Map();
    }

    const found = findList();
    if (!found) {
      running = false;
      await save('idle', "Couldn't find a list on screen. Open the list you want, scroll it a little, then press Start.");
      return;
    }
    const { root } = found;
    const list = found.scroller || { scrollTop: 0, clientHeight: 0, scrollHeight: 0, dispatchEvent() {} };

    await loadProfiles();
    await save('running', 'Starting...');
    list.scrollTop = 0;
    await sleep(STEP_DELAY_MS);

    let idle = 0, step = 0, lastHeight = 0;
    while (running) {
      const added = collect(root);
      const atBottom = list.scrollTop + list.clientHeight >= list.scrollHeight - 4;
      const grew = list.scrollHeight !== lastHeight;
      lastHeight = list.scrollHeight;

      if (atBottom && !added && !grew) idle++;
      else idle = 0;
      if (idle >= IDLE_LIMIT) break;
      // Telegram lists members from most recently online down, so once we've
      // passed a long run of people beyond the cutoff, the rest are older too.
      if (maxRank < 4 && oldStreak >= OLD_STREAK_STOP) break;

      if (++step % SAVE_EVERY === 0) {
        if (step % (SAVE_EVERY * 5) === 0) await loadProfiles(); // pick up newly loaded profiles
        await save('running', `Scrolling... ${rows.size} kept of ${seenIds.size} seen`);
      }

      // Scroll most of a screen down; nudge at the bottom to trigger loading more.
      list.scrollTop = atBottom ? list.scrollHeight : list.scrollTop + list.clientHeight * 0.8;
      list.dispatchEvent(new Event('scroll'));
      await sleep(atBottom ? STEP_DELAY_MS * 1.5 : STEP_DELAY_MS);
    }

    // Final pass: fill in usernames for everyone.
    const scrolled = running;
    running = true;
    await save('running', `Looking up usernames for ${rows.size} people...`);
    await loadProfiles();
    await lookupLive([...rows.keys()]);
    applyProfiles();
    running = scrolled;

    // Drop anyone (e.g. kept from an earlier run) who is past the cutoff.
    for (const [id, rec] of rows) {
      const r = activityRank(rec.status);
      if (r !== null && r > maxRank) rows.delete(id);
    }

    if (deep && running) {
      await save('running', 'Opening profiles of people still missing a username...');
      await openProfiles(root);
    }

    const stopped = !running;
    running = false;
    const withUser = [...rows.values()].filter((r) => r.username).length;
    const how = liveInfo && (liveInfo.mirrors || liveInfo.managers) ? ' Tick "Open each profile" and run again to fill in the rest.' : ' (could not reach Telegram\'s app data — try "Open each profile")';
    await save('idle', `${stopped ? 'Stopped' : 'Done'}: ${rows.size} found, ${withUser} with a username.${withUser < rows.size ? how : ''}`);
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'start') run(!!msg.keep, !!msg.deep, msg.cutoff);
    if (msg.type === 'stop') running = false;
  });
})();
