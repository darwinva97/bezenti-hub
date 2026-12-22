import * as Layer from "effect/Layer";

import * as AiAccountReach from "../src/ai/AiAccountReach.ts";
import * as AllowedAiAccounts from "../src/ai/AllowedAiAccounts.ts";
import * as SpaceDirectory from "../src/spaces/SpaceDirectory.ts";
import * as EffectiveVaults from "../src/vaults/EffectiveVaults.ts";

/** The Space services `ProjectService` reads, over the caller's database. */
export const layerSpaceServices = Layer.mergeAll(
  SpaceDirectory.layer,
  EffectiveVaults.layer.pipe(Layer.provide(SpaceDirectory.layer)),
  AiAccountReach.layer.pipe(
    Layer.provide(AllowedAiAccounts.layer.pipe(Layer.provide(SpaceDirectory.layer))),
  ),
);
