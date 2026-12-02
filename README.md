# LeetGit

**Your accepted LeetCode solutions, committed to GitHub automatically.**

LeetGit is a Chrome extension that watches your LeetCode submissions and, the moment one is accepted, commits the code and a short problem README to a GitHub repository you choose. No copy-paste, no manual commits, no "I'll push it later" folder that never gets pushed.

Every problem ends up in its own folder, numbered and slugged the way LeetCode names it:

```
0001-two-sum/
  solution.py
  README.md
0142-linked-list-cycle/
  solution.java
  README.md
```

---

## Why LeetGit

- **Zero effort.** Solve the problem, hit Submit, and the commit lands a few seconds after the green verdict.
- **Real commits, not screenshots.** Each solution is a plain source file in your own repository, so your GitHub graph, diffs and file history all reflect your practice.
- **Actually readable later.** Every problem gets a README with difficulty, language, runtime, memory and estimated complexity, so revision does not mean re-reading raw code.
- **Stays out of your way.** A small popup shows connection state, a push streak, difficulty breakdown and your recent commits.
- **Private by design.** The token lives in your browser. There is no LeetGit server and nothing is sent anywhere except LeetCode and the GitHub API.

---

## Features

| Feature | What it does |
| --- | --- |
| Auto-push on Accepted | Only submissions with an Accepted verdict are committed. Wrong Answer, TLE and compile errors are ignored. |
| One folder per problem | Files are written as `NNNN-problem-slug/solution.ext`, padded to four digits. |
| Generated README | Difficulty, language, time and space complexity, runtime, memory, submission date and a link back to the problem. |
| Any branch | Push to `main` or any other branch of the repository. |
| Language aware | 25+ language names are mapped to the right file extension, from C++ and Java to Rust, Go, Kotlin and SQL. |
| Push history | The last 20 pushes, searchable by problem name, number, language or difficulty, with a filter for Easy, Medium and Hard. |
| Progress dashboard | Lifetime push count, push streak, difficulty split and your three most recent pushes. |
| Duplicate protection | A submission that arrives twice, from the network watcher and the poller, still produces exactly one commit. |
| Failure reporting | A failed push is recorded with a readable reason instead of disappearing silently. |
| Light and dark theme | The popup follows your choice and remembers it. |

---

## Download

> **Placeholder links:** replace the URLs in the table below with the official listing and release links before publishing this README.

| Channel | Link | Notes |
| --- | --- | --- |
| Chrome Web Store | [`PASTE_CHROME_WEB_STORE_URL`](#) | Recommended. Installs and updates automatically. |
| Microsoft Edge Add-ons | [`PASTE_EDGE_ADDONS_URL`](#) | Same extension, Edge listing. |
| Latest release (`.zip`) | [`PASTE_RELEASE_ZIP_URL`](#) | Manual install, see below. |
| Source code | [`PASTE_REPOSITORY_URL`](#) | Clone or download the repository. |

Requirements: Chrome 88 or newer, or any Chromium browser with Manifest V3 support (Edge, Brave, Opera, Vivaldi). A GitHub account and a LeetCode account you are signed in to are also required.

---

## Installation

### Option 1: From the Chrome Web Store

1. Open the listing link from the table above.
2. Click **Add to Chrome**, then **Add extension**.
3. Pin LeetGit from the puzzle icon so the badge is visible.
4. Continue with [Connect GitHub](#connect-github).

### Option 2: From a release zip (manual install)

1. Download the latest `.zip` from the releases link.
2. Extract it somewhere permanent, for example `Documents\LeetGit`. Do not run the extension from inside the zip and do not delete the folder afterwards, Chrome loads it from that path.
3. Open `chrome://extensions` in a new tab.
4. Turn on **Developer mode** in the top right corner.
5. Click **Load unpacked** and select the extracted folder, the one that contains `manifest.json`.
6. Pin the extension, then continue with [Connect GitHub](#connect-github).

### Option 3: From source

```bash
git clone https://github.com/PASTE_REPOSITORY_URL.git
cd leetgit
```

There is no build step and no dependencies to install. Load the folder as described in Option 2, step 3 onwards.

### Updating a manual install

1. Download the new release and extract it over the old folder.
2. Open `chrome://extensions`.
3. Click the reload icon on the LeetGit card.
4. Refresh any open LeetCode tabs so the new content scripts attach.

---

## Connect GitHub

LeetGit needs a GitHub personal access token with permission to write to one repository. It never sees your GitHub password.

1. Click the LeetGit icon, then the **?** button, or open [github.com/settings/tokens](https://github.com/settings/tokens) directly.
2. Create a token:
   - **Fine-grained token (recommended).** Set **Repository access** to *Only select repositories* and pick the single repository you want solutions in. Under **Permissions**, open **Repository permissions** and set **Contents** to *Read and write*. Nothing else is needed.
   - **Classic token.** Select the `repo` scope.
3. Copy the token (starts with `ghp_` or `github_pat_`).
4. Paste it into LeetGit and click **Connect GitHub**.
5. Pick the target repository from the list, chosen from repositories your token can write to, and click **Save repository**.
6. Done. Open any problem on [leetcode.com](https://leetcode.com/problemset/), solve it and submit.

The branch defaults to the repository's default branch. Change it any time under **Settings → Branch**.

> **Tip:** create an empty repository such as `leetcode` first, with a README so it is not empty. GitHub cannot create a commit on a branch that has no history yet.

---

## Usage

1. Sign in to LeetCode in the same browser.
2. Open a problem and submit a solution.
3. When the verdict comes back **Accepted**, LeetGit reads the submission with your existing session, writes the files through the GitHub Contents API and shows a green **OK** badge on the extension icon.
4. Open the popup to see the commit appear under **Recent pushes**. Click the problem title to jump to the file on GitHub.

A submission that fails shows a red **!** badge and a row in the history with the reason, for example a rejected token or a missing repository.

### What a commit contains

`0001-two-sum/solution.py`

```python
class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        seen = {}
        for i, n in enumerate(nums):
            if target - n in seen:
                return [seen[target - n], i]
            seen[n] = i
```

`0001-two-sum/README.md`

```markdown
# 1. Two Sum

- **Difficulty:** Easy
- **Time complexity:** O(n)
- **Space complexity:** O(n)
- **Language:** Python3
- **Runtime:** 52 ms
- **Memory:** 17.4 MB
- **Submitted:** 2026-12-02

[Open on LeetCode](https://leetcode.com/problems/two-sum/)
```

Commit messages are generated from the folder name, for example `Add 0001-two-sum (Python3)` for the solution and `Add 0001-two-sum details` for the README. Both files are written in parallel, so one slow write never delays the other.

---

## Supported languages

| LeetCode language | File | LeetCode language | File |
| --- | --- | --- | --- |
| C++ | `.cpp` | Go | `.go` |
| C | `.c` | Rust | `.rs` |
| Java | `.java` | Kotlin | `.kt` |
| Python 3 / Python | `.py` | Swift | `.swift` |
| JavaScript | `.js` | Scala | `.scala` |
| TypeScript | `.ts` | Ruby | `.rb` |
| C# | `.cs` | PHP | `.php` |
| Dart | `.dart` | Elixir | `.ex` |
| Erlang | `.erl` | Racket | `.rkt` |
| Haskell | `.hs` | Bash | `.sh` |
| MySQL / MS SQL / Oracle / PostgreSQL | `.sql` | Anything else | `.txt` |

Languages LeetCode adds later still get pushed, just with a `.txt` extension.

---

## How it works

LeetGit is split into three parts, and each one only does what it can do safely:

| File | Context | Job |
| --- | --- | --- |
| `content/hook.js` | LeetCode page, main world | Watches the page's own `fetch` and `XMLHttpRequest` traffic for submission ids and the Submit click. |
| `content/bridge.js` | LeetCode page, isolated world | Turns a submission id into a verdict and the code, retrying through rate limits and slow judges, then hands the payload to the worker. |
| `background.js` | Extension service worker | Builds the file paths and README, commits through the GitHub Contents API, records history and updates the badge. |
| `popup/` | Extension popup | Setup, dashboard, settings and push history. |

Two independent detection paths are used on purpose. The network watcher catches a submission the instant LeetCode creates it, and a poller checks LeetCode's recent accepted submissions every few seconds as a safety net. Clicking Submit temporarily raises the polling rate for one minute so the commit lands a second or two after the verdict. A failed read is retried rather than dropped, which is why the first submission of a session reaches GitHub just like the tenth.

Only the GitHub Contents API is used, so there is no OAuth app, no GitHub App and no callback URL to configure. One token, one repository, plain commits.

---

## Permissions and privacy

| Permission | Why it is needed |
| --- | --- |
| `storage` | Keeps your token, settings, push history and badge counters in `chrome.storage.local`. |
| `cookies` | Reads the `LEETCODE_SESSION` cookie to show whether you are signed in to LeetCode. |
| `https://leetcode.com/*` | Detects submissions and reads them with your session. |
| `https://api.github.com/*` | Verifies the token, lists repositories and creates commits. |

- The token is stored only in your browser profile and is sent only to `api.github.com`.
- No LeetGit server exists. Nothing is logged, tracked or shared.
- **Disconnect GitHub** in Settings removes the token from storage immediately.
- Revoke a token at any time at [github.com/settings/tokens](https://github.com/settings/tokens); LeetGit will simply start reporting 401 errors until a new one is connected.
- Use a fine-grained token limited to one repository to keep the blast radius as small as possible.

---

## Project structure

```
leetgit/
  manifest.json          Manifest V3 definition, permissions and content scripts
  background.js          GitHub commits, README generation, history, badge
  content/
    hook.js              Network watcher in LeetCode's page context
    bridge.js            Submission resolution and retry logic
  popup/
    popup.html           Setup, dashboard, settings and history views
    popup.js             View logic, GitHub repo listing, stats
    popup.css            Styling, light and dark themes
  icons/                 Extension icons, 16 to 128 px
```

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Nothing happens after an Accepted verdict | Make sure you are signed in to leetcode.com, then refresh the LeetCode tab so the content scripts attach. Reloading the extension requires a page refresh too. |
| `GitHub rejected the token (401)` | The token was revoked, expired or copied incorrectly. Create a new one and connect again. |
| `GitHub denied the request (403)` | The token lacks write access. Set **Contents: Read and write** on the repository. |
| `Repository or branch not found (404)` | The token cannot see that repository, or the branch name is wrong. Check Settings → Branch. |
| `The branch is empty` | The repository has no commits yet. Add a README on GitHub, then submit again. |
| Push succeeds but no README appears | The README write failed while the solution succeeded. Resubmit to retry, or check that the token can write to that path. |
| History shows "Timed out waiting for the LeetCode judge" | LeetCode was slow or the tab was closed mid-judge. Keep the problem tab open until the verdict appears. |
| Popup shows "Not signed in" | Sign in at leetcode.com in the same browser profile. Third-party cookie blocking or a private window can also cause this. |
| Duplicate commits | Only one commit per submission id is allowed. If you see duplicates, they came from two different submissions of the same problem. |

Still stuck? Open the history view and read the exact message on the failed row, then [open an issue](https://github.com/PASTE_REPOSITORY_URL/issues) with that text.

---

## FAQ

**Does it push submissions I made before installing it?**
No. LeetGit starts with the next Accepted submission. Solutions you already pushed by hand are untouched, and it never rewrites existing files outside the problem folders it creates.

**Will it overwrite my existing solutions?**
If a file with the same path already exists, GitHub updates it in place. Re-solving a problem therefore refreshes that folder rather than creating a duplicate.

**Does it work with LeetCode's contests?**
Yes, as long as the page is a normal `leetcode.com` problem page.

**Does it push failed attempts?**
No. Only the Accepted verdict is committed.

**Can I use a repository other than my profile README?**
Yes. Any repository the token can write to. A dedicated `leetcode` repository keeps practice commits separate from project work and looks better on your profile.

**Where is my data?**
In `chrome.storage.local` in your browser, and in your own GitHub repository. Nowhere else.

**Does it work in Firefox or Safari?**
No. LeetGit is built on Chrome's Manifest V3 APIs.

---

## Limitations

- Complexity values in the generated README are estimates read from the shape of your code, not from LeetCode, which does not expose them. Treat them as a hint.
- History keeps the last 20 pushes per browser. The lifetime counter and streak are kept separately, so they survive the rolling window.
- Each Accepted submission costs two commits, one for the solution and one for its README.
- LeetCode's GraphQL API is unofficial. If it changes shape, the extension falls back to narrower queries, and a future LeetCode change may still require an update.

---

## Contributing

Issues and pull requests are welcome.

1. Fork the repository and make your change.
2. Load the extension unpacked from `chrome://extensions` and test on a real problem.
3. Keep the change focused, and describe what you tested in the pull request.

There is no build step, no bundler and no dependencies, so a change is usually a single file plus a reload.

---

## Credits

Built and maintained by **Anuj Sen**.

If LeetGit saves you some copy-paste, a star on the repository goes a long way.
