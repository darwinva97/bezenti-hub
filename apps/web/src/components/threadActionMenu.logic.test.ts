import { describe, expect, it } from "vite-plus/test";

import type { ContextMenuItem } from "@t3tools/contracts";

import {
  buildSidebarThreadMenuItems,
  buildThreadActionMenuItems,
  type ThreadActionMenuState,
} from "./threadActionMenu.logic";

const baseState: ThreadActionMenuState = {
  canOperate: true,
  branch: null,
  isPinned: false,
  isSettled: false,
  autoSettleEnabled: true,
  isSnoozed: false,
  canSnoozeNow: true,
  isRegeneratingTitle: false,
  isRunning: false,
  hasCompletedRun: true,
  supports: {
    settlement: true,
    autoSettleOptOut: true,
    snooze: true,
    pinning: true,
    titleRegeneration: true,
  },
  snoozePresets: [
    { id: "hour", label: "In 1 hour", whenLabel: "3:00 PM", snoozedUntil: "2026-08-07T15:00:00Z" },
  ],
};

describe("buildThreadActionMenuItems", () => {
  it.each([false, true])(
    "disables both lifecycle directions without permission (reversed: %s)",
    (reversed) => {
      const items = buildThreadActionMenuItems({
        ...baseState,
        canOperate: false,
        isPinned: reversed,
        isSettled: reversed,
        isSnoozed: reversed,
      });
      const expected = reversed
        ? [
            "unpin",
            "unsettle",
            "unsnooze",
            "rename",
            "regenerate-title",
            "auto-settle",
            "archive",
            "delete",
          ]
        : [
            "pin",
            "settle",
            "snooze",
            "rename",
            "regenerate-title",
            "auto-settle",
            "archive",
            "delete",
          ];
      expect(items.filter((item) => item.disabled).map((item) => item.id)).toEqual(expected);
      expect(
        items.find((item) => item.id === "snooze")?.children?.every((child) => child.disabled) ??
          true,
      ).toBe(true);
    },
  );

  it("hides what the Role does not allow on someone else's Thread", () => {
    const ids = (role: ThreadActionMenuState["role"]) =>
      buildThreadActionMenuItems(role === undefined ? baseState : { ...baseState, role }).map(
        (item) => item.id,
      );
    // A Member reading a teammate's Thread keeps only reading markers, copying and navigating.
    expect(
      ids({ canContinue: false, canArchive: false, canDelete: false, canCreateGuestLink: false }),
    ).toEqual(["mark-unread", "copy-thread", "copy", "project-settings"]);
    // An Admin also organizes, archives and deletes it, but still cannot continue it.
    expect(
      ids({ canContinue: false, canArchive: true, canDelete: true, canCreateGuestLink: true }),
    ).toEqual([
      "pin",
      "settle",
      "snooze",
      "mark-unread",
      "auto-settle",
      "copy-thread",
      "copy",
      "project-settings",
      "archive",
      "delete",
    ]);
    // The creator keeps every action.
    expect(
      ids({ canContinue: true, canArchive: true, canDelete: false, canCreateGuestLink: false }),
    ).toEqual(ids(undefined).filter((id) => id !== "delete"));
  });

  it("disables archive, moving and turning into a project while the thread is running", () => {
    const items = buildThreadActionMenuItems({
      ...baseState,
      isRunning: true,
      canTurnIntoProject: true,
      canMoveWorkspace: true,
    });
    expect(items.find((item) => item.id === "archive")?.disabled).toBe(true);
    expect(items.find((item) => item.id === "turn-into-project")?.disabled).toBe(true);
    expect(items.find((item) => item.id === "move-workspace")?.disabled).toBe(true);
  });
});

describe("buildSidebarThreadMenuItems", () => {
  it("hides what the Role does not allow on someone else's Thread", () => {
    const items = buildSidebarThreadMenuItems({
      ...baseState,
      grouped: false,
      canShareFiles: true,
      canMoveWorkspace: true,
      confirmsDelete: true,
      role: { canContinue: false, canArchive: false, canDelete: false, canCreateGuestLink: false },
    });
    expect(items.map((item) => item.id)).toEqual(["mark-unread", "copy-thread", "copy"]);
  });

  it("keeps guest sharing, copying and triage open to read-only clients", () => {
    const items = buildSidebarThreadMenuItems({
      ...baseState,
      canOperate: false,
      canTriage: true,
      grouped: false,
      branch: "main",
      canShareWithGuest: true,
      canMoveEnvironment: true,
      canMoveWorkspace: true,
      confirmsDelete: true,
    });
    const disabled = (list: ReadonlyArray<ContextMenuItem>): string[] =>
      list.flatMap((item) => [
        ...(item.disabled ? [item.id] : []),
        ...disabled(item.children ?? []),
      ]);
    expect(disabled(items)).toEqual([
      "pin",
      "rename",
      "regenerate-title",
      "organize",
      "group",
      "move-workspace",
      "move-environment",
      "archive",
      "delete",
    ]);
  });
});
