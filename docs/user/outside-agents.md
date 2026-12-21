# Outside agents

Agents that T3 Code did not start can work with an environment through its MCP
server. They can list your Spaces and the machines your threads use, read
projects and threads, read, search and write files in a thread's workspace, run
commands there, start and message threads, and check which providers and models
are available. This covers Claude Code or Codex in your own terminal, ChatGPT,
and bots that support MCP. Each agent signs in once as you: it sees and does
only what your account can, in the Spaces you belong to, and you choose what it
may do on top of that.

## Add T3 Code to an assistant app

Open the command palette (`Cmd/Ctrl+K`) and choose **Use T3 Code in another
app (MCP)**, or use the button in **Settings → Sharing & access**. Pick the
app and follow the step for that app. Assistants like
Poke and Claude run in the cloud, so the wizard first asks you to sign in to T3
Connect and turn it on for the environment. To reach your other machines through
the same connection, turn on **Linked environments** in Labs and
[link them](./remote-access.md#link-another-environment).

When the app opens the sign-in page, choose what it may do and approve with your
T3 Connect account. On an older environment, the wizard asks for the level and
gives you a code to paste instead. A code works once, for 5 minutes, and
approves only that level.

For an app that is not listed, choose **Something else…**, add a remote MCP
server with OAuth in that app, and paste the URL. Apps that require their own
client ID cannot connect.

## Get the MCP URL

In **User settings → Machines**, open a saved environment's menu and choose
**Copy MCP URL**. The URL is the environment's address followed by `/mcp`, for
example:

```text
https://<environment-address>/mcp
```

When T3 Connect serves the environment, the copied URL is its T3 Connect
address, which agents can reach from anywhere. Otherwise it uses the route this
device is connected over, so an agent on the same device can reach it.

- **An agent on your own computers** can use `localhost` on the host or any
  `https` address, such as
  [Tailscale HTTPS](./remote-access.md#tailscale-https). Signing in sends the
  agent's credentials to the environment, and agents only do that over `https`
  or to `localhost`. A plain-`http` LAN or Tailscale address, like
  `http://100.x.y.z:3773`, lets an agent find the environment but not finish
  signing in.
- **A hosted agent**, such as ChatGPT or a bot running in the cloud, must reach
  the environment from the internet, so it needs a public `https` address,
  such as your own reverse proxy. A Tailscale address only works from your own
  tailnet.

## Approve a sign-in

The first time an agent connects, it opens a sign-in page. When the agent
reaches the environment through T3 Connect, the page opens on the T3 Code web
app: sign in with the T3 Connect account the environment is linked to and
approve there, without a code. Otherwise the page opens on the environment.
Either page names the agent and where its access goes:

- For an agent on your computer, approval returns to a `localhost` address on
  the computer that opened the page.
- For a hosted agent, approval goes to that service, such as `chatgpt.com`.
  Anyone who runs that service gets the access.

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

## What outside agents can call

Some tools only work for an agent running inside a T3 thread, because they act
as that thread: subagents, secret requests, rendered HTML, the browser preview,
devices, and worktree handoff. They still appear in an outside agent's tool
list, but calling one returns an error saying it needs an agent running inside
T3 Code.

- To hand off work, start a thread with `t3_thread_launch`, then follow it with
  `t3_thread_wait` or `t3_thread_read`, instead of `create_threads` or
  `delegate_task`.
- Tools that default to the caller's own project or thread need an explicit
  `projectId` or `threadId`.
- To list threads across projects, call `t3_thread_list` with
  `allProjects: true`, or use `t3_thread_search`.

## Claude Code

```sh
claude mcp add --transport http t3 https://<environment-address>/mcp
claude mcp login t3
```

`claude mcp login` opens the sign-in page in your browser. On a machine
without a browser, add `--no-browser`, open the printed URL elsewhere, and
paste the final URL back when asked. `claude mcp list` shows `t3` as connected
once you approve.

## Codex

```sh
codex mcp add t3 --url https://<environment-address>/mcp
codex mcp login t3
```

`codex mcp login --no-browser` prints the sign-in URL instead of opening it.
`codex mcp list` shows `t3` with OAuth once you approve.

## ChatGPT

Add the environment as a custom MCP app in ChatGPT's apps settings:

1. Create a new app or plugin with a custom MCP server.
2. Set the server URL to `https://<environment-address>/mcp`, using a public
   `https` address for the environment.
3. Choose **OAuth** for authentication. ChatGPT discovers the rest; you do not
   need a client ID or secret.
4. Create the app, then approve the sign-in page that opens.

## Other agents and bots

Any agent that supports remote MCP servers over HTTP with OAuth can connect. Give
it the MCP URL and choose OAuth, and the agent finds the sign-in settings itself.
Agents without OAuth support cannot connect.

## Scripts on the host

On the machine that runs the environment, `t3 thread` uses the same tools
without a sign-in. It acts as the Owner, or as another User with
`--user <sign-in name>`:

```sh
id=$(t3 thread start . "Find why the tests are slow")
t3 thread send "$id" "Now fix it" --wait
t3 thread show "$id"
t3 thread list
```

`.` means the project that contains the current folder, or a git worktree of
its repository; a project id also works. A new thread uses the project's
default model and permission mode, and runs in the project folder unless you
pass `--worktree <base-branch>`. `send` never interrupts: a busy thread gets
the message as its next turn. Pass `-` as the message to read it from stdin.

`--wait` prints the agent's reply. It exits 1 when the run fails or stops, and
2 when the agent waits for an answer you give in the app. Add `--json` for a
result that always includes the thread id.

Tokens from `t3 auth session issue` and devices paired with `t3 pair` act as
the Owner too, or as `--user <sign-in name>`, so a script for a teammate sees
only their Spaces. A User who is disabled or removed cannot be chosen.

## Remove an agent

Approved agents appear in your sessions under **User settings → Machines → This computer → Network**,
like your other clients. Revoke one there to cut off its access immediately:
commands it is running stop at once. Threads it already started keep running
as yours; stop them in the app. The Owner can revoke anyone's agent, and sees
every file it writes and command it runs in the Hub's audit log. A sign-in lasts
30 days; after that the agent asks you to approve it again.
