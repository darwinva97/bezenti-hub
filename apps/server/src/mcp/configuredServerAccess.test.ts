import {
  DEFAULT_SERVER_SETTINGS,
  ProjectId,
  ProviderInstanceId,
  SpaceId,
  ThreadId,
} from "@t3tools/contracts";
import { assert, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import {
  addMember,
  bootstrapOwner,
  joinOrganization,
  makeAuthenticator,
  serveAuthHttp,
} from "../auth/UserAuth.testkit.ts";
import * as SpaceDirectory from "../spaces/SpaceDirectory.ts";
import {
  threadGetsConfiguredServers,
  withoutConfiguredMcpServers,
} from "./configuredServerAccess.ts";

it.effect("only the Installation Owner's Threads get the servers settings configure", () =>
  Effect.gen(function* () {
    const server = yield* serveAuthHttp;
    const { created } = yield* bootstrapOwner(server, yield* makeAuthenticator());
    const ownerId = (created.body.user as { id: string }).id;
    const made = yield* server.request("/api/spaces/organizations", {
      body: { name: "Acme" },
      cookie: created.cookie ?? "",
    });
    const acme = SpaceId.make(made.body.id as string);
    yield* addMember(server, { id: "grace", displayName: "Grace" });
    yield* joinOrganization(server, acme, "grace", "member");
    const now = DateTime.formatIso(yield* DateTime.now);
    const thread = Effect.fnUntraced(function* (id: string, ownerUserId: string | null) {
      yield* server.sql`
        INSERT INTO orchestration_v2_projection_threads (
          thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
          created_at, updated_at, payload_json, space_id, owner_user_id
        ) VALUES (
          ${id}, 'owners-project', ${id}, 'claudeAgent', 'full-access', 'default', ${now},
          ${now}, '{}', ${acme}, ${ownerUserId}
        )
      `;
      return ThreadId.make(id);
    });
    const spaces = Option.some(Context.get(server.services, SpaceDirectory.SpaceDirectory));
    assert.isTrue(yield* threadGetsConfiguredServers(spaces, yield* thread("owners", ownerId)));
    // Work from before accounts names no owner: it is the Installation Owner's everywhere.
    assert.isTrue(yield* threadGetsConfiguredServers(spaces, yield* thread("unowned", null)));
    const graces = yield* thread("graces", "grace");
    assert.isFalse(yield* threadGetsConfiguredServers(spaces, graces));
    assert.isFalse(yield* threadGetsConfiguredServers(Option.none(), graces));
  }).pipe(Effect.scoped),
);

it("a copy of the settings for anyone else names no configured server and no secret of one", () => {
  const projectId = ProjectId.make("project-a");
  const server = {
    enabled: true,
    transport: {
      type: "stdio" as const,
      command: "zz-command",
      args: [],
      env: [{ name: "TOKEN", value: "zz-value", sensitive: false }],
    },
  };
  const copy = withoutConfiguredMcpServers({
    ...DEFAULT_SERVER_SETTINGS,
    mcpServers: { zzserver: server },
    codexMcpToolApprovals: [
      {
        projectId,
        instanceId: ProviderInstanceId.make("codex"),
        server: "t3-code",
        tool: "zz-tool",
      },
    ],
    projectSettingsOverrides: {
      [projectId]: { enableAgentBrowserAccess: true, mcpServers: { zzserver: server } },
    },
  });
  assert.notInclude(JSON.stringify(copy), "zz");
  assert.deepEqual(copy.projectSettingsOverrides, {
    [projectId]: { enableAgentBrowserAccess: true },
  });
});
