// Runs in the extension's isolated world on leetcode.com. It learns that a
// submission was accepted — from hook.js (network sniffing) or by asking
// LeetCode for recently accepted submissions, whichever happens first — then
// reads the code with the user's own session and hands it to background.js.
(() => {
  if (window.__leetgitBridge) return;
  window.__leetgitBridge = true;

  const ACCEPTED = 10;
  const RECENT_WINDOW = 15 * 60; // only submissions this recent get auto-pushed
  const POLL_MS = 3000;
  const BURST_MS = 900; // cadence right after the Submit button is clicked

  const resolved = new Set(); // ids already handed to background.js
  const stale = new Set(); // ids too old to push, checked once
  const slugCache = new Map();
  let username = null;
  let detailsTier = 0;

  // Widest first. If LeetCode ever renames a field we fall back to a narrower
  // query instead of losing the submission entirely.
  const DETAILS_QUERIES = [
    `query submissionDetails($submissionId: Int!) {
  submissionDetails(submissionId: $submissionId) {
    code
    statusCode
    timestamp
    runtimeDisplay
    memoryDisplay
    lang { name verboseName }
  }
}`,
    `query submissionDetails($submissionId: Int!) {
  submissionDetails(submissionId: $submissionId) {
    code
    statusCode
    timestamp
    lang { name verboseName }
  }
}`,
    `query submissionDetails($submissionId: Int!) {
  submissionDetails(submissionId: $submissionId) {
    code
    statusCode
    lang { name }
  }
}`
  ];

  const QUESTION_QUERY = `query questionTitle($titleSlug: String!) {
  question(titleSlug: $titleSlug) {
    questionFrontendId
    title
    titleSlug
    difficulty
  }
}`;

  const STATUS_QUERY = `query userStatus {
  userStatus {
    username
    isSignedIn
  }
}`;

  const RECENT_QUERY = `query recentAcSubmissions($username: String!) {
  recentAcSubmissionList(username: $username, limit: 15) {
    id
    title
    titleSlug
    timestamp
  }
}`;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function csrfToken() {
    const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : '';
  }

  async function gql(query, variables) {
    const response = await fetch('https://leetcode.com/graphql/', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'x-csrftoken': csrfToken()
      },
      body: JSON.stringify({ query, variables })
    });

    if (!response.ok) {
      throw new Error(`LeetCode answered ${response.status}. Sign in at leetcode.com and try again.`);
    }

    const json = await response.json();
    if (Array.isArray(json.errors) && json.errors.length) {
      throw new Error(json.errors[0].message || 'LeetCode rejected the request.');
    }
    return json.data || {};
  }

  function send(message) {
    try {
      chrome.runtime.sendMessage(message, () => void chrome.runtime.lastError);
    } catch (_) {
      /* extension was reloaded; the next submission will reconnect */
    }
  }

  // Returns { details } while the judge runs, or { error } when it never works.
  async function fetchDetails(submissionId) {
    while (detailsTier < DETAILS_QUERIES.length) {
      try {
        const data = await gql(DETAILS_QUERIES[detailsTier], { submissionId: Number(submissionId) });
        return { details: data.submissionDetails || null };
      } catch (error) {
        if (/answered (401|403|429)|Sign in/i.test(error.message)) throw error;
        detailsTier += 1; // unknown field or shape: try a narrower query
      }
    }
    return { error: 'LeetCode changed its submission API. Update the extension.' };
  }

  async function questionFor(slug) {
    if (slugCache.has(slug)) return slugCache.get(slug);
    try {
      const data = await gql(QUESTION_QUERY, { titleSlug: slug });
      const question = data.question || null;
      if (question) slugCache.set(slug, question);
      return question;
    } catch (_) {
      return null;
    }
  }

  async function resolve(submissionId, slugHint) {
    const id = String(submissionId);
    if (!id || resolved.has(id) || stale.has(id)) return;
    resolved.add(id);

    const slug = slugHint || (location.pathname.match(/\/problems\/([^/]+)/) || [])[1] || '';

    // The judge needs a moment after the code is submitted.
    let details = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      let result;
      try {
        result = await fetchDetails(id);
      } catch (error) {
        send({ type: 'leetgit:error', reason: error.message });
        return;
      }
      if (result.error) {
        send({ type: 'leetgit:error', reason: result.error });
        return;
      }
      details = result.details;
      if (details && details.statusCode != null) break;
      await sleep(600);
    }

    if (!details || details.statusCode == null) {
      send({ type: 'leetgit:error', reason: 'Timed out waiting for the LeetCode judge.' });
      return;
    }

    // Only accepted solutions are pushed.
    if (details.statusCode !== ACCEPTED) return;

    if (!slug) {
      send({ type: 'leetgit:error', reason: 'Could not tell which problem this was (open the problem page first).' });
      return;
    }

    const question = await questionFor(slug);
    if (!question) {
      send({ type: 'leetgit:error', reason: `Could not load problem details for "${slug}".` });
      return;
    }

    send({
      type: 'leetgit:push',
      payload: {
        submissionId: id,
        code: details.code || '',
        lang: (details.lang && details.lang.name) || '',
        langName: (details.lang && details.lang.verboseName) || '',
        runtime: details.runtimeDisplay || '',
        memory: details.memoryDisplay || '',
        timestamp: details.timestamp || Math.floor(Date.now() / 1000),
        question: {
          number: question.questionFrontendId || '',
          title: question.title || slug,
          slug: question.titleSlug || slug,
          difficulty: question.difficulty || ''
        }
      }
    });
  }

  async function signedInUser() {
    if (username) return username;
    try {
      const data = await gql(STATUS_QUERY, {});
      const status = data.userStatus || {};
      if (status.isSignedIn && status.username) username = status.username;
    } catch (_) {
      /* not signed in, or LeetCode is unhappy; the hook may still fire */
    }
    return username;
  }

  // Safety net: LeetCode's own list of recent accepted submissions. This does
  // not depend on the shape of the judge requests, so a submission still gets
  // pushed even if hook.js recognises nothing.
  async function pollRecent() {
    const user = await signedInUser();
    if (!user) return;

    let data;
    try {
      data = await gql(RECENT_QUERY, { username: user });
    } catch (_) {
      return;
    }

    const list = Array.isArray(data.recentAcSubmissionList) ? data.recentAcSubmissionList : [];
    if (!list.length) return;

    let pushed = [];
    try {
      const store = await chrome.storage.local.get('pushed');
      pushed = Array.isArray(store.pushed) ? store.pushed : [];
    } catch (_) {
      /* treat as nothing pushed yet */
    }

    const now = Math.floor(Date.now() / 1000);
    for (const item of list) {
      const id = String((item && item.id) || '');
      if (!id || resolved.has(id) || stale.has(id)) continue;
      if (pushed.includes(id)) {
        resolved.add(id);
        continue;
      }
      const at = Number((item && item.timestamp) || 0);
      if (!at || now - at > RECENT_WINDOW) {
        stale.add(id);
        continue;
      }
      resolve(id, (item && item.titleSlug) || '');
    }
  }

  function startPolling() {
    const tick = () => {
      const run = document.visibilityState === 'hidden' ? Promise.resolve() : pollRecent();
      run.catch(() => {}).then(() => setTimeout(tick, POLL_MS));
    };
    setTimeout(tick, 800);
  }

  // hook.js reports the Submit click; for the next minute ask LeetCode much
  // more often so the commit lands a second or two after the verdict.
  let burstUntil = 0;
  let burstTimer = null;

  function burstTick() {
    burstTimer = null;
    if (Date.now() > burstUntil) return;
    const run = document.visibilityState === 'hidden' ? Promise.resolve() : pollRecent();
    run
      .catch(() => {})
      .then(() => {
        if (Date.now() <= burstUntil && burstTimer == null) burstTimer = setTimeout(burstTick, BURST_MS);
      });
  }

  function startBurst() {
    burstUntil = Date.now() + 60000;
    if (burstTimer == null) burstTimer = setTimeout(burstTick, 300);
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== 'leetgit') return;
    if (data.type === 'submission') resolve(String(data.id));
    else if (data.type === 'burst') startBurst();
  });

  startPolling();
  window.addEventListener('focus', () => pollRecent().catch(() => {}));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pollRecent().catch(() => {});
  });
})();
