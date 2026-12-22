# Prompt links

A prompt link opens T3 Code with a prefilled draft—useful for sharing prompts or adding one-click fixes in pull request comments.

Links **never** auto-send or change your permission mode, branch, or worktree. They only open a draft for you to review and send.

## Create a link

- **From the composer**: Open the command palette and choose **Copy prompt link** (or **Copy prompt link with repo and model** in a project with a recognized source control host).
- **From a sent message**: Click **Copy prompt link**.
- **By hand** (URL-encode the prompt, e.g. with `encodeURIComponent`), with your Hub's address in place of `hub.example.com`:

```text
https://hub.example.com/new?prompt=Rate%20my%20swearing
https://hub.example.com/new?prompt=Fix%20the%20build&repo=owner/name&provider=codex&model=gpt-5.5
https://hub.example.com/new?pr=owner/name/123&prompt=Fix%20the%20failing%20check
```

| Parameter  | Description                                                       |
| ---------- | ----------------------------------------------------------------- |
| `prompt`   | Draft text (up to 8,000 characters). Required unless `pr` is set. |
| `repo`     | Repository: `owner/name` on GitHub, or a repository URL.          |
| `provider` | Provider ID (e.g. `codex`, `claude`).                             |
| `model`    | Model ID or name for that provider.                               |
| `pr`       | Pull request: `owner/name/123` on GitHub, or a pull request URL.  |

## How links open

Links point at your Hub: its public URL (`T3CODE_PUBLIC_URL`, see [Publish the Hub](./public-hub.md)) when it has one, else the address you reached it on. A link opens in the Hub's web app, or in the desktop app when it is your default browser.

- **No `repo`**: Opens a no-project draft on your last-used machine.
- **`repo`**: Opens in your most recent project for that repo (or offers **Clone** / **Use without project**).
- **`provider` / `model`**: Applied if configured; otherwise falls back to your default with a notice.
- **`pr`**: Opens the thread linked to that PR, or prepares a new worktree draft on the PR branch after you confirm checkout.
- **Thread prompt link** (`https://hub.example.com/<environment>/<thread>?prompt=…`): Prefills that thread's composer (asks before overwriting an existing draft).

`repo` and `pr` URLs work on any source control host T3 Code supports, such as GitLab or Bitbucket Cloud. Links to other hosts are refused, and a repository off GitHub is always shown with its host.

T3 Code strips invisible characters (such as zero-width and hidden tag characters) and warns you if a prompt contained them.

## Share a thread

**Copy thread** copies a link (`https://hub.example.com/threads/<environment>/<thread>`, on your Hub's address like a prompt link) that opens in the Hub's web app, in the desktop app, or on a phone with T3 Code built for your Hub's domain (`EXPO_PUBLIC_T3CODE_PUBLIC_URL`), and pastes into any composer as a thread chip. Only someone connected to the machine running that thread can view it.
