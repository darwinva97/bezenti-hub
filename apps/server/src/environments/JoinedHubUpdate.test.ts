import { assert, describe, it } from "@effect/vitest";

import { autoUpdateRefusal, updateTargetOf } from "./JoinedHubUpdate.ts";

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
