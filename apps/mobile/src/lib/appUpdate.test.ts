import { describe, expect, it } from "vite-plus/test";

import { isHubNewer } from "./appUpdate";

describe("isHubNewer", () => {
  it("is true for a later build of the same version and for a higher version", () => {
    expect(isHubNewer("0.1.7-bezenti.74", "0.1.7-bezenti.75")).toBe(true);
    expect(isHubNewer("0.1.7-bezenti.74", "0.1.8-bezenti.3")).toBe(true);
    expect(isHubNewer("0.1.7-bezenti.74", "0.2.0")).toBe(true);
  });

  it("is false for the same or an older Hub", () => {
    expect(isHubNewer("0.1.7-bezenti.74", "0.1.7-bezenti.74")).toBe(false);
    expect(isHubNewer("0.1.7-bezenti.74", "0.1.7-bezenti.73")).toBe(false);
    expect(isHubNewer("0.1.8-bezenti.1", "0.1.7-bezenti.90")).toBe(false);
  });

  it("is false when a version is unknown or can't be compared", () => {
    expect(isHubNewer(null, "0.1.7-bezenti.75")).toBe(false);
    expect(isHubNewer("0.1.7-bezenti.74", null)).toBe(false);
    expect(isHubNewer("dev", "0.1.7-bezenti.75")).toBe(false);
    expect(isHubNewer("0.1.7", "0.1.7-bezenti.75")).toBe(false);
  });
});
