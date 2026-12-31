/* PRISM Portal adapter (Kotone): Google login (GIS token flow) + Drive read + snapshot mapping.
   Display layer: portal.js (window.PRISMPortal). Contract: hiro-front README.md (v1.0).
   Data on Drive is dummy QA data only at this stage. No writes, no storage of tokens. */
'use strict';
(() => {
  const CLIENT_ID = '853441506075-57hhel9035lcg2emjg39cb44np4gm5ob.apps.googleusercontent.com';
  const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
  const INDEX_FILE_ID = '1T04W_-wCEX8neANx81tc-A8iUuus5cgm';
  const DETAILS_FILE_ID = '1JkjcDEWc25JYmxBXCVCR7gXroI_T63aq';
  const RULES_FILE_ID = '1jp_yUD18A5y-yqtYjcjobekuDJcdrS1K';
  const ui = window.PRISMPortal;
  let accessToken = null;
  let tokenClient = null;
  let detailsCache = null;
  let rulesCache = null;

  function loadGis() {
    return new Promise((resolve, reject) => {
      if (window.google && google.accounts && google.accounts.oauth2) return resolve();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('GIS script load failed'));
      document.head.appendChild(s);
    });
  }

  async function driveGetJson(fileId) {
    if (!accessToken) throw new Error('not signed in');
    const r = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media',
      { headers: { Authorization: 'Bearer ' + accessToken } });
    if (!r.ok) throw new Error('Drive read failed: HTTP ' + r.status);
    return r.json();
  }

  async function driveGetText(fileId) {
    if (!accessToken) throw new Error('not signed in');
    const r = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media',
      { headers: { Authorization: 'Bearer ' + accessToken } });
    if (!r.ok) throw new Error('Drive read failed: HTTP ' + r.status);
    return r.text();
  }

  function toSnapshot(index) {
    if (!index || typeof index !== 'object' || !Array.isArray(index.requests)) throw new Error('index shape invalid');
    const snap = { ...index };
    snap.state = 'ready';
    snap.avatars = Object.assign({}, snap.avatars, {
      'ことね': 'assets/face2-kotone.webp.svg',
      '美鈴': 'assets/face2-misuzu.webp.svg',
      '広': 'assets/face2-hiro.webp.svg',
      '千奈': 'assets/face2-chinna.webp.svg'
    });
    if (!Array.isArray(snap.rules)) {
      snap.rules = [{
        id: 'team-rules',
        title: 'PRISM チームルール',
        version: '現行版',
        status: '現行',
        updatedAt: '2026-12-31T13:06:48+09:00',
        url: 'https://drive.google.com/file/d/' + RULES_FILE_ID + '/view'
      }];
    }
    return snap;
  }

  async function loadAndMapIndex() {
    return toSnapshot(await driveGetJson(INDEX_FILE_ID));
  }

  function saveToken(tok, expiresIn) {
    try { sessionStorage.setItem('prism-token', JSON.stringify({ t: tok, exp: Date.now() + (Number(expiresIn) || 3300) * 1000 })); } catch (e) {}
  }
  function readToken() {
    try { const j = JSON.parse(sessionStorage.getItem('prism-token') || 'null'); if (j && j.t && j.exp > Date.now() + 30000) return j.t; } catch (e) {}
    return null;
  }
  let enterRetryUsed = false;
  async function enterWithToken() {
    const token = ui.setSession('authorized');
    ui.setStatus('loading', null, token);
    try { ui.setSnapshot(await loadAndMapIndex(), token); enterRetryUsed = false; }
    catch (e) {
      if (!enterRetryUsed) {
        enterRetryUsed = true;
        try { sessionStorage.removeItem('prism-token'); } catch (err) {}
        accessToken = null;
        try { await loadGis(); ensureClient().requestAccessToken({ prompt: '' }); return; } catch (err) {}
      }
      ui.setSession('signed-out');
    }
  }
  function ensureClient() {
    if (!tokenClient) {
        tokenClient = google.accounts.oauth2.initTokenClient({
          client_id: CLIENT_ID,
          scope: SCOPE,
          callback: async (resp) => {
            if (resp.error) { ui.setSession('error'); return; }
            accessToken = resp.access_token;
            saveToken(resp.access_token, resp.expires_in);
            localStorage.setItem('prism-last-login', new Date().toLocaleString('ja-JP',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}));
            await enterWithToken();
          },
          error_callback: () => { ui.setSession('error'); }
        });
    }
    return tokenClient;
  }
  async function onLogin() {
    try {
      await loadGis();
      ensureClient().requestAccessToken();
    } catch (e) {
      ui.setSession('error');
    }
  }
  // 開いたとき：保存済みトークンが生きていればそのまま入る。なければ静かに取得を試みる
  (async () => {
    const saved = readToken();
    if (saved) { accessToken = saved; enterWithToken(); return; }
    try {
      await loadGis();
      ensureClient().requestAccessToken({ prompt: '' });
    } catch (e) { /* ログイン画面のまま */ }
  })();

  async function onLogout() {
    if (accessToken && window.google && google.accounts && google.accounts.oauth2) {
      try { google.accounts.oauth2.revoke(accessToken); } catch (e) { /* already gone */ }
    }
    accessToken = null;
    try { sessionStorage.removeItem('prism-token'); } catch (e) {}
    detailsCache = null;
    rulesCache = null;
  }

  ui.configure({
    onLogin,
    onLogout,
    refresh: async (token) => {
      const snap = await loadAndMapIndex();
      ui.setSnapshot(snap, token);
    },
    loadRequest: async (requestId, fileId) => {
      if (fileId !== DETAILS_FILE_ID) throw new Error('unknown fileId for request ' + requestId);
      if (!detailsCache) detailsCache = await driveGetJson(DETAILS_FILE_ID);
      const d = detailsCache[requestId];
      if (!d || d.id !== requestId || !Array.isArray(d.events)) throw new Error('detail not found: ' + requestId);
      return d;
    },
    loadRule: async (ruleId) => {
      if (ruleId !== 'team-rules') return null;
      if (!rulesCache) rulesCache = await driveGetText(RULES_FILE_ID);
      return rulesCache;
    }
  });
})();
