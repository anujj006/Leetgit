const $ = (id) => document.getElementById(id);

const state = {
  github: null,
  repos: [],
  loadedRepos: false,
  history: [],
  historyQuery: '',
  historyDifficulty: 'all'
};

const VIEWS = ['setup', 'dashboard', 'settings', 'history'];

function applyTheme(theme) {
  const light = theme === 'light';
  document.documentElement.classList.toggle('light', light);
  const label = light ? 'Switch to dark mode' : 'Switch to light mode';
  $('theme-toggle').title = label;
  $('theme-toggle').setAttribute('aria-label', label);
}

function showView(name) {
  const view = VIEWS.includes(name) ? name : 'setup';
  for (const key of VIEWS) $(`view-${key}`).hidden = key !== view;

  const inSetup = view === 'setup';
  $('nav-help').hidden = !inSetup;
  $('nav-home').hidden = inSetup;
  $('nav-settings').hidden = inSetup;
  $('nav-home').classList.toggle('is-active', view === 'dashboard');
  $('nav-settings').classList.toggle('is-active', view === 'settings');
  document.body.dataset.view = view;
  if (view === 'settings') paintSettings();
  window.scrollTo(0, 0);
}

function ghHeaders(token) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

async function apiError(response) {
  let detail = '';
  try {
    const body = await response.json();
    detail = body && body.message ? `: ${body.message}` : '';
  } catch (_) {
    /* no json body */
  }
  if (response.status === 401) return 'GitHub rejected that token (401).';
  if (response.status === 403) return `GitHub denied the request (403)${detail}.`;
  return `GitHub error ${response.status}${detail}`;
}

function setMsg(text, isError) {
  const el = $('gh-msg');
  el.textContent = text || '';
  el.classList.toggle('error', Boolean(isError));
}

function timeAgo(at) {
  const seconds = Math.round((Date.now() - at) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
  return `${Math.round(seconds / 86400)}d ago`;
}

// Settings follows the Stitch "Repository & Branch" screen: one card holding the
// account handle, the target repository and its branch, then the Save and
// Disconnect actions that sit outside the card.
function paintSettings() {
  const connected = Boolean(state.github && state.github.token);
  const repo = connected && state.github.repo ? state.github.repo : null;

  $('settings-user').textContent = connected ? `@${state.github.user || 'github'}` : '@—';

  const select = $('settings-repo-select');
  const list = state.repos.length
    ? state.repos.map((item) => ({ fullName: item.full_name, branch: item.default_branch }))
    : repo
      ? [{ fullName: repo.fullName, branch: repo.branch }]
      : [];
  const saved = repo ? repo.fullName : '';
  const previous = select.value;

  select.innerHTML = '';
  select.disabled = !connected || !list.length;
  if (!list.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = connected ? 'Loading repositories…' : 'Not connected';
    select.append(option);
  }

  for (const item of list) {
    const option = document.createElement('option');
    option.value = item.fullName;
    option.textContent = item.fullName;
    select.append(option);
  }

  // Keep whatever the user picked in the list; otherwise fall back to the saved
  // repo, then to the first writable one.
  const pickable = (name) => list.some((item) => item.fullName === name);
  if (pickable(previous)) select.value = previous;
  else if (pickable(saved)) select.value = saved;
  else if (list.length) select.value = list[0].fullName;

  // The branch belongs to the repository on screen, not to the previously saved
  // one: a different repo shows its own default until it is saved.
  const shown = list.find((item) => item.fullName === select.value);
  const branch = $('settings-branch');
  if (document.activeElement !== branch) {
    branch.value = shown ? (shown.fullName === saved ? repo.branch : shown.branch) : '';
  }
  branch.placeholder = shown ? shown.branch : 'main';
  branch.disabled = !connected;
  $('disconnect').disabled = !connected;
}

function paintGithub() {
  const connected = Boolean(state.github && state.github.token);
  const repo = connected && state.github.repo ? state.github.repo : null;

  $('gh-setup').hidden = connected;
  $('gh-repo').classList.toggle('locked', !connected);
  $('repo-lock').hidden = connected;
  $('repo-account').hidden = !connected;
  for (const id of ['repo-filter', 'repo-select', 'save-repo', 'refresh']) {
    $(id).disabled = !connected;
  }

  const pill = $('gh-pill');
  pill.textContent = connected ? (repo ? 'Synced' : 'Setup') : 'Not connected';
  pill.classList.toggle('good', Boolean(repo));
  pill.classList.toggle('quiet', connected && !repo);

  const target = $('target-pill');
  target.textContent = repo ? repo.name : 'No repo';
  target.classList.toggle('quiet', !repo);

  if (connected) $('gh-user').textContent = `@${state.github.user || 'github'}`;

  $('dash-repo').textContent = repo ? repo.fullName : 'No repository yet';
  $('dash-branch').textContent = repo ? repo.branch : '—';
  paintSettings();

  if (connected && !state.loadedRepos) loadRepos();
  paintStats();
}

const DAY_MS = 86400000;

function localDayKey(ts) {
  const date = new Date(ts);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dayStart(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day).getTime();
}

// background.js marks every successful push's local day in `pushDays`, so this
// covers every push ever made instead of the 20 entries history keeps. A day
// counts as the run continuing from today, or from yesterday before a push
// today, so a streak does not break at midnight.
function pushStreak() {
  const days = new Set(
    (Array.isArray(state.pushDays) ? state.pushDays : []).filter((key) => /^\d{4}-\d{2}-\d{2}$/.test(key))
  );
  const today = localDayKey(Date.now());
  const yesterday = localDayKey(dayStart(today) - DAY_MS);
  let cursor = days.has(today) ? today : days.has(yesterday) ? yesterday : null;

  let count = 0;
  while (cursor && days.has(cursor)) {
    count += 1;
    cursor = localDayKey(dayStart(cursor) - DAY_MS);
  }
  return count;
}

function paintStats() {
  const list = Array.isArray(state.history) ? state.history : [];
  const ok = list.filter((item) => item.ok);
  const known = ok.filter((item) => item.difficulty);

  const count = (level) => known.filter((item) => String(item.difficulty).toLowerCase() === level).length;
  const easy = count('easy');
  const medium = count('medium');
  const hard = count('hard');

  $('stat-pushed').textContent = Number.isFinite(state.pushTotal) ? state.pushTotal : ok.length;
  $('stat-easy').textContent = easy;
  $('stat-medium').textContent = medium;
  $('stat-hard').textContent = hard;

  const total = Math.max(known.length, 1);
  $('bar-easy').style.width = `${(easy / total) * 100}%`;
  $('bar-medium').style.width = `${(medium / total) * 100}%`;
  $('bar-hard').style.width = `${(hard / total) * 100}%`;

  const last = list[0];
  $('dash-last').textContent = last
    ? `${last.ok ? 'Last push' : 'Last attempt'} ${timeAgo(last.at || Date.now())}`
    : 'No pushes yet';

  $('progress-sub').textContent = `${pushStreak()} day push streak`;
}

function paintRepos() {
  const select = $('repo-select');
  const needle = $('repo-filter').value.trim().toLowerCase();
  const chosen = state.github && state.github.repo ? state.github.repo.fullName : '';
  const list = state.repos.filter((repo) => !needle || repo.full_name.toLowerCase().includes(needle));

  select.innerHTML = '';
  if (!list.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = state.repos.length ? 'No match' : 'No writable repositories';
    select.append(option);
    return;
  }

  for (const repo of list) {
    const option = document.createElement('option');
    option.value = repo.full_name;
    option.textContent = `${repo.full_name} · ${repo.default_branch}`;
    if (repo.full_name === chosen) option.selected = true;
    select.append(option);
  }

  if (!list.some((repo) => repo.full_name === chosen)) select.value = list[0].full_name;
}

async function loadRepos() {
  if (!state.github || !state.github.token) return;
  state.loadedRepos = true;
  setMsg('Loading repositories…');

  try {
    const response = await fetch(
      'https://api.github.com/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member',
      { headers: ghHeaders(state.github.token) }
    );
    if (!response.ok) throw new Error(await apiError(response));

    const repos = await response.json();
    state.repos = repos.filter((repo) => !repo.permissions || repo.permissions.push);
    paintRepos();
    paintSettings();
    setMsg(state.repos.length ? '' : 'This token cannot write to any repository yet.');
  } catch (error) {
    state.loadedRepos = false;
    setMsg(error.message, true);
  }
}

function buildRow(item) {
  const li = document.createElement('li');
  const top = document.createElement('div');
  top.className = 'top';

  const name = document.createElement('div');
  name.className = item.ok ? 'name' : 'name bad';
  const label = item.number ? `${item.number}. ${item.title || ''}` : item.title || 'Push failed';

  if (item.ok && typeof item.url === 'string' && /^https?:\/\//.test(item.url)) {
    const link = document.createElement('a');
    link.href = item.url;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.textContent = label;
    name.append(link);
  } else {
    name.textContent = label;
  }

  const meta = document.createElement('div');
  meta.className = 'meta';
  meta.textContent = timeAgo(item.at || Date.now());

  top.append(name, meta);

  const sub = document.createElement('div');
  sub.className = item.ok ? 'hint' : 'hint bad';
  sub.textContent = item.ok
    ? [item.folder, item.lang].filter(Boolean).join(' · ')
    : item.message || 'Push failed';

  li.append(top, sub);
  return li;
}

function paintList(id, list, limit, emptyText) {
  const ul = $(id);
  ul.innerHTML = '';

  if (!Array.isArray(list) || !list.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = emptyText;
    ul.append(li);
    return;
  }

  for (const item of list.slice(0, limit)) ul.append(buildRow(item));
}

const CHECK_ICON =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.7 7.7-5.4 5.4a1 1 0 0 1-1.4 0L7.3 12.5a1 1 0 0 1 1.4-1.4l1.9 1.9 4.7-4.7a1 1 0 0 1 1.4 1.4z"/></svg>';
const WARN_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.2" stroke-linecap="round"/><circle cx="12" cy="16.3" r="1" fill="currentColor" stroke="none"/></svg>';

// History rows follow the Stitch "Push History" screen: number + title, a
// difficulty chip with language and age, and a status mark on the right.
function buildHistoryRow(item) {
  const li = document.createElement('li');
  li.className = item.ok ? 'hist-item' : 'hist-item failed';

  const main = document.createElement('div');
  main.className = 'hist-main';

  const line = document.createElement('div');
  line.className = 'hist-line';
  if (item.number) {
    const number = document.createElement('span');
    number.className = 'hist-number';
    number.textContent = String(item.number).padStart(4, '0');
    line.append(number);
  }

  const linked = item.ok && typeof item.url === 'string' && /^https?:\/\//.test(item.url);
  const title = document.createElement(linked ? 'a' : 'span');
  title.className = 'hist-title';
  title.textContent = item.title || (item.ok ? 'Untitled' : 'Push failed');
  if (linked) {
    title.href = item.url;
    title.target = '_blank';
    title.rel = 'noreferrer';
  }
  line.append(title);
  main.append(line);

  const meta = document.createElement('div');
  meta.className = 'hist-meta';
  const level = String(item.difficulty || '').toLowerCase();
  if (level === 'easy' || level === 'medium' || level === 'hard') {
    const chip = document.createElement('span');
    chip.className = `chip ${level}`;
    chip.textContent = level.charAt(0).toUpperCase() + level.slice(1);
    meta.append(chip);
  }

  const sub = document.createElement('span');
  sub.className = item.ok ? 'hist-sub' : 'hist-sub failed';
  sub.textContent = item.ok
    ? [item.lang, timeAgo(item.at || Date.now())].filter(Boolean).join(' · ')
    : `Push failed · ${timeAgo(item.at || Date.now())}`;
  meta.append(sub);
  main.append(meta);

  if (!item.ok && item.message) {
    const message = document.createElement('p');
    message.className = 'hist-message';
    message.textContent = item.message;
    main.append(message);
  }

  const status = document.createElement('span');
  status.className = item.ok ? 'hist-status ok' : 'hist-status failed';
  status.title = item.ok ? 'Synced' : item.message || 'Push failed';
  status.innerHTML = item.ok ? CHECK_ICON : WARN_ICON;

  li.append(main, status);
  return li;
}

function historyVisible() {
  const query = state.historyQuery.trim().toLowerCase().replace(/^#/, '');
  const difficulty = state.historyDifficulty;

  return state.history.filter((item) => {
    const level = String(item.difficulty || '').toLowerCase();
    if (difficulty !== 'all' && level !== difficulty) return false;
    if (!query) return true;

    const number = String(item.number || '');
    const haystack = [number, number.padStart(4, '0'), item.title || '', item.lang || '', item.folder || '', level]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

function paintHistoryView() {
  const list = historyVisible();
  const ul = $('history');
  ul.innerHTML = '';
  for (const item of list.slice(0, 20)) ul.append(buildHistoryRow(item));

  const filtering = Boolean(state.historyQuery.trim()) || state.historyDifficulty !== 'all';
  const total = Number.isFinite(state.pushTotal) ? state.pushTotal : state.history.length;

  const empty = $('history-empty');
  empty.hidden = list.length > 0;
  empty.querySelector('p').textContent = state.history.length
    ? 'No matching commits found.'
    : total > 0
      ? 'No pushes recorded on this device yet.'
      : 'Nothing pushed yet.';

  $('history-count').textContent = filtering
    ? `${list.length} of ${state.history.length}`
    : `${total} commit${total === 1 ? '' : 's'}`;
}

function paintHistory(list) {
  state.history = Array.isArray(list) ? list : [];
  paintList('dash-recent', state.history, 3, 'Nothing pushed yet.');
  paintHistoryView();
  paintStats();
}

const DIFFICULTY_IN_README = /\*\*Difficulty:\*\*\s*(Easy|Medium|Hard)/i;

async function fetchDifficulty(item) {
  const repo = state.github && state.github.repo;
  if (!repo || !item.folder) return '';

  const path = `${item.folder}/README.md`;
  const url = `https://api.github.com/repos/${repo.fullName}/contents/${path}?ref=${encodeURIComponent(repo.branch)}`;
  const response = await fetch(url, { headers: ghHeaders(state.github.token) });
  if (!response.ok) return '';

  const body = await response.json();
  if (!body || !body.content) return '';

  const text = atob(body.content.replace(/\s/g, ''));
  const match = text.match(DIFFICULTY_IN_README);
  if (!match) return '';

  const level = match[1].toLowerCase();
  return level.charAt(0).toUpperCase() + level.slice(1);
}

// Pushes recorded before difficulty was stored can recover it from the
// README.md that background.js wrote into the same problem folder. Each entry
// is attempted once — remembered in `difficultyTried` so a README that 404s is
// not requested again on every popup open.
function historyKey(item) {
  return `${item.at || 0}|${item.folder || ''}`;
}

async function backfillDifficulty() {
  if (!state.github || !state.github.token || !state.github.repo) return;
  const missing = state.history.filter((item) => item.ok && item.folder && !item.difficulty);
  if (!missing.length) return;

  const store = await chrome.storage.local.get('difficultyTried');
  const tried = new Set(Array.isArray(store.difficultyTried) ? store.difficultyTried : []);
  const fresh = missing.filter((item) => !tried.has(historyKey(item)));
  if (!fresh.length) return;

  const levels = await Promise.all(fresh.map((item) => fetchDifficulty(item).catch(() => '')));
  const found = new Map();
  fresh.forEach((item, index) => {
    if (levels[index]) found.set(item, levels[index]);
    tried.add(historyKey(item));
  });

  await chrome.storage.local.set({ difficultyTried: [...tried].slice(-200) });

  if (!found.size) return;
  const repaired = state.history.map((item) =>
    found.has(item) ? { ...item, difficulty: found.get(item) } : item
  );
  await chrome.storage.local.set({ history: repaired });
  paintHistory(repaired);
}

const PROBLEM_FOLDER = /^\d+-[a-z0-9-]+$/i;

// `pushTotal` only starts counting when this install first sees a push, while
// the repo already holds one folder per problem ever committed. Those folders
// are therefore a lower bound on the lifetime total: raise the counter to them,
// never lower it.
async function backfillLifetime() {
  const github = state.github;
  if (!github || !github.token || !github.repo) return;

  try {
    const repo = github.repo;
    const url = `https://api.github.com/repos/${repo.fullName}/contents/?ref=${encodeURIComponent(repo.branch)}`;
    const response = await fetch(url, { headers: ghHeaders(github.token) });
    if (!response.ok) return;

    const entries = await response.json();
    if (!Array.isArray(entries)) return;

    const folders = entries.filter((entry) => entry && PROBLEM_FOLDER.test(String(entry.name || ''))).length;
    const known = Number.isFinite(state.pushTotal) ? state.pushTotal : 0;
    if (folders <= known) return;

    state.pushTotal = folders;
    await chrome.storage.local.set({ pushTotal: folders });
    paintStats();
  } catch (_) {
    /* offline or rate limited: the stored counter still stands */
  }
}

async function checkLeetcode() {
  const pill = $('lc-pill');
  try {
    const cookie = await chrome.cookies.get({ url: 'https://leetcode.com/', name: 'LEETCODE_SESSION' });
    const signedIn = Boolean(cookie && cookie.value);
    pill.textContent = signedIn ? 'Signed in' : 'Not signed in';
    pill.classList.toggle('good', signedIn);
    pill.classList.toggle('quiet', !signedIn);
  } catch (_) {
    pill.textContent = 'Unknown';
  }
}

async function init() {
  try {
    chrome.action.setBadgeText({ text: '' });
  } catch (_) {
    /* badge is cosmetic */
  }

  try {
    $('footer-version').textContent = `v${chrome.runtime.getManifest().version}`;
  } catch (_) {
    /* keep the static version label */
  }

  const { github, history, theme, pushDays, pushTotal } = await chrome.storage.local.get([
    'github',
    'history',
    'theme',
    'pushDays',
    'pushTotal'
  ]);
  state.github = github || null;
  const recorded = Array.isArray(history) ? history.filter((item) => item.ok) : [];

  // Installs from before the day log have no `pushDays`/`pushTotal` yet: seed
  // both from the recorded history so they start from real pushes, then
  // background.js keeps counting every new one.
  if (!Array.isArray(pushDays) || !pushDays.length) {
    state.pushDays = [...new Set(recorded.filter((item) => item.at).map((item) => localDayKey(item.at)))];
    if (state.pushDays.length) await chrome.storage.local.set({ pushDays: state.pushDays });
  } else {
    state.pushDays = pushDays;
  }

  if (Number.isFinite(pushTotal)) {
    state.pushTotal = pushTotal;
  } else {
    state.pushTotal = recorded.length;
    if (state.pushTotal) await chrome.storage.local.set({ pushTotal: state.pushTotal });
  }
  applyTheme(theme === 'light' ? 'light' : 'dark');

  paintGithub();
  paintHistory(history);
  checkLeetcode();
  backfillDifficulty();
  backfillLifetime();

  const connected = Boolean(state.github && state.github.token);
  showView(connected && state.github.repo ? 'dashboard' : 'setup');

  $('token').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') $('connect').click();
  });

  $('connect').addEventListener('click', async () => {
    const token = $('token').value.trim();
    if (!token) {
      setMsg('Paste a GitHub token first.', true);
      return;
    }

    const button = $('connect');
    button.disabled = true;
    setMsg('Checking token…');

    try {
      const response = await fetch('https://api.github.com/user', { headers: ghHeaders(token) });
      if (!response.ok) throw new Error(await apiError(response));
      const user = await response.json();

      state.github = { token, user: user.login, repo: null };
      state.loadedRepos = false;
      await chrome.storage.local.set({ github: state.github });

      $('token').value = '';
      paintGithub();
      setMsg('Connected. Choose a repository below.');
    } catch (error) {
      setMsg(error.message, true);
    } finally {
      button.disabled = false;
    }
  });

  $('disconnect').addEventListener('click', async () => {
    state.github = null;
    state.repos = [];
    state.loadedRepos = false;
    await chrome.storage.local.remove('github');
    $('repo-select').innerHTML = '';
    paintGithub();
    showView('setup');
    setMsg('Disconnected. Your token was removed from this browser.');
  });

  $('repo-filter').addEventListener('input', paintRepos);

  $('refresh').addEventListener('click', () => {
    state.loadedRepos = false;
    loadRepos();
  });

  $('save-repo').addEventListener('click', async () => {
    const full = $('repo-select').value;
    const repo = state.repos.find((item) => item.full_name === full);
    if (!repo) {
      setMsg('Pick a repository first.', true);
      return;
    }

    state.github = {
      ...state.github,
      repo: {
        fullName: repo.full_name,
        owner: repo.owner.login,
        name: repo.name,
        branch: repo.default_branch
      }
    };
    await chrome.storage.local.set({ github: state.github });
    paintGithub();
    setMsg(`Pushing to ${repo.full_name} (${repo.default_branch}).`);
    showView('dashboard');
  });

  $('open-leetcode').addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://leetcode.com/problemset/' });
  });

  $('history-search').addEventListener('input', () => {
    state.historyQuery = $('history-search').value;
    paintHistoryView();
  });

  for (const pill of document.querySelectorAll('.filter-pill')) {
    pill.addEventListener('click', () => {
      state.historyDifficulty = pill.dataset.filter;
      for (const other of document.querySelectorAll('.filter-pill')) {
        other.setAttribute('aria-selected', String(other === pill));
      }
      paintHistoryView();
    });
  }

  $('theme-toggle').addEventListener('click', async () => {
    const next = document.documentElement.classList.contains('light') ? 'dark' : 'light';
    applyTheme(next);
    await chrome.storage.local.set({ theme: next });
  });

  $('nav-home').addEventListener('click', () => showView('dashboard'));
  $('nav-settings').addEventListener('click', () => showView('settings'));
  $('view-all').addEventListener('click', () => showView('history'));
  $('manage-account').addEventListener('click', () => showView('settings'));
  $('settings-back').addEventListener('click', () => showView('dashboard'));
  $('settings-repo-select').addEventListener('change', paintSettings);

  $('save-settings').addEventListener('click', async () => {
    if (!state.github || !state.github.token) return;

    const full = $('settings-repo-select').value;
    const picked = state.repos.find((item) => item.full_name === full);
    const base = picked
      ? {
          fullName: picked.full_name,
          owner: picked.owner.login,
          name: picked.name,
          branch: picked.default_branch
        }
      : state.github.repo;
    if (!base) {
      setMsg('Pick a repository first.', true);
      return;
    }

    const branch = $('settings-branch').value.trim() || base.branch;
    state.github = { ...state.github, repo: { ...base, branch } };
    await chrome.storage.local.set({ github: state.github });
    paintGithub();

    const pill = $('save-pill');
    pill.hidden = false;
    setTimeout(() => {
      pill.hidden = true;
    }, 1800);
    setMsg(`Pushing to ${base.fullName} (${branch}).`);
  });
}

init();
