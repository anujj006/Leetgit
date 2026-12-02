// GitHub side of LeetGit: turns a finished submission into files and commits
// them with the GitHub Contents API.

const API = 'https://api.github.com';

const EXTENSIONS = {
  'c++': 'cpp',
  cpp: 'cpp',
  c: 'c',
  java: 'java',
  python: 'py',
  python3: 'py',
  pythondata: 'py',
  python3data: 'py',
  javascript: 'js',
  typescript: 'ts',
  csharp: 'cs',
  'c#': 'cs',
  golang: 'go',
  go: 'go',
  rust: 'rs',
  kotlin: 'kt',
  swift: 'swift',
  scala: 'scala',
  ruby: 'rb',
  php: 'php',
  dart: 'dart',
  elixir: 'ex',
  erlang: 'erl',
  racket: 'rkt',
  haskell: 'hs',
  bash: 'sh',
  mysql: 'sql',
  mssql: 'sql',
  oraclesql: 'sql',
  postgresql: 'sql',
  sql: 'sql'
};

function ghHeaders(token) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

async function ghError(response) {
  let detail = '';
  try {
    const body = await response.json();
    detail = body && body.message ? `: ${body.message}` : '';
  } catch (_) {
    /* no json body */
  }
  if (response.status === 401) return 'GitHub rejected the token (401). Reconnect GitHub.';
  if (response.status === 403) return `GitHub denied the request (403)${detail}. Check the token has Contents: Read and write.`;
  if (response.status === 404) return 'Repository or branch not found, or the token cannot write to it (404).';
  if (response.status === 409) return 'The branch is empty; GitHub cannot commit to it yet.';
  return `GitHub error ${response.status}${detail}`;
}

function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

async function putFile(token, repo, path, content, message, branch) {
  const url = `${API}/repos/${repo}/contents/${encodePath(path)}`;
  const headers = ghHeaders(token);

  let sha;
  const existing = await fetch(url, { headers });
  if (existing.ok) {
    const body = await existing.json();
    if (!Array.isArray(body)) sha = body.sha;
  } else if (existing.status !== 404) {
    const error = new Error(await ghError(existing));
    error.status = existing.status;
    throw error;
  }

  const payload = { message, content: toBase64(content) };
  if (sha) payload.sha = sha;
  if (branch) payload.branch = branch;

  const response = await fetch(url, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const error = new Error(await ghError(response));
    error.status = response.status;
    throw error;
  }
  return response.json();
}

// The solution and its README are written at the same time, so one of them can
// arrive after the branch has already moved. That write only needs another go.
async function putFileAgain(token, repo, path, content, message, branch) {
  try {
    return await putFile(token, repo, path, content, message, branch);
  } catch (error) {
    if (error.status !== 409 && error.status !== 422) throw error;
    return putFile(token, repo, path, content, message, branch);
  }
}

function filePlan(payload) {
  const number = String(payload.question.number || '');
  const slug = payload.question.slug || 'problem';
  const folder = /^\d+$/.test(number) ? `${number.padStart(4, '0')}-${slug}` : slug;
  const ext = EXTENSIONS[(payload.lang || '').toLowerCase()] || 'txt';
  return { folder, file: `${folder}/solution.${ext}` };
}

// LeetCode's API exposes no complexity for a submission or a problem, so the
// README values are read off the accepted code: loop nesting, sorting, extra
// containers and recursion.
const NOISE = [
  [/\/\*[\s\S]*?\*\//g, ' '],
  [/\/\/[^\n]*/g, ' '],
  [/#[^\n]*/g, ' '],
  [/--[^\n]*/g, ' '],
  [/"(?:[^"\\\n]|\\.)*"/g, '""'],
  [/'(?:[^'\\\n]|\\.)*'/g, "''"],
  [/`(?:[^`\\]|\\.)*`/g, '``']
];

const RESERVED = new Set(['if', 'for', 'foreach', 'while', 'switch', 'catch', 'using', 'lock', 'return', 'sizeof', 'nameof', 'new', 'do', 'else', 'try', 'with', 'function', 'def', 'func']);
const SORTS = /\.sort\s*\(|\bsorted\s*\(|\bsort\s*\(|Collections\.sort|std::sort|Array\.Sort/i;
const WIDE_STORAGE = /\b(?:Dictionary|HashMap|HashSet|TreeMap|TreeSet|ArrayList|LinkedList|List|Map|Set|Deque|ArrayDeque|PriorityQueue|StringBuilder|vector|unordered_map|unordered_set|multiset|Counter|defaultdict|dict\s*\(|set\s*\(|list\s*\()\b|\.push\s*\(|\.append\s*\(|\.Add\s*\(|\.put\s*\(|\.insert\s*\(|=\s*\{\s*\}|=\s*\[\s*\]/i;
const VARIABLE_ARRAY = /\bnew\s+[A-Za-z_][\w<>,\s]*\[\s*[A-Za-z_]\w*\s*\]/;

function plainCode(code) {
  let text = String(code || '');
  for (const [pattern, replacement] of NOISE) text = text.replace(pattern, replacement);
  return text;
}

// Deepest chain of enclosing for/while loops, by indentation.
function maxLoopDepth(code) {
  const indents = [];
  let max = 0;
  for (const raw of code.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const indent = raw.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length;
    while (indents.length && indents[indents.length - 1] >= indent) indents.pop();
    if (/^(?:for|foreach|while)\b/.test(line)) {
      const depth = indents.length + 1;
      if (depth > max) max = depth;
      indents.push(indent);
    }
  }
  return max;
}

function isRecursive(code) {
  const braces = /([A-Za-z_$][\w$]*)\s*\([^;{}]*\)\s*\{/g;
  let match;
  while ((match = braces.exec(code)) !== null) {
    const name = match[1];
    if (RESERVED.has(name.toLowerCase())) continue;
    let depth = 0;
    let end = code.length;
    for (let i = match.index + match[0].length - 1; i < code.length; i += 1) {
      if (code[i] === '{') depth += 1;
      else if (code[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    const body = code.slice(match.index + match[0].length, end);
    if (new RegExp(`\\b${name}\\s*\\(`).test(body)) return true;
  }

  // Python: the body is every following line indented deeper than the def.
  const lines = code.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const def = lines[i].match(/^(\s*)def\s+([A-Za-z_]\w*)\s*\(/);
    if (!def) continue;
    if (RESERVED.has(def[2].toLowerCase())) continue;
    const base = def[1].length;
    const body = [];
    for (let j = i + 1; j < lines.length; j += 1) {
      const line = lines[j];
      if (!line.trim()) continue;
      if (line.match(/^\s*/)[0].length <= base) break;
      body.push(line);
    }
    if (new RegExp(`\\b${def[2]}\\s*\\(`).test(body.join('\n'))) return true;
  }
  return false;
}

function complexityFor(code) {
  const source = plainCode(code);
  const depth = maxLoopDepth(source);
  const recursive = isRecursive(source);
  const sorted = SORTS.test(source);
  const binary = /\bmid\b|\bmidpoint\b/i.test(source) && /while\s*\(/.test(source);

  let time;
  if (binary && depth <= 1) time = 'O(log n)';
  else if (depth >= 3) time = 'O(n³)';
  else if (depth === 2) time = 'O(n²)';
  else if (depth === 1 || recursive) time = sorted ? 'O(n log n)' : 'O(n)';
  else time = sorted ? 'O(n log n)' : 'O(1)';

  const space = recursive || WIDE_STORAGE.test(source) || VARIABLE_ARRAY.test(source) ? 'O(n)' : 'O(1)';
  return { time, space };
}

function readmeFor(payload) {
  const question = payload.question;
  const complexity = complexityFor(payload.code);
  const lines = [`# ${question.number ? `${question.number}. ` : ''}${question.title}`, ''];
  if (question.difficulty) lines.push(`- **Difficulty:** ${question.difficulty}`);
  lines.push(`- **Time complexity:** ${complexity.time}`);
  lines.push(`- **Space complexity:** ${complexity.space}`);
  if (payload.langName) lines.push(`- **Language:** ${payload.langName}`);
  if (payload.runtime) lines.push(`- **Runtime:** ${payload.runtime}`);
  if (payload.memory) lines.push(`- **Memory:** ${payload.memory}`);
  if (payload.timestamp) {
    const date = new Date(payload.timestamp * 1000).toISOString().slice(0, 10);
    lines.push(`- **Submitted:** ${date}`);
  }
  lines.push('', `[Open on LeetCode](https://leetcode.com/problems/${question.slug}/)`);
  return `${lines.join('\n')}\n`;
}

async function setBadge(text, color) {
  try {
    await chrome.action.setBadgeBackgroundColor({ color: color || '#2ea043' });
    await chrome.action.setBadgeText({ text });
  } catch (_) {
    /* badge is cosmetic */
  }
}

function shorten(text, limit) {
  const value = String(text || '');
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}

function localDayKey(ts) {
  const date = new Date(ts);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function record(entry) {
  const { history } = await chrome.storage.local.get('history');
  const list = Array.isArray(history) ? history : [];
  list.unshift(entry);
  await chrome.storage.local.set({ history: list.slice(0, 20) });

  // history only keeps 20 entries, so the all-time totals live here: `pushDays`
  // marks the local day of every successful push (for the streak) and
  // `pushTotal` counts them.
  if (!entry.ok) return;
  const { pushDays, pushTotal } = await chrome.storage.local.get(['pushDays', 'pushTotal']);
  const days = Array.isArray(pushDays) ? pushDays.slice() : [];
  const key = localDayKey(entry.at || Date.now());
  const patch = { pushTotal: (Number.isFinite(pushTotal) ? pushTotal : 0) + 1 };
  if (!days.includes(key)) {
    days.push(key);
    days.sort();
    patch.pushDays = days;
  }
  await chrome.storage.local.set(patch);
}

// A submission may arrive twice (network hook and the poller); keep the second
// one from racing the first into a duplicate commit.
const inFlight = new Set();

async function handlePush(payload) {
  const question = (payload && payload.question) || {};
  const label = (payload && (payload.langName || payload.lang)) || 'solution';
  const id = payload && payload.submissionId ? String(payload.submissionId) : '';
  let folder = question.slug || '';

  if (id && inFlight.has(id)) return { ok: true, skipped: true };
  if (id) inFlight.add(id);

  try {
    const store = await chrome.storage.local.get(['github', 'pushed']);
    const pushed = Array.isArray(store.pushed) ? store.pushed : [];

    if (id && pushed.includes(id)) return { ok: true, skipped: true };

    const github = store.github;
    if (!github || !github.token) {
      throw new Error('GitHub is not connected. Open LeetGit and add a token.');
    }
    if (!github.repo) {
      throw new Error('No repository selected. Open LeetGit and pick a repo.');
    }
    if (!payload.code) throw new Error('LeetCode returned an empty submission.');

    const plan = filePlan(payload);
    folder = plan.folder;
    const file = plan.file;
    const branch = github.repo.branch || undefined;

    // The README goes out alongside the solution rather than after it, and
    // nothing waits on it before the badge and the history are written.
    const readme = putFileAgain(
      github.token,
      github.repo.fullName,
      `${folder}/README.md`,
      readmeFor(payload),
      `Add ${folder} details`,
      branch
    ).catch(() => {
      /* the solution is what matters */
    });

    const saved = await putFileAgain(
      github.token,
      github.repo.fullName,
      file,
      payload.code,
      `Add ${folder} (${label})`,
      branch
    );

    if (id) pushed.push(id);
    await chrome.storage.local.set({ pushed: pushed.slice(-100) });

    await record({
      at: Date.now(),
      ok: true,
      number: question.number,
      title: question.title,
      difficulty: question.difficulty || '',
      lang: label,
      folder,
      url: (saved.content && saved.content.html_url) || github.repo.fullName
    });

    await setBadge('OK');
    // Already in flight; waiting here only keeps the worker alive until it lands.
    await readme;
    return { ok: true, folder };
  } catch (error) {
    // Every failure is recorded, including setup problems, so the popup always
    // says why a solution did not reach GitHub.
    await record({
      at: Date.now(),
      ok: false,
      number: question.number,
      title: question.title,
      lang: label,
      folder,
      message: shorten(error.message, 160)
    });
    await setBadge('!', '#d1242f');
    throw error;
  } finally {
    if (id) inFlight.delete(id);
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message || typeof message.type !== 'string') return;

  if (message.type === 'leetgit:push') {
    handlePush(message.payload)
      .then(respond)
      .catch((error) => respond({ ok: false, message: error.message }));
    return true;
  }

  if (message.type === 'leetgit:error') {
    record({ at: Date.now(), ok: false, message: shorten(message.reason, 160), title: '', number: '' })
      .then(() => respond({ ok: true }))
      .catch(() => respond({ ok: true }));
    return true;
  }

  return undefined;
});
