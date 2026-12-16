// Runs in the page's own world (not the extension's sandbox), so it can reach
// Telegram Web's internal objects. The content script asks it for profiles by
// peer ID via window.postMessage and gets the user/chat objects back.
(() => {
  if (window.__tgScraperPage) return;
  window.__tgScraperPage = true;

  const clean = (o) => JSON.parse(JSON.stringify(o, (k, v) => {
    if (typeof v === 'bigint') return String(v);
    if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) return undefined;
    if (typeof v === 'function') return undefined;
    return v;
  }));

  function managers() {
    return (window.rootScope && window.rootScope.managers) ||
      (window.appImManager && window.appImManager.managers) ||
      (window.apiManagerProxy && window.apiManagerProxy.managers) || null;
  }

  async function lookup(id) {
    const n = Number(id);
    const proxy = window.apiManagerProxy;
    // 1. Synchronous copy Telegram keeps on the page.
    try {
      const p = proxy && proxy.mirrors && proxy.mirrors.peers && proxy.mirrors.peers[n];
      if (p) return p;
    } catch {}
    try {
      const p = proxy && proxy.getPeer && proxy.getPeer(n);
      if (p) return p;
    } catch {}
    // 2. Ask Telegram's data workers.
    const m = managers();
    if (m) {
      try {
        const p = n > 0 ? await m.appUsersManager.getUser(n) : await m.appChatsManager.getChat(-n);
        if (p) return p;
      } catch {}
      try {
        const p = await m.appPeersManager.getPeer(n);
        if (p) return p;
      } catch {}
    }
    return null;
  }

  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data || e.data.__tgScraper !== 'lookup') return;
    const res = {};
    for (const id of e.data.ids || []) {
      try {
        const p = await lookup(id);
        if (p) res[id] = clean(p);
      } catch {}
    }
    const info = {
      mirrors: !!(window.apiManagerProxy && window.apiManagerProxy.mirrors),
      managers: !!managers()
    };
    window.postMessage({ __tgScraper: 'lookupResult', reqId: e.data.reqId, res, info }, '*');
  });
})();
