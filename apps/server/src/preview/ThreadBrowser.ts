import {
  type BrowserLinkTarget,
  DEFAULT_BROWSER_LINK_TARGET,
  type PreviewError,
  type ThreadId,
} from "@t3tools/contracts";
import {
  CLIENT_SETTINGS_FILE_NAME,
  decodeClientSettingsJson,
} from "@t3tools/shared/clientSettingsFile";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as ThreadWorkspace from "../environment/ThreadWorkspace.ts";

export class ThreadBrowser extends Context.Service<
  ThreadBrowser,
  {
    /**
     * Opens `url` in a new, shown tab of the thread's browser, as the user opening it would, and
     * returns `"app"`. A desktop app's server follows its "Open links in" setting instead, so it
     * can return `"system"` with no tab, and the caller opens the page on the host. The thread
     * need not be stored yet: drafts have terminals too.
     */
    readonly open: (
      input: { readonly threadId: ThreadId; readonly url: string },
      caller: ThreadWorkspace.WorkspaceCaller,
    ) => Effect.Effect<BrowserLinkTarget, PreviewError>;
  }
>()("t3/preview/ThreadBrowser") {}

const make = Effect.gen(function* () {
  const workspace = yield* ThreadWorkspace.ThreadWorkspace;
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  // Other servers have no "Open links in" setting, and their users may be on any device.
  const linkTarget =
    config.mode === "desktop"
      ? fs.readFileString(path.join(config.stateDir, CLIENT_SETTINGS_FILE_NAME)).pipe(
          Effect.flatMap(decodeClientSettingsJson),
          Effect.map((settings) => settings.browserLinkTarget),
          Effect.orElseSucceed(() => DEFAULT_BROWSER_LINK_TARGET),
        )
      : Effect.succeed<BrowserLinkTarget>("app");

  const open: ThreadBrowser["Service"]["open"] = Effect.fn("ThreadBrowser.open")(
    function* (input, caller) {
      const target = yield* linkTarget;
      if (target === "system") return target;
      // A server tab with no automation owner: every client can show it, and no agent holds it.
      // The socket's own `preview.open`: same machine, address rules and browser profile.
      yield* workspace.previewOpen(
        { threadId: input.threadId, url: input.url, runtime: "server", reveal: true },
        caller,
      );
      return target;
    },
  );

  return ThreadBrowser.of({ open });
});

export const layer = Layer.effect(ThreadBrowser, make);
