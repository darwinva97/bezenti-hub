import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import * as TestClock from "effect/testing/TestClock";

import {
  autoUpdateRefusal,
  makeFollowerWith,
  UPDATE_RETRY_AFTER_MS,
  updateTargetOf,
} from "./JoinedHubUpdate.ts";

describe("a joined machine follows its Hub's version", () => {
  it("moves only to a newer version, and only to one shaped like a release", () => {
    const own = "0.1.7-bezenti.63";
    assert.equal(
      updateTargetOf({ ownVersion: own, hubVersion: "0.1.7-bezenti.68" }),
      "0.1.7-bezenti.68",
    );
    assert.equal(
      updateTargetOf({ ownVersion: own, hubVersion: "0.2.0-bezenti.1" }),
      "0.2.0-bezenti.1",
    );
    // The same or an older Hub, an older Hub that says no version, a source checkout.
    assert.isUndefined(updateTargetOf({ ownVersion: own, hubVersion: own }));
    assert.isUndefined(updateTargetOf({ ownVersion: own, hubVersion: "0.1.7-bezenti.9" }));
    assert.isUndefined(updateTargetOf({ ownVersion: own, hubVersion: undefined }));
    // Nothing that could name a path or a flag.
    for (const hubVersion of ["../../etc", "9.9.9 --allow-downgrade", "9.9.9/x", "v9.9.9", ""]) {
      assert.isUndefined(updateTargetOf({ ownVersion: own, hubVersion }));
    }
  });

  it("updates itself only as the boot service with a release source, unless told not to", () => {
    const service = {
      sandboxed: false,
      platform: "linux",
      insideService: true,
      hasReleaseSource: true,
      setting: undefined,
    };
    assert.isUndefined(autoUpdateRefusal(service));
    assert.isUndefined(autoUpdateRefusal({ ...service, setting: "true" }));
    assert.include(autoUpdateRefusal({ ...service, setting: "False" })!, "T3CODE_AUTO_UPDATE");
    assert.include(autoUpdateRefusal({ ...service, sandboxed: true })!, "Sandbox");
    assert.include(autoUpdateRefusal({ ...service, insideService: false })!, "boot service");
    assert.include(autoUpdateRefusal({ ...service, platform: "darwin" })!, "boot service");
    assert.include(
      autoUpdateRefusal({ ...service, hasReleaseSource: false })!,
      "T3CODE_RELEASE_BASE_URL",
    );
  });
});

const own = "0.1.7-rc.63";

/** A follower whose updates are recorded, and fail when `fails` says so. */
const makeFollower = Effect.fn(function* (options: {
  readonly refusal?: string;
  readonly fails?: boolean;
}) {
  const updates: Array<string> = [];
  const follow = yield* makeFollowerWith({
    ownVersion: own,
    refusal: options.refusal,
    update: (targetVersion) =>
      Effect.sync(() => void updates.push(targetVersion)).pipe(
        Effect.andThen(options.fails === true ? Effect.fail("download failed") : Effect.void),
      ),
  });
  // Each update runs in a fiber of its own: the follower never waits for it.
  const followed = (hubVersion: string | undefined) =>
    follow(hubVersion).pipe(Effect.andThen(TestClock.adjust("1 millis")));
  return { updates, followed };
});

describe("the follower of the Hub's version", () => {
  it.effect("updates once to a newer version, and not again while that attempt is recent", () =>
    Effect.gen(function* () {
      const { updates, followed } = yield* makeFollower({});
      yield* followed("0.1.7-rc.68");
      assert.deepEqual(updates, ["0.1.7-rc.68"]);
      yield* followed("0.1.7-rc.68");
      yield* TestClock.adjust(UPDATE_RETRY_AFTER_MS / 2);
      yield* followed("0.1.7-rc.68");
      assert.deepEqual(updates, ["0.1.7-rc.68"]);
    }),
  );

  it.effect("tries a failed version again once the retry window has passed", () =>
    Effect.gen(function* () {
      const { updates, followed } = yield* makeFollower({ fails: true });
      yield* followed("0.1.7-rc.68");
      yield* followed("0.1.7-rc.68");
      assert.deepEqual(updates, ["0.1.7-rc.68"]);
      yield* TestClock.adjust(UPDATE_RETRY_AFTER_MS);
      yield* followed("0.1.7-rc.68");
      assert.deepEqual(updates, ["0.1.7-rc.68", "0.1.7-rc.68"]);
    }),
  );

  it.effect("ignores the same, an older, a missing or a malformed version", () =>
    Effect.gen(function* () {
      const { updates, followed } = yield* makeFollower({});
      for (const hubVersion of [own, "0.1.7-rc.9", undefined, "9.9.9 --force", "latest"]) {
        yield* followed(hubVersion);
      }
      assert.deepEqual(updates, []);
    }),
  );

  it.effect("a machine that does not update itself says why instead", () => {
    const warnings: Array<unknown> = [];
    return Effect.gen(function* () {
      const { updates, followed } = yield* makeFollower({ refusal: "it runs inside a Sandbox" });
      yield* followed("0.1.7-rc.68");
      assert.deepEqual(updates, []);
      assert.lengthOf(warnings, 1);
      assert.deepEqual(warnings[0], [
        "The Hub runs a newer version and this machine does not update itself",
        { hubVersion: "0.1.7-rc.68", ownVersion: own, because: "it runs inside a Sandbox" },
      ]);
    }).pipe(
      Effect.provide(
        Logger.layer(
          [
            Logger.make(({ logLevel, message }) => {
              if (logLevel === "Warn") warnings.push(message);
            }),
          ],
          { mergeWithExisting: false },
        ),
      ),
    );
  });
});
