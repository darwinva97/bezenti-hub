import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeHttpPlatform from "@effect/platform-node/NodeHttpPlatform";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  CommandId,
  EventId,
  GUEST_HISTORY_ROUTE,
  GUEST_ROUTE_PREFIX,
  GUEST_SHARE_PARAM,
  GuestStreamEvent,
  MessageId,
  OrchestrationV2ThreadHistoryPage,
  type OrchestrationV2TurnItem,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
  TurnItemId,
  guestSessionCookieName,
} from "@t3tools/contracts";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import { assert, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { HttpRouter, HttpServerRequest } from "effect/http";

import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import { PublicHubUrl } from "../environment/PublicHubUrl.ts";
import { CodexProviderCapabilities } from "../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as CommandOutputHub from "../orchestration-v2/CommandOutputHub.ts";
import * as EffectOutbox from "../orchestration-v2/EffectOutbox.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { parsePreviewOrigin } from "../preview/PreviewOrigin.ts";
import * as DocumentText from "../provider/DocumentText.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as GuestShareService from "./GuestShareService.ts";
import * as GuestHttp from "./http.ts";

const decodeGuestStreamEvent = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.toCodecJson(GuestStreamEvent)),
);
const decodeHistoryPage = Schema.decodeUnknownSync(
  Schema.toCodecJson(OrchestrationV2ThreadHistoryPage),
);

it.effect(
  "reads the guest cookie, `__Host-` first: none from a preview page, the bare one from before",
  () =>
    Effect.gen(function* () {
      const parsed = parsePreviewOrigin("https://*.preview.example.test");
      assert.isTrue(Result.isSuccess(parsed));
      const previewOrigin = Result.isSuccess(parsed) ? parsed.success : undefined;
      const name = guestSessionCookieName("share-1");
      const read = (cookie: string, headers: Record<string, string>, withPreviews = true) =>
        GuestHttp.guestSessionCookie(
          HttpServerRequest.fromWeb(
            new Request("https://hub.example.test/api/guest/messages?share=share-1", {
              method: "POST",
              headers: { cookie, ...headers },
            }),
          ).modify({ protocol: "https" }),
          "share-1",
        ).pipe(
          Effect.provideService(ServerConfig.ServerConfig, {
            previewOrigin: withPreviews ? previewOrigin : undefined,
          } as unknown as ServerConfig.ServerConfig["Service"]),
        );
      const own = { origin: "https://hub.example.test" };
      const hostOnly = `__Host-${name}=guest-token`;
      assert.equal(yield* read(hostOnly, own), "guest-token");
      // A guest from before, with the bare-named cookie, stays in (the session check moves it to
      // `__Host-`); one a preview planted could only carry a token the Hub gave some guest.
      assert.equal(yield* read(`${name}=guest-token`, own), "guest-token");
      assert.equal(
        yield* read(`${name}=guest-token`, { origin: "null", "sec-fetch-site": "same-site" }),
        "",
      );
      // A preview page's own requests carry none at all.
      const page = "https://abc.preview.example.test";
      assert.equal(yield* read(hostOnly, { origin: page }), "");
      assert.equal(yield* read(hostOnly, { referer: `${page}/` }), "");
      // Without previews on their own origin, a guest from before keeps their bare cookie.
      assert.equal(yield* read(`${name}=guest-token`, own, false), "guest-token");
    }),
);

it.effect("takes a guest's POST only from the Hub's own page, and a redemption only as JSON", () =>
  Effect.gen(function* () {
    const allowed = (headers: Record<string, string>, json: boolean) =>
      GuestHttp.guestPostAllowed(
        HttpServerRequest.fromWeb(
          new Request("https://hub.example.test/api/guest/messages?share=share-1", {
            method: "POST",
            headers: { host: "hub.example.test", ...headers },
          }),
        ).modify({ protocol: "https" }),
        { json },
      ).pipe(
        Effect.provideService(ServerConfig.ServerConfig, {
          publicUrl: new URL("https://hub.example.test"),
          devUrl: undefined,
        } as unknown as ServerConfig.ServerConfig["Service"]),
      );
    const own = { origin: "https://hub.example.test" };
    assert.isTrue(yield* allowed(own, false));
    assert.isTrue(yield* allowed({ ...own, "content-type": "application/json" }, true));
    // The Hub at another of its addresses, behind a proxy that rewrites Host: the browser says
    // same-origin.
    assert.isTrue(
      yield* allowed({ origin: "http://127.0.0.1:6049", "sec-fetch-site": "same-origin" }, false),
    );
    assert.isFalse(
      yield* allowed({ origin: "http://127.0.0.1:6049", "sec-fetch-site": "same-site" }, false),
    );
    // A `no-cors` post from any page (`Origin: null`), one naming no Origin, another site's.
    assert.isFalse(yield* allowed({ origin: "null" }, false));
    assert.isFalse(yield* allowed({ origin: "null", "sec-fetch-site": "same-origin" }, false));
    assert.isFalse(yield* allowed({}, false));
    assert.isFalse(yield* allowed({ origin: "https://abc.preview.example.test" }, false));
    // A redemption as `text/plain`, the content type a `no-cors` request may carry.
    assert.isFalse(yield* allowed({ ...own, "content-type": "text/plain" }, true));
  }),
);

const instanceId = ProviderInstanceId.make("codex");
const adapter = {
  instanceId,
  driver: ProviderDriverKind.make("codex"),
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
  openSession: () => Effect.die("No provider process needed for guest HTTP wire tests"),
} satisfies ProviderAdapter.ProviderAdapter["Service"];

const makeLayerGuest = () => {
  const layerDatabase = SqlitePersistence.layerMemory;
  const layerConfig = ServerConfig.layerTest(process.cwd(), { prefix: "t3-guest-http-" });
  const layerOrchestration = Layer.mergeAll(
    layerDatabase,
    ProjectionStore.layer.pipe(Layer.provide(layerDatabase)),
    EffectOutbox.layer.pipe(Layer.provide(layerDatabase)),
    ProviderReplayHarness.layerWithRegistry(
      { name: "guest-http" },
      ProviderAdapterRegistry.layerFromAdapters([adapter]),
      { databaseLayer: layerDatabase, runEffectWorker: false },
    ),
  );
  const layerPublicHubUrl = Layer.succeed(PublicHubUrl, {
    publicHubHost: Effect.succeedSome("env.t3.test"),
    publicHubOrigin: Effect.succeedSome("https://env.t3.test"),
  });
  return GuestShareService.layer.pipe(
    Layer.provideMerge(CommandOutputHub.layer.pipe(Layer.provideMerge(layerOrchestration))),
    Layer.provide(ProviderRegistry.layerEmpty),
    Layer.provideMerge(ServerSettings.layerTest({ guestSharingEnabled: true })),
    Layer.provide(layerPublicHubUrl),
    Layer.provide(ServerSecretStore.layer),
    Layer.provide(DocumentText.layer),
    Layer.provideMerge(layerConfig),
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );
};

const decodeGuestSseDiscriminator = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      type: Schema.optional(Schema.String),
    }),
  ),
);
const decodeRawGuestSnapshotEvent = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      item: Schema.Struct({
        ids: Schema.optional(Schema.Array(Schema.String)),
      }),
    }),
  ),
);

async function readFirstThreadSseEventJson(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  assert.isDefined(reader);
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader!.read();
      if (value) buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const json = line.slice("data: ".length);
        const parsed = decodeGuestSseDiscriminator(json);
        if (parsed.type === "thread") return json;
      }
      if (done) break;
    }
  } finally {
    await reader!.cancel();
  }
  return assert.fail("Expected a thread SSE event.");
}

it.live("negotiates compact guest SSE snapshots and history pages on the wire", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const threadId = ThreadId.make("thread:guest-compact");
      const orchestrator = yield* Orchestrator.OrchestratorV2;
      const eventSink = yield* EventSink.EventSinkV2;
      const realGuestShares = yield* GuestShareService.GuestShareService;

      yield* orchestrator.dispatch({
        type: "thread.create",
        commandId: CommandId.make("create:guest-compact"),
        threadId,
        projectId: ProjectId.make("project:guest-compact"),
        title: "Compact guest wire check",
        modelSelection: { instanceId, model: "gpt-5.1-codex" },
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
        createdBy: "user",
        creationSource: "web",
      });
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make("message:guest-compact"),
        threadId,
        messageId: MessageId.make("msg:guest-seed"),
        text: "Seed run",
        attachments: [],
        dispatchMode: { type: "defer_start" },
        createdBy: "user",
        creationSource: "web",
      });
      const runId = (yield* orchestrator.getThreadSnapshotWindow(threadId, { rowLimit: 10 }))
        .projection.runs[0]!.id;
      const now = yield* DateTime.now;
      const olderItemId = TurnItemId.make("item:guest-old");
      const latestItemId = TurnItemId.make("item:guest-latest");
      const turnItem = (id: TurnItemId, ordinal: number, payload: object) => ({
        id: EventId.make(`event:${id}`),
        type: "turn-item.updated" as const,
        threadId,
        driver: ProviderDriverKind.make("codex"),
        providerInstanceId: instanceId,
        occurredAt: now,
        payload: {
          id,
          threadId,
          runId,
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal,
          title: null,
          status: "completed" as const,
          startedAt: now,
          completedAt: now,
          updatedAt: now,
          messageId: MessageId.make(id),
          ...payload,
        } as OrchestrationV2TurnItem,
      });
      yield* eventSink.write({
        events: [
          turnItem(olderItemId, 1, {
            type: "assistant_message",
            text: "Older guest history check",
            streaming: false,
          }),
          ...Array.from({ length: 24 }, (_, index) =>
            turnItem(TurnItemId.make(`item:guest-ask-${index}`), index + 2, {
              type: "user_message",
              text: `Ask ${index}`,
              createdBy: "user",
              creationSource: "web",
              inputIntent: "turn_start",
              attachments: [],
            }),
          ),
          turnItem(latestItemId, 26, {
            type: "assistant_message",
            text: "Compact guest wire check",
            streaming: false,
          }),
        ],
      });

      const { url } = yield* realGuestShares.create({ threadId });
      const credential = url.slice(url.indexOf("#") + 1);
      const { token, shareId } = yield* realGuestShares.redeem({ credential, name: "Sam" });

      const seenStreamOptions: Array<
        Parameters<GuestShareService.GuestShareService["Service"]["stream"]>[1]
      > = [];
      const layerApp = GuestHttp.layer.pipe(
        Layer.provideMerge(
          Layer.succeed(
            GuestShareService.GuestShareService,
            GuestShareService.GuestShareService.of({
              ...realGuestShares,
              stream: (session, options) => {
                seenStreamOptions.push(options);
                return realGuestShares.stream(session, options);
              },
            }),
          ),
        ),
        Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t3-guest-http-" })),
        Layer.provideMerge(
          Layer.mergeAll(NodeHttpPlatform.layer, NodeServices.layer, NodeCrypto.layerDigest),
        ),
      );
      const { handler, dispose } = HttpRouter.toWebHandler(layerApp, { disableLogger: true });
      yield* Effect.addFinalizer(() => Effect.promise(dispose));
      const cookie = `${guestSessionCookieName(shareId)}=${token}`;

      // Default requests without opt-in flags stay uncompacted for older guest pages.
      const defaultStreamResponse = yield* Effect.promise(() =>
        handler(
          new Request(
            `http://localhost${GUEST_ROUTE_PREFIX}/stream?${GUEST_SHARE_PARAM}=${shareId}`,
            { headers: { cookie } },
          ),
        ),
      );
      assert.strictEqual(defaultStreamResponse.status, 200);
      assert.strictEqual(
        defaultStreamResponse.headers.get("cache-control"),
        "no-store, no-transform",
      );
      const defaultRawEventJson = yield* Effect.promise(() =>
        readFirstThreadSseEventJson(defaultStreamResponse),
      );
      const defaultRawEvent = decodeRawGuestSnapshotEvent(defaultRawEventJson);
      assert.isUndefined(defaultRawEvent.item.ids);
      const defaultDecodedEvent = decodeGuestStreamEvent(defaultRawEventJson);
      if (defaultDecodedEvent.type !== "thread" || defaultDecodedEvent.item.kind !== "snapshot") {
        return assert.fail("Expected a thread snapshot event.");
      }
      assert.isUndefined(defaultDecodedEvent.item.turnItemsOmitLocalVisible);
      assert.isAbove(defaultDecodedEvent.item.projection.turnItems.length, 0);
      const historyCursor = defaultDecodedEvent.item.historyCursor ?? null;
      assert.isNotNull(historyCursor);

      const streamResponse = yield* Effect.promise(() =>
        handler(
          new Request(
            `http://localhost${GUEST_ROUTE_PREFIX}/stream?${GUEST_SHARE_PARAM}=${shareId}&compactTurnItems=1&dedupeBodies=1&compactIds=1&textDeltas=1&compactItemBodies=1&pruneOffWindowMessages=1`,
            {
              headers: { cookie },
            },
          ),
        ),
      );
      assert.strictEqual(streamResponse.status, 200);
      assert.strictEqual(streamResponse.headers.get("cache-control"), "no-store, no-transform");
      const rawEventJson = yield* Effect.promise(() => readFirstThreadSseEventJson(streamResponse));
      const rawEvent = JSON.parse(rawEventJson) as {
        readonly item: { readonly ids?: ReadonlyArray<string> };
      };
      assert.isArray(rawEvent.item.ids);
      const decodedEvent = decodeGuestStreamEvent(rawEventJson);
      if (decodedEvent.type !== "thread" || decodedEvent.item.kind !== "snapshot") {
        return assert.fail("Expected a thread snapshot event.");
      }
      assert.strictEqual(decodedEvent.item.turnItemsOmitLocalVisible, true);
      assert.strictEqual(decodedEvent.item.projection.turnItems.length, 0);
      assert.isTrue(
        decodedEvent.item.projection.visibleTurnItems.some((row) => row.item.id === latestItemId),
      );
      assert.deepStrictEqual(seenStreamOptions, [
        {
          compactTurnItems: false,
          dedupeBodies: false,
          compactIds: false,
          textDeltas: false,
          compactItemBodies: false,
          pruneOffWindowMessages: false,
        },
        {
          compactTurnItems: true,
          dedupeBodies: true,
          compactIds: true,
          textDeltas: true,
          compactItemBodies: true,
          pruneOffWindowMessages: true,
        },
      ]);

      const defaultHistoryResponse = yield* Effect.promise(() =>
        handler(
          new Request(
            `http://localhost${GUEST_HISTORY_ROUTE}?${GUEST_SHARE_PARAM}=${shareId}&cursor=${encodeURIComponent(historyCursor!)}`,
            { headers: { cookie } },
          ),
        ),
      );
      assert.strictEqual(defaultHistoryResponse.status, 200);
      const defaultRawHistory = (yield* Effect.promise(() => defaultHistoryResponse.json())) as {
        readonly ids?: ReadonlyArray<string>;
      };
      assert.isUndefined(defaultRawHistory.ids);

      const historyResponse = yield* Effect.promise(() =>
        handler(
          new Request(
            `http://localhost${GUEST_HISTORY_ROUTE}?${GUEST_SHARE_PARAM}=${shareId}&cursor=${encodeURIComponent(historyCursor!)}&compactIds=1&compactItemBodies=1`,
            { headers: { cookie } },
          ),
        ),
      );
      assert.strictEqual(historyResponse.status, 200);
      const rawHistory = (yield* Effect.promise(() => historyResponse.json())) as {
        readonly ids?: ReadonlyArray<string>;
      };
      assert.isArray(rawHistory.ids);
      const decodedHistory = decodeHistoryPage(rawHistory);
      assert.isTrue(decodedHistory.items.some((row) => row.item.id === olderItemId));
    }),
  ).pipe(Effect.provide(makeLayerGuest())),
);
