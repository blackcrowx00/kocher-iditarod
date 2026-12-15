// Where the admin page keeps its GitHub connection. The token lives only in
// this browser: localStorage if "remember on this device" is ticked,
// otherwise sessionStorage (gone when the tab closes). Never in the repo.
const KEY = 'kocher-iditarod-admin';

export function loadSettings() {
  for (const store of [localStorage, sessionStorage]) {
    try {
      const raw = store.getItem(KEY);
      if (raw) return { ...JSON.parse(raw), remember: store === localStorage };
    } catch { /* storage blocked or bad JSON: treat as not set */ }
  }
  return null;
}

export function saveSettings({ token, owner, repo, branch }, remember) {
  clearSettings();
  const value = JSON.stringify({ token, owner, repo, branch });
  (remember ? localStorage : sessionStorage).setItem(KEY, value);
}

export function clearSettings() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
}

// On GitHub Pages the address says which repository this is:
// <owner>.github.io/<repo>/ . Elsewhere (local preview) it has to be typed.
export function guessRepo(loc = location) {
  const m = /^([a-z0-9-]+)\.github\.io$/i.exec(loc.hostname);
  if (!m) return { owner: '', repo: '' };
  const first = loc.pathname.split('/').filter(Boolean)[0];
  return { owner: m[1], repo: first ?? `${m[1]}.github.io` };
}

// Where an organizer makes the token (opens in a new tab).
export const TOKEN_PAGE = 'https://github.com/settings/personal-access-tokens/new';
