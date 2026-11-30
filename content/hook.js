// Runs inside LeetCode's own JavaScript context (world: "MAIN") because only
// there can we see the page's network traffic. It watches submit / judge
// requests and reports every new submission id to bridge.js.
(() => {
  if (window.__leetgitHooked) return;
  window.__leetgitHooked = true;

  const seen = new Set();
  const ID_RE = /"submission_?id"\s*:\s*"?(\d{4,})"?/gi;

  function report(id) {
    const key = String(id);
    if (!key || seen.has(key)) return;
    seen.add(key);
    window.postMessage({ source: 'leetgit', type: 'submission', id: key }, '*');
  }

  function hrefOf(url) {
    if (typeof url === 'string') return url;
    if (url && typeof url.url === 'string') return url.url;
    return '';
  }

  // Only requests that can create or describe a single submission are watched,
  // so listing pages can never report somebody else's old submission id.
  function inspectRequest(href, body) {
    const detail = href.match(/submissions\/detail\/(\d{4,})/);
    if (detail) return { id: detail[1] };

    if (/\/problems\/[^/]+\/submit\/?(?:[?#]|$)/.test(href)) return { id: null };

    const text = typeof body === 'string' ? body : '';
    if (!text) return null;

    const op = (text.match(/"operationName"\s*:\s*"([^"]+)"/) || [])[1] || '';
    if (/submit/i.test(op) || /^(checkSubmission|submissionDetails)$/i.test(op)) return { id: null };

    const named = (text.match(/query\s+(\w*submi\w*)/i) || [])[1] || '';
    if (named) return { id: null };

    return null;
  }

  function scan(text) {
    if (typeof text !== 'string' || !text || text.length > 4_000_000) return;
    ID_RE.lastIndex = 0;
    let match;
    while ((match = ID_RE.exec(text)) !== null) report(match[1]);
  }

  function watch(text, id) {
    if (id) report(id);
    scan(text);
  }

  // --- fetch ---------------------------------------------------------------
  const nativeFetch = window.fetch;
  if (typeof nativeFetch === 'function') {
    window.fetch = function (input, init) {
      const hit = inspectRequest(hrefOf(input), init && init.body);
      const promise = nativeFetch.apply(window, arguments);
      if (!hit) return promise;
      return promise.then((response) => {
        try {
          response
            .clone()
            .text()
            .then((text) => watch(text, hit.id))
            .catch(() => watch('', hit.id));
        } catch (_) {
          watch('', hit.id);
        }
        return response;
      });
    };
  }

  // --- XMLHttpRequest (fallback for older page code) ------------------------
  const NativeXHR = window.XMLHttpRequest;
  if (typeof NativeXHR === 'function') {
    const nativeOpen = NativeXHR.prototype.open;
    const nativeSend = NativeXHR.prototype.send;

    NativeXHR.prototype.open = function (method, url) {
      this.__leetgitUrl = url;
      return nativeOpen.apply(this, arguments);
    };

    NativeXHR.prototype.send = function (body) {
      const hit = inspectRequest(hrefOf(this.__leetgitUrl), body);
      if (hit) {
        this.addEventListener('load', () => {
          let text = '';
          try {
            text = this.responseText;
          } catch (_) {
            /* no readable body */
          }
          watch(text, hit.id);
        });
      }
      return nativeSend.apply(this, arguments);
    };
  }

  // A click on LeetCode's Submit button means a verdict is coming; bridge.js
  // uses it to poll much more often for the next minute.
  window.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      const element = target && target.closest ? target.closest('button, [role="button"], [data-e2e-locator]') : null;
      if (!element) return;
      const label = `${element.getAttribute('data-e2e-locator') || ''} ${element.textContent || ''}`;
      if (/submit/i.test(label)) window.postMessage({ source: 'leetgit', type: 'burst' }, '*');
    },
    true
  );
})();
