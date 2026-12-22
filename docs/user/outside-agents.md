# Outside agents

Connect external agents (Claude Code or Codex in your terminal, ChatGPT, or any OAuth-capable MCP client) to your T3 Code environment over MCP. They can list your Spaces and the machines your threads use, read projects and threads, read, search and write files in a thread's workspace, run commands there, launch and message threads, and monitor events. Each agent signs in once as you: it sees and does only what your account can, in the Spaces you belong to, and you choose what it may do on top of that.

## Quick setup

Open the command palette (`Cmd/Ctrl+K`) and run **Use T3 Code in another app (MCP)** (or open **User settings → Machines → This computer → Network**), pick your app, and follow the prompts.

- Cloud assistants (like ChatGPT or Claude) must reach the environment from the internet, so it needs a public `https` address, such as your own reverse proxy ([Publish the Hub](./public-hub.md)). A Tailscale address only works from your own tailnet.
- To copy the raw MCP endpoint (`https://<environment-address>/mcp`), open a saved environment's menu in **User settings → Machines** and choose **Copy MCP URL**. OAuth requires `https://` or `localhost` (plain `http://` LAN/Tailscale addresses cannot complete OAuth).

### CLI clients and ChatGPT

- **Claude Code**:
  ```sh
  claude mcp add --transport http t3 https://<environment-address>/mcp
  claude mcp login t3   # add --no-browser on headless hosts
  ```
- **Codex**:
  ```sh
  codex mcp add t3 --url https://<environment-address>/mcp
  codex mcp login t3    # add --no-browser on headless hosts
  ```
- **ChatGPT / other OAuth MCP clients**: Add a custom remote MCP server pointing to `https://<environment-address>/mcp` with **OAuth** authentication (no client ID or secret needed).

## Approve access and permissions

The first time an outside agent connects, approve its sign-in page.

Only approve a sign-in you just started. If the browser is not signed in to the
Hub, the page asks you to **Sign in** first, then shows the request again. The
page says which account approves (“acting as …”): the agent acts as that User.
To approve from a browser that is not yours, choose **Use a pairing code
instead** and enter a code from **User settings → Machines → This computer → Network**; the agent then
acts as whoever created the code. A browser signed in as you only accepts a
code you created, so it never approves as someone else. On the Hub, `t3 auth pairing create --user
<sign-in name>` creates one for that User, and without `--user` for the Owner.

Then choose what the agent may do. Nobody approves an outside agent's steps one
by one, so each level says what it may do by itself:

| Level                           | Read Spaces, machines, projects, threads and files | Start and message threads                            | Write files | Run commands |
| ------------------------------- | -------------------------------------------------- | ---------------------------------------------------- | ----------- | ------------ |
| **Read only** (the default)     | Yes                                                | No                                                   | No          | No           |
| **Supervised**                  | Yes                                                | Yes; their actions wait for your approval in the app | No          | No           |
| **Auto-accept edits**, **Auto** | Yes                                                | Yes                                                  | Yes         | No           |
| **Full access**                 | Yes                                                | Yes                                                  | Yes         | Yes          |

A thread the agent starts or steers cannot run with more permissions than the
level you chose. What it creates belongs to you and to the Space you could
create it in; where you could not, it is refused. It writes files and runs
commands only in threads you started yourself, like you in the app.

**Full access** runs commands on the machines your threads use, as you: on a
Sandbox, your own computer, or a machine lent to your Space. Choose it only for
an agent you would let use your terminal.

Under **Where it may work**, you can limit the agent to one of your Spaces. It
then sees nothing of your other Spaces: their projects, threads, machines and
files read as if they did not exist. To give an agent two Spaces, approve it
once for each.

Secret values from your Vaults never reach the agent: files and command output
show them as `[NAME]`, as the app does.

Managing [workflow runs](./workflows.md) or using approval-skipping agent modes requires **Full access** (or your policy's maximum mode).

## Available tools and limits

Tools that act as a running T3 thread (`delegate_task`, `create_threads`, `request_secret`, `html_render`, `preview_*`, `device_*`, `t3_worktree_handoff`) only work for agents running **inside** T3 Code.

- Use `t3_thread_launch` + `t3_thread_wait` / `t3_thread_read` to run and follow work.
- If a launch reply is lost, call `t3_thread_list` from the same session with the original `clientRequestId`, project and environment. Use `allProjects: true` for Scratch. An empty list can mean the launch is still in flight. Retrying `t3_thread_launch` can start work if the first request never arrived.
- Pass `projectId` or `threadId` explicitly (or `allProjects: true` on `t3_thread_list`).
- **MCP Events (`io.modelcontextprotocol/events`)**: Bots can poll, stream, or subscribe via HTTPS webhooks (up to 1-hour leases; latest 1,000 milestones buffered in memory) for turn, approval, guest, PR watch, and workflow events. For local webhook testing, set `T3CODE_MCP_WEBHOOK_ALLOWED_HOSTS=localhost,127.0.0.1` on the server.

## Host scripts (`t3 thread`)

On the server machine itself, drive threads directly without OAuth. `t3 thread` acts as the Owner, or as another User with `--user <sign-in name>`:

```sh
id=$(t3 thread start . "Find why the tests are slow")
t3 thread send "$id" "Now fix it" --wait
t3 thread show "$id"
t3 thread configure "$id" --provider codex --model gpt-5.5
t3 thread list
```

- Pass `--worktree <base-branch>`, `--title` / `--generate-title`, `--provider <id> --model <slug>`, `--option id=value` (e.g. `reasoningEffort=high` for Codex, `effort=high` for Claude), or `-` to read the prompt from stdin.
- `--wait` prints the reply and exits `1` on failure/stop or `2` when waiting for user input. Add `--json` for structured output including the thread ID.
- `t3 thread configure` prints a thread's provider and model. With `--provider` and `--model` (and `--option`), it saves them right away, as the `t3_thread_configure` tool does. A running turn keeps its model, and the next turn uses the new one. A running turn blocks a provider change.
- `t3 thread list` shows a thread that asked a question as `needs input`. `t3 thread send` answers that question instead of queuing a new turn.

Tokens from `t3 auth session issue` and devices paired with `t3 pair` act as the Owner too, or as `--user <sign-in name>`, so a script for a teammate sees only their Spaces. A User who is disabled or removed cannot be chosen.

## Remove an agent

Approved agents appear in your sessions under **User settings → Machines → This computer → Network**,
like your other clients. Revoke one there to cut off its access immediately:
commands it is running stop at once. Threads it already started keep running
as yours; stop them in the app. The Owner can revoke anyone's agent, and sees
every file it writes and command it runs in the Hub's audit log. A sign-in lasts
30 days; after that the agent asks you to approve it again.
