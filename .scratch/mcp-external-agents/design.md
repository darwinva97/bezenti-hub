# Outside agents work in the Hub over MCP: design

Issue #35. Decisions of 2026-12-01 (EijunnN on the issue) are final: reuse the five client access
levels, no second scope axis; an optional Space limit chosen at approval, in this first step.
Tickets: `issues/01`–`04`.

## What exists

- An outside MCP client is approved in the browser (`McpOAuth.decision`, `ConnectAgentSurface`) or
  with a pairing code. Its bearer session acts as the approving User, inherits their Keycloak
  sign-in and ends with it, lists among the User's sessions and can be revoked there.
- `AuthMcpClientAccess`: `read-only`, `approval-required`, `auto-accept-edits`, `auto`,
  `full-access`. `read-only` gets `orchestration:read`; the others `orchestration:operate` and a
  signed `rtc` claim (the runtime-mode ceiling). `McpToolAccess.reads/writes` refuses a write to a
  `read-only` client with a clear message, not "not found".
- Every tool decides by `visibilityOf(scope)` (the User's `SpaceVisibility`, narrowed by
  `scope.spaceLimit`), by `authorizeAsRpc` (the WS RPC's own rule), or by the Thread's owner.
  `spaceLimit` is set today only for agents on a machine bound to one Space.
- Discover/drive Threads and Projects, link pull requests: already reachable by a client.
- No tool lists Spaces or machines, reads or writes files, or runs a command.
- No strong-factor door (Grants, joining a machine, master key backup, sign-in settings,
  credentials) has an MCP door (`DoorRules.ts`); this design adds none.

## Levels for an outside client

Nobody in the Hub approves a client's steps one by one, so a level counts for what it lets the
client do by itself:

| Level               | Read (Spaces, machines, Projects, Threads, files) | Drive Threads                           | Write files | Run commands |
| ------------------- | ------------------------------------------------- | --------------------------------------- | ----------- | ------------ |
| `read-only`         | yes                                               | no                                      | no          | no           |
| `approval-required` | yes                                               | yes, turns wait for approval in the app | no          | no           |
| `auto-accept-edits` | yes                                               | yes                                     | yes         | no           |
| `auto`              | yes                                               | yes                                     | yes         | no           |
| `full-access`       | yes                                               | yes                                     | yes         | yes          |

The approval page says this in plain words when the request comes from an outside client
(`ConnectAgentSurface`, its own copy, not `runtimeModeConfig`'s, which describes a Thread's turn):

- Read only: "Read your Spaces, machines, projects, threads and files. Cannot change anything."
- Supervised: "Also start and message threads. Their commands and file changes wait for your approval in the app."
- Auto-accept edits: "Also, threads it starts change files without asking."
- Auto: "Also, threads it starts approve routine actions themselves."
- Full access: "Also, threads it starts run commands and change files on your machines without asking, as you."

Tickets 02 and 03 add "writes files" and "runs commands" to these lines when the tools exist.

Possible later, not built now: an `approval-required` client's file write could wait as a pending
request on the Thread (the same one a turn's edit raises), answered in the app. It needs a
Thread-less pending request, so it stays out of this issue.

## Space limit (ticket 01)

- `AuthMcpApprovalDecision` gains an optional `spaceId`; `AuthMcpApprovalDetails` lists the
  approving browser's Spaces (`spaces: [{ id, name }]`, only with a `csrfToken`).
- `McpOAuth.approve` refuses a `spaceId` its approver does not see (same message for missing and
  hidden), keeps it on the pending code, and audits it on `mcpClient.approve` (`space`).
- The session carries it as a signed claim (`spc`, like `rtc`): it cannot change after issue and
  needs no migration. `authenticateMcpClient` answers it and the MCP door sets `scope.spaceLimit`,
  which every tool already narrows by.
- One Space or all of the User's. Several Spaces is "approve once per Space": `spaceLimit` stays a
  single id, as the agents' already is.
- Undo: revoke the client in the session list; approve again without a limit.

## Discover and read (ticket 01)

Listed only to outside clients (`McpInvocationContext.toolAllowedFor`): an agent in a Thread
already has its own workspace and does not need them.

- `t3_space_list`: `SpaceDirectory.view(userId)`, narrowed to `spaceLimit`; id, name, kind, role.
- `t3_environment_list`: `EnvironmentRegistry.list(userId)`, narrowed to machines that may run the
  limited Space's Threads (no Space of their own, or that Space); id, name, kind, status, Space,
  whether it is lent and by whom. Never another Space's machine.
- `t3_file_list`, `t3_file_search`, `t3_file_read`: take a `threadId` (never a directory), the
  Thread must be visible (`visibleShells`), and the workspace is the Thread's own, read from its
  shell. They call `ThreadWorkspace` as `projects.listEntries/searchEntries/readFile` do, as the
  User, so `usableBy` decides the machine and Vault-masked paths stay masked. A hidden Thread is
  "not found".

## Write files (ticket 02)

`t3_file_write` on a visible Thread's workspace, `McpToolAccess.writes`, from
`auto-accept-edits`; `approval-required` is refused with a message naming the level. Through
`ThreadWorkspace.writeFile`, so the `workIfThread` rule of `projects.writeFile` applies (a Thread
the User may only read is refused). Audited per write: client session, Thread, path, size.

## Run commands (ticket 03)

`t3_command_run { threadId, command, timeoutSeconds? }` (1–600 s, 120 by default) waits for the
command and answers its exit code and the last 64 KiB of its terminal output; `t3_command_stop
{ threadId }` stops the client session's own commands in that Thread (a client calling the run
cannot know a run id before it answers). `full-access` only, behind `terminal.open`'s own rule:
only the Thread's creator works it. Each run is its own shell of the Thread
(`ThreadWorkspace.terminalOpen`), so it runs on the Thread's machine as the User (`usableBy`; a
loaned machine's lender's rules hold), with the environment variables a Thread's shell gets and
the Vault mask over what it shows; the command is typed into it followed by `exit`, and the shell
is closed (`endSession`) however the run ends. Audited as `mcpClient.commandRun` with the command
masked. `McpCommandRuns` keeps the runs by client session and Thread.

When the client is revoked, or the approving sign-in ends (which revokes the session):

- every command that session started is stopped at once (the session revocation is published, and
  each run waits on it); the run ends as `revoked` in the audit;
- a call in flight answers an error; the next request is refused by the door;
- Thread turns it sent keep running: they are the User's Thread's work, visible and stoppable in
  the app, as a turn sent from a browser that signed out.

## Not here

- A CLI: only if MCP is not enough after ticket 04.
- Any door that needs a strong factor.
- Returning a Secret's value: no tool reads a Vault.

## Tests

- 01: a client with a Space limit sees only that Space's Spaces, machines, Projects and Threads; a
  limit its approver does not see is refused at approval; file tools on a hidden Thread answer not
  found; Thread agents do not list the new tools.
- 02: `read-only` and `approval-required` are refused writes with a clear message.
- 03: only `full-access` runs; revoking the session stops a running command; no Secret leaves in
  output or log.
- Door sweep: every new tool in `MCP_TOOL_RULES`.
