// Runs in the extension's isolated world on leetcode.com. It learns that a
// submission was accepted, from hook.js (network sniffing) or by asking
// LeetCode for recently accepted submissions, whichever happens first, then
// reads the code with the user's own session and hands it to background.js.
(() => {
  if (window.__leetgitBridge) return;
  window.__leetgitBridge = true;

  const ACCEPTED = 10;
  // Wide enough that a run accepted before you switched away is still committed
  // when you come back: 15 minutes used to drop those silently.
  const RECENT_WINDOW = 2 * 60 * 60;
  const POLL_MS = 3000;
  const POLL_HIDDEN_MS = 15000; // a background tab still pushes, just less often
  const RATE_LIMIT_MS = 60 * 1000; // pause after LeetCode says it is throttling
  const BURST_MS = 2000; // cadence right after the Submit button is clicked
  const JUDGE_WAIT_MS = 90 * 1000; // a slow judge must not cost the submission
  const TRIES = 3; // full reads before a submission is reported as lost
  const RETRY_AFTER_MS = 8000; // pause before the poller picks a failed id up

  const resolved = new Set(); // ids that are done with, pushed or not accepted
  const stale = new Set(); // ids given up on, never read again
  const tries = new Map(); // id -> reads that failed so far
  const cooling = new Map(); // id -> earliest time for the next read
  const slugCache = new Map();
  let username = null;
  let detailsTier = 0;
  // Set when LeetCode answers 429. Without it the poller keeps asking and every
  // accepted run that lands during the lockout is lost.
  let rateLimitedUntil = 0;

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

    if (response.status === 429) {
      rateLimitedUntil = Date.now() + RATE_LIMIT_MS;
      const error = new Error('LeetCode is throttling requests (429).');
      error.status = 429;
      throw error;
    }

    if (!response.ok) {
      const error = new Error(`LeetCode answered ${response.status}.`);
      error.status = response.status;
      throw error;
    }

    const json = await response.json();
    if (Array.isArray(json.errors) && json.errors.length) {
      const error = new Error(json.errors[0].message || 'LeetCode rejected the request.');
      error.graphql = true;
      throw error;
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

  // Only a session LeetCode will not answer for is worth reporting right away.
  function fatalError(error) {
    if (error.status === 401 || error.status === 403) return true;
    return /sign in|not signed in/i.test(error.message);
  }

  // A field LeetCode no longer knows about needs a narrower query; a rate limit,
  // a 5xx or a dropped connection only needs another go at the same query.
  function schemaError(error) {
    if (/too many|rate limit/i.test(error.message)) return false;
    if (error.graphql) return true;
    return error.status === 400 || error.status === 422;
  }

  // Returns { details } while the judge runs, { transient } when the same query
  // should be tried again, or { fatal } when LeetCode refuses the session.
  async function fetchDetails(submissionId) {
    while (detailsTier < DETAILS_QUERIES.length) {
      // A throttled session is worth waiting out: retrying in 8 seconds only
      // burns a try against a limit that lasts a minute.
      if (rateLimitedUntil > Date.now()) await sleep(Math.min(10000, rateLimitedUntil - Date.now()));
      try {
        const data = await gql(DETAILS_QUERIES[detailsTier], { submissionId: Number(submissionId) });
        return { details: data.submissionDetails || null };
      } catch (error) {
        if (fatalError(error)) {
          return { fatal: 'LeetCode is not answering this session. Sign in at leetcode.com and reload the page.' };
        }
        if (!schemaError(error)) return { transient: error.message };
        detailsTier += 1; // unknown field or shape: try a narrower query
      }
    }
    return { fatal: 'LeetCode changed its submission API. Update the extension.' };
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

  // 10 is Accepted. Anything at or above it is a real verdict; below it (or
  // missing) the judge is still working on the submission.
  function verdictOf(details) {
    if (!details || details.statusCode == null) return NaN;
    return Number(details.statusCode);
  }

  // A read that fell over hands the id back and lines up another read instead of
  // swallowing it, so the first submission of a session is not lost. Only a few
  // full tries, or an answer LeetCode refuses outright, end it.
  function fail(id, reason, fatal, hint) {
    resolved.delete(id);
    const count = (tries.get(id) || 0) + 1;
    tries.set(id, count);
    if (fatal || count >= TRIES) {
      tries.delete(id);
      cooling.delete(id);
      stale.add(id);
      send({ type: 'leetgit:error', reason });
      return;
    }
    // Retried from here rather than left to the poller, which only sees ids that
    // already made it into LeetCode's accepted list.
    const wait = RETRY_AFTER_MS * count;
    cooling.set(id, Date.now() + wait);
    setTimeout(() => {
      cooling.delete(id);
      resolve(id, hint);
    }, wait + 50);
  }

  async function resolve(submissionId, slugHint) {
    const id = String(submissionId);
    if (!id || resolved.has(id) || stale.has(id)) return;
    if ((cooling.get(id) || 0) > Date.now()) return;
    resolved.add(id);

    const slug = slugHint || (location.pathname.match(/\/problems\/([^/]+)/) || [])[1] || '';

    // The judge needs a moment after the code is submitted, and the code itself
    // shows up a moment after the verdict.
    const deadline = Date.now() + JUDGE_WAIT_MS;
    let delay = 700;
    let details = null;

    while (Date.now() < deadline) {
      let result;
      try {
        result = await fetchDetails(id);
      } catch (error) {
        result = { transient: error.message };
      }

      if (result.fatal) return fail(id, result.fatal, true, slug);
      if (result.transient) return fail(id, result.transient, false, slug);

      details = result.details;
      const verdict = verdictOf(details);
      if (Number.isFinite(verdict) && verdict >= ACCEPTED && (verdict !== ACCEPTED || details.code)) break;
      await sleep(delay);
      delay = Math.min(2500, Math.round(delay * 1.4));
    }

    const verdict = verdictOf(details);
    if (!Number.isFinite(verdict) || verdict < ACCEPTED) {
      return fail(id, 'Timed out waiting for the LeetCode judge.', false, slug);
    }

    // Only accepted solutions are pushed.
    if (verdict !== ACCEPTED) return;

    if (!details.code) return fail(id, 'LeetCode did not return the code for this submission.', false, slug);
    if (!slug) return fail(id, 'Could not tell which problem this was (open the problem page first).', true);

    const question = await questionFor(slug);
    if (!question) return fail(id, `Could not load problem details for "${slug}".`, false, slug);

    tries.delete(id);
    cooling.delete(id);
    send({
      type: 'leetgit:push',
      payload: {
        submissionId: id,
        code: details.code,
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
    if (rateLimitedUntil > Date.now()) return;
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
      if ((cooling.get(id) || 0) > Date.now()) continue;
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
      // Hidden tabs are where most accepted runs were being lost: the judge
      // finishes while you are looking at another tab, so keep asking anyway.
      const wait = document.visibilityState === 'hidden' ? POLL_HIDDEN_MS : POLL_MS;
      pollRecent()
        .catch(() => {})
        .then(() => setTimeout(tick, wait));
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
    pollRecent()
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
