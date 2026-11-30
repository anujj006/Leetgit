const $ = (id) => document.getElementById(id);

const state = { github: null, repos: [], loadedRepos: false };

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

function paintGithub() {
  const connected = Boolean(state.github && state.github.token);
  $('gh-setup').hidden = connected;
  $('gh-repo').hidden = !connected;

  const pill = $('gh-pill');
  pill.textContent = connected ? 'Connected' : 'Not connected';
  pill.classList.toggle('good', connected);

  const repo = connected && state.github.repo ? state.github.repo.fullName : '';
  const target = $('target-pill');
  target.textContent = repo || 'No repo';
  target.classList.toggle('quiet', !repo);

  if (connected) {
    $('gh-user').textContent = `@${state.github.user || 'github'}`;
    if (!state.loadedRepos) loadRepos();
  }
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
    setMsg(state.repos.length ? '' : 'This token cannot write to any repository yet.');
  } catch (error) {
    state.loadedRepos = false;
    setMsg(error.message, true);
  }
}

function paintHistory(list) {
  const ul = $('history');
  ul.innerHTML = '';

  if (!Array.isArray(list) || !list.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Nothing pushed yet.';
    ul.append(li);
    return;
  }

  for (const item of list) {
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
    ul.append(li);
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
  chrome.action.setBadgeText({ text: '' });

  const { github, history } = await chrome.storage.local.get(['github', 'history']);
  state.github = github || null;

  paintGithub();
  paintHistory(history);
  checkLeetcode();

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
  });

  $('open-leetcode').addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://leetcode.com/problemset/' });
  });
}

init();
