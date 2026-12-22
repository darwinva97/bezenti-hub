import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  AuthSessionId,
  type AuthEnvironmentScope,
  EnvironmentAuthenticatedAuth,
  EnvironmentAuthenticatedPrincipal,
  EnvironmentHttpApi,
  UserId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Etag from "effect/http/Etag";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import * as SpaceVisibility from "../spaces/SpaceVisibility.ts";
import * as PreviewHttp from "./http.ts";
import * as ThreadBrowser from "./ThreadBrowser.ts";

const OWNER = UserId.make("owner");
const MEMBER = UserId.make("member");
const MEMBER_SEES: SpaceVisibility.Visibility = { all: false, spaceIds: [] };
/** Who works each stored Thread; "elsewhere" is in a Space the Member is not in. */
const WORKED_BY: Readonly<Record<string, UserId>> = {
  owners: OWNER,
  elsewhere: OWNER,
  members: MEMBER,
};

class PreviewTestApi extends HttpApi.make("environment").add(EnvironmentHttpApi.groups.preview) {}

it.effect("opens http(s) pages in the caller's own Threads for preview:operate sessions", () =>
  Effect.gen(function* () {
    let scopes: ReadonlyArray<AuthEnvironmentScope> = ["preview:operate"];
    const opened: Array<unknown> = [];
    let userId = OWNER;
    const routes = HttpApiBuilder.layer(PreviewTestApi).pipe(
      Layer.provide(PreviewHttp.layer),
      Layer.provide(
        Layer.succeed(ThreadBrowser.ThreadBrowser, {
          open: (input, caller) =>
            Effect.sync(() => {
              opened.push({ ...input, ...caller });
              return "app" as const;
            }),
        }),
      ),
      Layer.provide(
        Layer.mock(SpaceVisibility.SpaceVisibility)({
          ofSession: () =>
            Effect.sync(() => (userId === OWNER ? SpaceVisibility.everything : MEMBER_SEES)),
          claimWork: (visibility, asking, threadId) =>
            Effect.sync(() => {
              if (WORKED_BY[threadId] === asking) return "allowed";
              return visibility.all || threadId === "owners" ? "not-yours" : "hidden";
            }),
        }),
      ),
      Layer.provide(
        Layer.succeed(EnvironmentAuthenticatedAuth, (effect) =>
          Effect.suspend(() =>
            effect.pipe(
              Effect.provideService(EnvironmentAuthenticatedPrincipal, {
                sessionId: AuthSessionId.make("cli-session"),
                subject: "cli",
                method: "bearer-access-token",
                userId,
                scopes: new Set(scopes),
              }),
            ),
          ),
        ),
      ),
      Layer.provide(HttpPlatform.layer),
      Layer.provide(Etag.layerWeak),
      Layer.provide(NodeServices.layer),
    );
    const { handler, dispose } = HttpRouter.toWebHandler(routes, { disableLogger: true });
    yield* Effect.addFinalizer(() => Effect.promise(dispose));
    const open = (body: { readonly threadId: string; readonly url: string }) =>
      Effect.promise(() =>
        handler(
          new Request("http://localhost/api/preview/open", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
        ),
      );
    const status = (body: { readonly threadId: string; readonly url: string }) =>
      open(body).pipe(Effect.map((response) => response.status));

    const url = "https://github.com/login/device?code=AB&next=/";
    for (const rejected of ["file:///etc/passwd", "javascript:alert(1)", "example.com", " "]) {
      expect(yield* status({ threadId: "owners", url: rejected }), rejected).toBe(400);
    }
    const response = yield* open({ threadId: "owners", url });
    expect(response.status).toBe(200);
    expect(yield* Effect.promise(() => response.json())).toEqual({ target: "app" });
    expect(opened).toEqual([{ threadId: "owners", url, userId: OWNER }]);

    // A Member opens pages in a Thread of theirs, and nobody opens them in someone else's: one
    // they see, one of another Space and one that does not exist answer alike.
    userId = MEMBER;
    expect(yield* status({ threadId: "members", url })).toBe(200);
    expect(opened.at(-1)).toEqual({ threadId: "members", url, userId: MEMBER });
    const refusals = yield* Effect.forEach(["owners", "elsewhere", "missing"], (threadId) =>
      open({ threadId, url }).pipe(
        Effect.flatMap((refused) => Effect.promise(() => refused.json() as Promise<object>)),
        Effect.map((body) => ({ ...body, traceId: undefined })),
      ),
    );
    expect(new Set(refusals.map((refused) => JSON.stringify(refused))).size).toBe(1);
    expect(refusals[0]).toMatchObject({ code: "internal_error", reason: "preview_open_failed" });
    userId = OWNER;
    expect(yield* status({ threadId: "members", url })).toBe(500);
    expect(opened).toHaveLength(2);

    scopes = ["orchestration:read"];
    expect(yield* status({ threadId: "owners", url })).toBe(403);
    expect(opened).toHaveLength(2);
  }).pipe(Effect.scoped),
);
