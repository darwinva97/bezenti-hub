import { type SpaceId, UserId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as SpaceDirectory from "../spaces/SpaceDirectory.ts";

export const OWNER = UserId.make("owner");
export const MEMBER = UserId.make("member");

/** Who owns each Thread; one it does not name is the Owner's, as in `SpaceDirectory.threadOwner`. */
export const layerThreadOwners = (owners: Readonly<Record<string, UserId>> = {}) =>
  Layer.mock(SpaceDirectory.SpaceDirectory)({
    threadOwner: (threadId) => Effect.succeedSome(owners[threadId] ?? OWNER),
    viewableSpaces: (userId) =>
      Effect.succeed(userId === OWNER ? ("all" as const) : ([] as ReadonlyArray<SpaceId>)),
  });
