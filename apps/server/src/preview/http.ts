import {
  AuthPreviewOperateScope,
  EnvironmentAuthenticatedPrincipal,
  EnvironmentHttpApi,
  WS_METHODS,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import {
  annotateEnvironmentRequest,
  failEnvironmentInternal,
  requireEnvironmentScope,
} from "../auth/http.ts";
import { authorizeSessionAsRpc } from "../auth/RpcAuthorization.ts";
import * as SpaceVisibility from "../spaces/SpaceVisibility.ts";
import * as ThreadBrowser from "./ThreadBrowser.ts";

export const layer = HttpApiBuilder.group(
  EnvironmentHttpApi,
  "preview",
  Effect.fnUntraced(function* (handlers) {
    const threadBrowser = yield* ThreadBrowser.ThreadBrowser;
    const spaceVisibility = yield* SpaceVisibility.SpaceVisibility;
    return handlers.handle(
      "open",
      Effect.fn("environment.preview.open")(function* (args) {
        yield* annotateEnvironmentRequest(args.endpoint.identifier);
        yield* requireEnvironmentScope(AuthPreviewOperateScope);
        const principal = yield* EnvironmentAuthenticatedPrincipal;
        // Its refusals share one answer, so none says whether the Thread exists.
        return yield* authorizeSessionAsRpc(WS_METHODS.previewOpen, args.payload, principal).pipe(
          Effect.provideService(SpaceVisibility.SpaceVisibility, spaceVisibility),
          Effect.andThen(threadBrowser.open(args.payload, { userId: principal.userId })),
          Effect.map((target) => ({ target })),
          Effect.catch((cause) => failEnvironmentInternal("preview_open_failed", cause)),
        );
      }),
    );
  }),
);
