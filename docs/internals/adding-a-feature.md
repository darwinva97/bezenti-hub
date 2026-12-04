# Adding an RPC, a table or a settings page

A new feature touches several lists that the type checker or a test keeps complete. Miss one and
CI fails far from the change. This is the order that works; each step names the file and what
complains when it is missing.

## A WebSocket RPC

| Step                                                                | File                                                                                                                       | What fails without it                         |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Input, result and error schemas                                     | `packages/contracts/src/<area>.ts`                                                                                         | —                                             |
| Method name in `WS_METHODS`, `Rpc.make`, and the entry in the group | `packages/contracts/src/rpc.ts`                                                                                            | typecheck of `ws.ts`                          |
| Required scope                                                      | `apps/server/src/auth/RpcAuthorization.ts`                                                                                 | typecheck (`satisfies`)                       |
| Who may call it                                                     | Owner only: `packages/contracts/src/installationAccess.ts`. Otherwise an entry in `apps/server/src/auth/RpcSpaceAccess.ts` | typecheck, `RpcSpaceAccess.test.ts`           |
| Guarded writes only: scopes the client checks first                 | `packages/contracts/src/clientRpcPermissions.ts`                                                                           | the button shows to people the server refuses |
| What it may show unmasked                                           | `apps/server/src/vaults/MaskedPaths.ts` (`WS_DOOR_RULES`)                                                                  | `DoorRules.test.ts`                           |
| Metric group                                                        | `apps/server/src/observability/RpcInstrumentation.ts`                                                                      | typecheck (`satisfies`)                       |
| Handler                                                             | `apps/server/src/ws.ts`                                                                                                    | typecheck                                     |
| Query or command for clients                                        | `packages/client-runtime/src/state/<area>.ts`                                                                              | —                                             |

An RPC that writes also needs its audit action: `packages/contracts/src/audit.ts`, its label in
`packages/client-runtime/src/spaces/spaceDirectory.ts`, and the action listed in
`apps/server/src/audit/AuditLog.test.ts` (`recordedElsewhere`, unless that test records it).

## A table

- Migration `apps/server/src/persistence/Migrations/<id>_<Name>.ts`, registered in
  `persistence/Migrations.ts`. Take the id when the branch is integrated: the Migrator skips an id
  lower than one already applied.
- `DoorRules.test.ts` lists which files may read some tables (`ai_usage`, identities). Read those
  through their service, not with a query of your own.

## A tool for agents (MCP)

- The tool's rule in `apps/server/src/auth/DoorRules.ts` (`MCP_TOOL_RULES`).
- The size of the tool list in `apps/server/src/provider/agentContextBudget.json`; a pull request
  that raises it carries the label `agent-context-increase`.

## A settings page

- The section in `apps/web/src/components/settings/settingsModals.ts` (lazy import and entry).
- The list of sections in `settingsModals.test.ts`.
- A section mounted inside another panel is mocked in that panel's browser test (for example
  `ProjectSettingsPanel.browser.test.tsx`).

## Checking before the push

`vp fmt` and `vp lint` on the changed files, `vp run typecheck` in each package touched, and the
tests of the changed files. CI runs the tests next to every changed file, so a change to a shared
file runs tests that nothing else ran in a while.
