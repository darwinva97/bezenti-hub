import { SpaceId, type SpaceRole, UserId } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";

import * as AccessPolicy from "./AccessPolicy.ts";

const ORG = SpaceId.make("org-acme");
const OTHER_ORG = SpaceId.make("org-other");

const organization: AccessPolicy.SpaceResource = {
  id: ORG,
  kind: "organization",
  personalOwnerUserId: null,
  archived: false,
  frozen: false,
};
const archivedOrganization = { ...organization, archived: true };
const personalOf = (userId: string): AccessPolicy.SpaceResource => ({
  id: SpaceId.make(`personal-${userId}`),
  kind: "personal",
  personalOwnerUserId: UserId.make(userId),
  archived: false,
  frozen: false,
});

const principal = (
  userId: string,
  options: {
    readonly isOwner?: boolean;
    readonly roles?: ReadonlyArray<readonly [SpaceId, SpaceRole]>;
  } = {},
): AccessPolicy.Principal => ({
  userId: UserId.make(userId),
  isOwner: options.isOwner ?? false,
  roles: new Map(options.roles ?? []),
});

const owner = principal("owner", { isOwner: true });
const admin = principal("ada", { roles: [[ORG, "admin"]] });
const member = principal("grace", { roles: [[ORG, "member"]] });
const guest = principal("linus", { roles: [[ORG, "guest"]] });
const outsider = principal("eve", { roles: [[OTHER_ORG, "admin"]] });
/** Grace with no Organization and no Installation permission: her Personal space is still hers. */
const personalCreator = principal("grace");

const owned = (
  kind: "thread" | "project",
  ownerUserId: string,
  options: { readonly archived?: boolean; readonly space?: AccessPolicy.SpaceResource } = {},
): AccessPolicy.OwnedResource => ({
  kind,
  space: options.space ?? organization,
  ownerUserId: UserId.make(ownerUserId),
  archived: options.archived ?? false,
});
// Ada is the Admin, Grace the Member, Linus the Guest.
const adasThread = owned("thread", "ada");
const gracesThread = owned("thread", "grace");
const linusThread = owned("thread", "linus");
const gracesProject = owned("project", "grace");
const adasProject = owned("project", "ada");
const archivedGracesThread = owned("thread", "grace", { archived: true });
const archivedGracesProject = owned("project", "grace", { archived: true });

const membership = (
  userId: string,
  role: SpaceRole,
  options: {
    readonly nextRole?: SpaceRole;
    readonly space?: AccessPolicy.SpaceResource;
    readonly managedByKeycloak?: boolean;
  } = {},
): AccessPolicy.MembershipResource => ({
  kind: "membership",
  space: options.space ?? organization,
  userId: UserId.make(userId),
  role,
  managedByKeycloak: options.managedByKeycloak ?? false,
  ...(options.nextRole === undefined ? {} : { nextRole: options.nextRole }),
});
// Keycloak sign-in, ticket 05: Memberships a mapped Keycloak group manages.
const managedGrace = (nextRole?: SpaceRole) =>
  membership("grace", "member", {
    managedByKeycloak: true,
    ...(nextRole === undefined ? {} : { nextRole }),
  });
const managedAda = membership("ada", "admin", { managedByKeycloak: true });
// Grace the Member, Linus the Guest and Hedy, a second Admin, as targets.
const grace = (nextRole?: SpaceRole | { readonly space: AccessPolicy.SpaceResource }) =>
  typeof nextRole === "object"
    ? membership("grace", "member", nextRole)
    : membership("grace", "member", nextRole === undefined ? {} : { nextRole });
const linusAs = (nextRole?: SpaceRole) =>
  membership("linus", "guest", nextRole === undefined ? {} : { nextRole });
const otherAdmin = (nextRole?: SpaceRole) =>
  membership("hedy", "admin", nextRole === undefined ? {} : { nextRole });

const userTarget = (userId: string, isOwner = false): AccessPolicy.UserResource => ({
  kind: "user",
  userId: UserId.make(userId),
  isOwner,
});
const disabledMember: AccessPolicy.Principal = { ...member, inactive: true };
const frozenPersonal: AccessPolicy.SpaceResource = { ...personalOf("grace"), frozen: true };
const otherOrganization: AccessPolicy.SpaceResource = { ...organization, id: OTHER_ORG };
/** A Space as Makita's permission sees it: whether the acting User holds the Owner's row. */
const makita = (
  space: AccessPolicy.SpaceResource,
  permitted = true,
): AccessPolicy.MakitaSpaceResource => ({ kind: "makita-space", space, permitted });
/** A Makita configuration Grace made in Acme; the acting User holds the row unless said. */
const gracesConfig = (
  over: Partial<Omit<AccessPolicy.MakitaConfigResource, "kind">> = {},
): AccessPolicy.MakitaConfigResource => ({
  kind: "makita-config",
  space: organization,
  createdBy: member.userId,
  permitted: true,
  pausedByOwner: false,
  ...over,
});
const move = (
  from: AccessPolicy.SpaceResource,
  to: AccessPolicy.SpaceResource,
): AccessPolicy.MoveResource => ({ kind: "move", from, to });
const adminOfBoth = principal("ada", {
  roles: [
    [ORG, "admin"],
    [OTHER_ORG, "admin"],
  ],
});
const adminHereMemberThere = principal("ada", {
  roles: [
    [ORG, "admin"],
    [OTHER_ORG, "member"],
  ],
});
const personalAdmin = principal("grace", { roles: [[ORG, "admin"]] });

const hubMachine: AccessPolicy.EnvironmentResource = {
  kind: "environment",
  environmentKind: "hub",
  ownerUserId: null,
};
const ownersLaptop: AccessPolicy.EnvironmentResource = {
  kind: "environment",
  environmentKind: "external",
  ownerUserId: UserId.make("owner"),
};

const gracesLaptop: AccessPolicy.EnvironmentResource = {
  kind: "environment",
  environmentKind: "external",
  ownerUserId: UserId.make("grace"),
};

/** Acme's Sandbox, asked to run a Thread of `workSpaceId`. */
const acmeSandbox = (workSpaceId: SpaceId | undefined): AccessPolicy.EnvironmentResource => ({
  kind: "environment",
  environmentKind: "sandbox",
  ownerUserId: null,
  space: organization,
  ...(workSpaceId === undefined ? {} : { workSpaceId }),
});
const personalSandbox = (userId: string): AccessPolicy.EnvironmentResource => ({
  kind: "environment",
  environmentKind: "sandbox",
  ownerUserId: null,
  space: personalOf(userId),
  workSpaceId: personalOf(userId).id,
});

/** A machine the Owner dedicated to Acme, asked to run a Thread of `workSpaceId`. */
const acmeVps = (workSpaceId: SpaceId | undefined): AccessPolicy.EnvironmentResource => ({
  kind: "environment",
  environmentKind: "external",
  mode: "dedicated",
  ownerUserId: null,
  space: organization,
  ...(workSpaceId === undefined ? {} : { workSpaceId }),
});

/** Acme's dedicated machine moving to `to` (null: personal), as `environment.move` decides. */
const moveMachine = (
  environment: AccessPolicy.EnvironmentResource,
  to: AccessPolicy.SpaceResource | null,
): AccessPolicy.EnvironmentMoveResource => ({ kind: "environment-move", environment, to });
const archivedAcmeVps: AccessPolicy.EnvironmentResource = {
  ...acmeVps(undefined),
  space: archivedOrganization,
};

/** An AI account of a User (owned-resources 08) or of an Organization (09). */
const usersAccount = (userId: string): AccessPolicy.AiAccountResource => ({
  kind: "ai-account",
  owner: { kind: "user", userId: UserId.make(userId) },
});
const organizationsAccount = (
  space: AccessPolicy.SpaceResource | null = organization,
): AccessPolicy.AiAccountResource => ({
  kind: "ai-account",
  owner: { kind: "organization", space },
});

/** A dedicated machine whose Organization was deleted under it. */
const spacelessVps: AccessPolicy.EnvironmentResource = {
  kind: "environment",
  environmentKind: "external",
  mode: "dedicated",
  ownerUserId: null,
  workSpaceId: ORG,
};

/**
 * A group of a Vault (owned-resources 03): an Organization's (`space`), or a User's (`null`: the
 * Owner's unless `ownerUser` names another User).
 */
const vault = (
  space: AccessPolicy.SpaceResource | null,
  options: {
    readonly isDefault?: boolean;
    readonly ownerUser?: string;
    readonly lentTo?: ReadonlyArray<AccessPolicy.SpaceResource>;
  } = {},
): AccessPolicy.VaultResource => ({
  kind: "vault",
  owner:
    space === null
      ? {
          kind: "user",
          userId: UserId.make(options.ownerUser ?? "owner"),
          isInstallationOwner: (options.ownerUser ?? "owner") === "owner",
        }
      : { kind: "organization", space },
  isDefault: options.isDefault ?? false,
  lentTo: options.lentTo ?? [],
});
/** The Owner's `default` group: the Main vault before owned-resources 03. */
const mainVault = vault(null, { isDefault: true });
const orgDefault = vault(organization, { isDefault: true });
const globexMember = principal("gina", { roles: [[OTHER_ORG, "member"]] });
/** Ana, a User of no Organization, and her own personal Vault's groups (owned-resources 04). */
const ana = principal("ana");
const anasGroup = vault(null, { ownerUser: "ana" });
const anasDefault = vault(null, { ownerUser: "ana", isDefault: true });
const globexGuest = principal("otto", { roles: [[OTHER_ORG, "guest"]] });
const ownersVault = vault(null);
const orgVault = vault(organization);
const archivedOrgVault = vault(archivedOrganization);
// Grants ticket 07: groups lent by active Grants to Acme, Globex, Grace's Personal space or an
// archived Acme.
const anasLentToAcme = vault(null, { ownerUser: "ana", lentTo: [organization] });
const ownersLentToAcme = vault(null, { lentTo: [organization] });
const acmesLentToGlobex = vault(organization, { lentTo: [otherOrganization] });
const anasLentToGracesPersonal = vault(null, { ownerUser: "ana", lentTo: [personalOf("grace")] });
const anasLentToArchivedAcme = vault(null, { ownerUser: "ana", lentTo: [archivedOrganization] });

// Grants: Grace's machine lent to Acme, or to Linus's Personal space.
const toAcme: AccessPolicy.GrantResource = {
  kind: "grant",
  lender: { kind: "user", userId: UserId.make("grace") },
  target: organization,
  targetKnown: true,
};
const toLinus: AccessPolicy.GrantResource = { ...toAcme, target: personalOf("linus") };
// Grants ticket 01: Acme's AI account lent to Linus's Personal space (Ada runs Acme).
const fromAcme: AccessPolicy.GrantResource = {
  kind: "grant",
  lender: { kind: "organization", space: organization },
  target: personalOf("linus"),
  targetKnown: true,
};

const allow = AccessPolicy.allow;
const deny = AccessPolicy.deny;

type Row = readonly [
  string,
  AccessPolicy.Principal,
  AccessPolicy.Action,
  AccessPolicy.Resource,
  AccessPolicy.Decision,
];

// One row per rule. Later tickets add rows (and actions), never a new suite.
const rows: ReadonlyArray<Row> = [
  // The Owner holds every permission.
  ["Owner views an Organization", owner, "space.view", organization, allow],
  ["Owner views another User's Personal space", owner, "space.view", personalOf("grace"), allow],
  ["Owner creates a Thread anywhere", owner, "thread.create", organization, allow],
  ["Owner creates a Project in an Organization", owner, "project.create", organization, allow],
  [
    "Owner creates in their own Personal space",
    owner,
    "project.create",
    personalOf("owner"),
    allow,
  ],
  ["Owner creates an Organization", owner, "organization.create", AccessPolicy.installation, allow],

  // Organizations, by Role.
  ["Admin views", admin, "space.view", organization, allow],
  ["Member views", member, "space.view", organization, allow],
  ["Guest views", guest, "space.view", organization, allow],
  ["non-Member cannot view", outsider, "space.view", organization, deny("not-a-member")],
  ["Admin creates Threads", admin, "thread.create", organization, allow],
  ["Member creates Threads", member, "thread.create", organization, allow],
  ["Guest creates Threads", guest, "thread.create", organization, allow],
  [
    "non-Member cannot create Threads",
    outsider,
    "thread.create",
    organization,
    deny("not-a-member"),
  ],
  ["Admin creates Projects", admin, "project.create", organization, allow],
  ["Member creates Projects", member, "project.create", organization, allow],
  ["Guest cannot create Projects", guest, "project.create", organization, deny("role-not-allowed")],
  [
    "non-Member cannot create Projects",
    outsider,
    "project.create",
    organization,
    deny("not-a-member"),
  ],

  // Any active User creates Organizations (ticket 18); a disabled or removed one does not.
  ["Admin creates Organizations", admin, "organization.create", AccessPolicy.installation, allow],
  ["Member creates Organizations", member, "organization.create", AccessPolicy.installation, allow],
  ["Guest creates Organizations", guest, "organization.create", AccessPolicy.installation, allow],
  [
    "a User in no Organization creates Organizations",
    personalCreator,
    "organization.create",
    AccessPolicy.installation,
    allow,
  ],
  [
    "a disabled or removed User creates no Organization",
    disabledMember,
    "organization.create",
    AccessPolicy.installation,
    deny("user-inactive"),
  ],
  [
    "an Organization is created on the Installation, not in a Space",
    member,
    "organization.create",
    organization,
    deny("wrong-resource"),
  ],

  // Personal spaces: every User always has theirs, private to them; no permission is involved.
  [
    "a User with no Organization views their own Personal space",
    personalCreator,
    "space.view",
    personalOf("grace"),
    allow,
  ],
  [
    "a Member of an Organization views their own Personal space too",
    member,
    "space.view",
    personalOf("grace"),
    allow,
  ],
  [
    "a disabled User does not reach their own Personal space",
    disabledMember,
    "space.view",
    personalOf("grace"),
    deny("user-inactive"),
  ],
  [
    "a User does not reach someone else's Personal space",
    principal("ada"),
    "space.view",
    personalOf("grace"),
    deny("not-your-personal-space"),
  ],
  [
    "the Owner reads another User's Personal space but starts no Thread there",
    owner,
    "thread.create",
    personalOf("grace"),
    deny("personal-space-read-only"),
  ],
  [
    "the Owner creates no Project in another User's Personal space",
    owner,
    "project.create",
    personalOf("grace"),
    deny("personal-space-read-only"),
  ],
  [
    "a User cannot view someone else's Personal space",
    admin,
    "space.view",
    personalOf("grace"),
    deny("not-your-personal-space"),
  ],
  [
    "a Member creates Threads in their own Personal space",
    member,
    "thread.create",
    personalOf("grace"),
    allow,
  ],
  [
    "a User creates Threads in their own Personal space",
    personalCreator,
    "thread.create",
    personalOf("grace"),
    allow,
  ],
  [
    "a User creates Projects in their own Personal space",
    personalCreator,
    "project.create",
    personalOf("grace"),
    allow,
  ],
  [
    "a User creates nothing in another User's Personal space",
    personalCreator,
    "thread.create",
    personalOf("ada"),
    deny("not-your-personal-space"),
  ],

  // Archived Organizations and frozen Personal spaces take nothing new, not even from the Owner.
  [
    "Members no longer see an archived Organization",
    member,
    "space.view",
    archivedOrganization,
    deny("space-archived"),
  ],
  [
    "the Owner still sees an archived Organization",
    owner,
    "space.view",
    archivedOrganization,
    allow,
  ],
  [
    "nobody creates Threads in an archived Organization",
    owner,
    "thread.create",
    archivedOrganization,
    deny("space-archived"),
  ],
  [
    "nobody creates Projects in an archived Organization",
    admin,
    "project.create",
    archivedOrganization,
    deny("space-archived"),
  ],
  [
    "nobody creates in a frozen Personal space",
    owner,
    "thread.create",
    { ...personalOf("grace"), frozen: true },
    deny("space-frozen"),
  ],

  // Invitations: Admins invite Members and Guests; only the Owner invites Admins.
  ["Owner invites to an Organization", owner, "invitation.create", organization, allow],
  ["Admin invites Members and Guests", admin, "invitation.create", organization, allow],
  ["Member cannot invite", member, "invitation.create", organization, deny("role-not-allowed")],
  ["Guest cannot invite", guest, "invitation.create", organization, deny("role-not-allowed")],
  ["non-Member cannot invite", outsider, "invitation.create", organization, deny("not-a-member")],
  [
    "nobody adds the Owner to an archived Organization",
    admin,
    "membership.addOwner",
    archivedOrganization,
    deny("space-archived"),
  ],
  [
    "the Owner joins no archived Organization",
    owner,
    "membership.addOwner",
    archivedOrganization,
    deny("space-archived"),
  ],
  [
    "the Owner is added only to Organizations",
    owner,
    "membership.addOwner",
    personalOf("grace"),
    deny("wrong-resource"),
  ],
  ["Owner names Admins", owner, "admin.manage", organization, allow],
  ["Admin cannot name Admins", admin, "admin.manage", organization, deny("owner-only")],
  [
    "nobody invites into a Personal space, not even the Owner",
    owner,
    "invitation.create",
    personalOf("grace"),
    deny("wrong-resource"),
  ],
  [
    "nobody invites into an archived Organization",
    owner,
    "invitation.create",
    archivedOrganization,
    deny("space-archived"),
  ],
  [
    "the Owner lists and revokes Invitations, even of an archived Organization",
    owner,
    "invitation.manage",
    archivedOrganization,
    allow,
  ],
  ["Admin lists and revokes Invitations", admin, "invitation.manage", organization, allow],
  [
    "Member cannot list or revoke Invitations",
    member,
    "invitation.manage",
    organization,
    deny("role-not-allowed"),
  ],

  // Memberships: Admins manage Members and Guests, never Admins; only the Owner names Admins.
  ["Admin makes a Member a Guest", admin, "membership.changeRole", grace("guest"), allow],
  ["Admin makes a Guest a Member", admin, "membership.changeRole", linusAs("member"), allow],
  [
    "Admin cannot make anyone an Admin",
    admin,
    "membership.changeRole",
    grace("admin"),
    deny("owner-only"),
  ],
  [
    "Admin cannot demote another Admin",
    admin,
    "membership.changeRole",
    otherAdmin("member"),
    deny("owner-only"),
  ],
  ["Owner names an Admin", owner, "membership.changeRole", grace("admin"), allow],
  ["Owner demotes an Admin", owner, "membership.changeRole", otherAdmin("member"), allow],
  [
    "Member cannot change Roles",
    member,
    "membership.changeRole",
    linusAs("member"),
    deny("role-not-allowed"),
  ],
  ["Admin removes a Member", admin, "membership.remove", grace(), allow],
  [
    "Admin cannot remove another Admin",
    admin,
    "membership.remove",
    otherAdmin(),
    deny("owner-only"),
  ],
  ["Owner removes an Admin", owner, "membership.remove", otherAdmin(), allow],
  ["Guest cannot remove anyone", guest, "membership.remove", grace(), deny("role-not-allowed")],
  ["non-Member cannot remove anyone", outsider, "membership.remove", grace(), deny("not-a-member")],
  [
    "nobody changes Roles in an archived Organization but the Owner",
    admin,
    "membership.remove",
    grace({ space: archivedOrganization }),
    deny("space-archived"),
  ],
  ["a Member leaves", member, "membership.leave", grace(), allow],
  ["an Admin leaves", admin, "membership.leave", membership("ada", "admin"), allow],
  [
    "a Member leaves even an archived Organization",
    member,
    "membership.leave",
    grace({ space: archivedOrganization }),
    allow,
  ],
  ["nobody leaves for someone else", admin, "membership.leave", grace(), deny("not-yours")],
  // A reset link takes the account over, so only the Owner issues one.
  [
    "Admin cannot issue a Member's reset link",
    admin,
    "membership.resetLink",
    grace(),
    deny("owner-only"),
  ],
  [
    "Admin cannot issue a Guest's reset link",
    admin,
    "membership.resetLink",
    linusAs(),
    deny("owner-only"),
  ],
  [
    "Admin cannot issue another Admin's reset link",
    admin,
    "membership.resetLink",
    otherAdmin(),
    deny("owner-only"),
  ],
  ["Owner issues anyone's reset link", owner, "membership.resetLink", otherAdmin(), allow],
  [
    "Member cannot issue reset links",
    member,
    "membership.resetLink",
    linusAs(),
    deny("role-not-allowed"),
  ],
  // Ticket 05: a Membership a Keycloak group manages changes only in Keycloak, for everyone.
  [
    "Admin cannot change a managed Member's Role",
    admin,
    "membership.changeRole",
    managedGrace("guest"),
    deny("managed-by-keycloak"),
  ],
  [
    "Owner cannot change a managed Member's Role",
    owner,
    "membership.changeRole",
    managedGrace("admin"),
    deny("managed-by-keycloak"),
  ],
  [
    "Admin cannot remove a managed Member",
    admin,
    "membership.remove",
    managedGrace(),
    deny("managed-by-keycloak"),
  ],
  [
    "Owner cannot remove a managed Member",
    owner,
    "membership.remove",
    managedGrace(),
    deny("managed-by-keycloak"),
  ],
  [
    "a managed Admin cannot leave",
    admin,
    "membership.leave",
    managedAda,
    deny("managed-by-keycloak"),
  ],
  [
    "Owner still issues a managed Member's reset link",
    owner,
    "membership.resetLink",
    managedGrace(),
    allow,
  ],
  [
    "Memberships exist only in Organizations",
    owner,
    "membership.remove",
    grace({ space: personalOf("grace") }),
    deny("wrong-resource"),
  ],

  // Role table, Threads: only the creator continues one, not even an Admin.
  ["Admin continues their own Thread", admin, "thread.continue", adasThread, allow],
  ["Member continues their own Thread", member, "thread.continue", gracesThread, allow],
  ["Guest continues their own Thread", guest, "thread.continue", linusThread, allow],
  [
    "Admin cannot continue another's Thread",
    admin,
    "thread.continue",
    gracesThread,
    deny("not-yours"),
  ],
  [
    "Member cannot continue another's Thread",
    member,
    "thread.continue",
    adasThread,
    deny("not-yours"),
  ],
  [
    "Guest cannot continue another's Thread",
    guest,
    "thread.continue",
    gracesThread,
    deny("not-yours"),
  ],
  [
    "not even the Owner continues another's Thread",
    owner,
    "thread.continue",
    gracesThread,
    deny("not-yours"),
  ],
  [
    "the Owner continues their own Thread",
    owner,
    "thread.continue",
    owned("thread", "owner"),
    allow,
  ],
  ["the Owner archives anyone's Thread", owner, "thread.archive", gracesThread, allow],
  // Pins, settling, snoozes and tags are shared Thread state: the creator's or an Admin's.
  ["Member organizes their own Thread", member, "thread.organize", gracesThread, allow],
  ["Admin organizes another's Thread", admin, "thread.organize", gracesThread, allow],
  [
    "Member cannot organize another's Thread",
    member,
    "thread.organize",
    adasThread,
    deny("not-yours"),
  ],
  [
    "Guest cannot organize another's Thread",
    guest,
    "thread.organize",
    gracesThread,
    deny("not-yours"),
  ],
  ["non-Member cannot continue", outsider, "thread.continue", gracesThread, deny("not-a-member")],
  [
    "nobody continues a Thread in an archived Organization",
    owner,
    "thread.continue",
    owned("thread", "grace", { space: archivedOrganization }),
    deny("space-archived"),
  ],

  // Archiving (and restoring): one's own; Admins also others'. Guests own no Projects.
  ["Admin archives their own Thread", admin, "thread.archive", adasThread, allow],
  ["Member archives their own Thread", member, "thread.archive", gracesThread, allow],
  ["Guest archives their own Thread", guest, "thread.archive", linusThread, allow],
  ["Admin archives another's Thread", admin, "thread.archive", gracesThread, allow],
  [
    "Member cannot archive another's Thread",
    member,
    "thread.archive",
    adasThread,
    deny("not-yours"),
  ],
  [
    "Guest cannot archive another's Thread",
    guest,
    "thread.archive",
    gracesThread,
    deny("not-yours"),
  ],
  ["Admin archives their own Project", admin, "project.archive", adasProject, allow],
  ["Member archives their own Project", member, "project.archive", gracesProject, allow],
  [
    "Guest cannot archive a Project, even one they created",
    guest,
    "project.archive",
    owned("project", "linus"),
    deny("role-not-allowed"),
  ],
  ["Admin archives another's Project", admin, "project.archive", gracesProject, allow],
  [
    "Member cannot archive another's Project",
    member,
    "project.archive",
    adasProject,
    deny("not-yours"),
  ],
  [
    "Guest cannot archive another's Project",
    guest,
    "project.archive",
    gracesProject,
    deny("not-yours"),
  ],
  ["Member changes their own Project", member, "project.manage", gracesProject, allow],
  [
    "Member cannot change another's Project",
    member,
    "project.manage",
    adasProject,
    deny("not-yours"),
  ],
  ["Admin changes another's Project", admin, "project.manage", gracesProject, allow],
  ["the Owner archives anything", owner, "project.archive", gracesProject, allow],

  // Stopping a running Thread: one's own; Admins also others'.
  ["Member stops their own Thread", member, "thread.stop", gracesThread, allow],
  ["Guest stops their own Thread", guest, "thread.stop", linusThread, allow],
  ["Admin stops another's Thread", admin, "thread.stop", gracesThread, allow],
  ["Member cannot stop another's Thread", member, "thread.stop", adasThread, deny("not-yours")],
  ["Guest cannot stop another's Thread", guest, "thread.stop", gracesThread, deny("not-yours")],

  // Permanent deletion: Admins, and only what is archived.
  ["Admin deletes an archived Thread", admin, "thread.delete", archivedGracesThread, allow],
  ["Admin deletes an archived Project", admin, "project.delete", archivedGracesProject, allow],
  [
    "Admin cannot delete a Thread that is not archived",
    admin,
    "thread.delete",
    gracesThread,
    deny("not-archived"),
  ],
  [
    "Member cannot delete, even their own archived Thread",
    member,
    "thread.delete",
    archivedGracesThread,
    deny("role-not-allowed"),
  ],
  [
    "Guest cannot delete",
    guest,
    "thread.delete",
    owned("thread", "linus", { archived: true }),
    deny("role-not-allowed"),
  ],
  [
    "Member cannot delete their own archived Project",
    member,
    "project.delete",
    archivedGracesProject,
    deny("role-not-allowed"),
  ],
  ["the Owner deletes anything", owner, "thread.delete", gracesThread, allow],

  // A Personal space's User runs it; others (but the Owner) do not reach it.
  [
    "a User continues their Thread in their Personal space",
    personalCreator,
    "thread.continue",
    owned("thread", "grace", { space: personalOf("grace") }),
    allow,
  ],
  [
    "a User archives in their Personal space",
    personalCreator,
    "project.archive",
    owned("project", "grace", { space: personalOf("grace") }),
    allow,
  ],
  [
    "a User deletes what is archived in their Personal space",
    personalCreator,
    "thread.delete",
    owned("thread", "grace", { space: personalOf("grace"), archived: true }),
    allow,
  ],
  [
    "nobody else acts in a Personal space",
    admin,
    "thread.stop",
    owned("thread", "grace", { space: personalOf("grace") }),
    deny("not-your-personal-space"),
  ],
  [
    "a Member continues their Thread in their own Personal space",
    member,
    "thread.continue",
    owned("thread", "grace", { space: personalOf("grace") }),
    allow,
  ],
  // The Owner only reads another User's Personal space: nothing there is theirs to change.
  ...(
    [
      ["thread.continue", owned("thread", "grace", { space: personalOf("grace") })],
      ["thread.archive", owned("thread", "grace", { space: personalOf("grace") })],
      ["thread.organize", owned("thread", "grace", { space: personalOf("grace") })],
      ["thread.stop", owned("thread", "grace", { space: personalOf("grace") })],
      ["thread.delete", owned("thread", "grace", { space: personalOf("grace"), archived: true })],
      ["project.archive", owned("project", "grace", { space: personalOf("grace") })],
      ["project.manage", owned("project", "grace", { space: personalOf("grace") })],
      ["project.delete", owned("project", "grace", { space: personalOf("grace"), archived: true })],
    ] as const
  ).map(
    ([action, item]) =>
      [
        `the Owner cannot ${action} in another User's Personal space`,
        owner,
        action,
        item,
        deny("personal-space-read-only"),
      ] as const,
  ),
  [
    "the Owner archives in their own Personal space",
    owner,
    "thread.archive",
    owned("thread", "grace", { space: personalOf("owner") }),
    allow,
  ],
  [
    "the Owner deletes in their own Personal space",
    owner,
    "project.delete",
    owned("project", "owner", { space: personalOf("owner") }),
    allow,
  ],
  ["Thread rules need a Thread", member, "thread.continue", organization, deny("wrong-resource")],

  // Guest links: Admins, only in Organizations; never from a Personal space.
  ["Admin creates a guest link", admin, "guestLink.create", organization, allow],
  [
    "Member cannot create a guest link",
    member,
    "guestLink.create",
    organization,
    deny("role-not-allowed"),
  ],
  [
    "Guest cannot create a guest link",
    guest,
    "guestLink.create",
    organization,
    deny("role-not-allowed"),
  ],
  [
    "the Owner creates a guest link in an Organization",
    owner,
    "guestLink.create",
    organization,
    allow,
  ],
  [
    "no guest link from a Personal space, not even the Owner's",
    owner,
    "guestLink.create",
    personalOf("owner"),
    deny("wrong-resource"),
  ],
  [
    "no guest link from a Personal space by its own User",
    personalCreator,
    "guestLink.create",
    personalOf("grace"),
    deny("wrong-resource"),
  ],
  [
    "no Invitation into a Personal space by its own User",
    personalCreator,
    "invitation.create",
    personalOf("grace"),
    deny("wrong-resource"),
  ],
  [
    "no Invitations to manage in a Personal space, not even the Owner's",
    owner,
    "invitation.manage",
    personalOf("grace"),
    deny("wrong-resource"),
  ],
  [
    "no guest link from an archived Organization",
    admin,
    "guestLink.create",
    archivedOrganization,
    deny("space-archived"),
  ],

  // Installation permissions: only the Owner lists Users and grants or revokes them.
  [
    "the Owner grants and revokes Installation permissions",
    owner,
    "installationPermission.manage",
    AccessPolicy.installation,
    allow,
  ],
  [
    "an Admin cannot grant Installation permissions",
    admin,
    "installationPermission.manage",
    AccessPolicy.installation,
    deny("owner-only"),
  ],
  [
    "a User holding a permission cannot grant it",
    personalCreator,
    "installationPermission.manage",
    AccessPolicy.installation,
    deny("owner-only"),
  ],

  // Disabling and removing Users: only the Owner, never the Owner themselves.
  ["the Owner disables a User", owner, "user.disable", userTarget("grace"), allow],
  ["the Owner removes a User", owner, "user.remove", userTarget("grace"), allow],
  [
    "nobody disables the Owner",
    owner,
    "user.disable",
    userTarget("owner", true),
    deny("owner-protected"),
  ],
  [
    "nobody removes the Owner",
    owner,
    "user.remove",
    userTarget("owner", true),
    deny("owner-protected"),
  ],
  [
    "an Admin cannot disable a User",
    admin,
    "user.disable",
    userTarget("grace"),
    deny("owner-only"),
  ],
  ["a Member cannot remove a User", member, "user.remove", userTarget("ada"), deny("owner-only")],
  ["User rules need a User", owner, "user.remove", organization, deny("wrong-resource")],

  // A disabled or removed User may do nothing, though their Memberships remain.
  [
    "a disabled Member no longer views",
    disabledMember,
    "space.view",
    organization,
    deny("user-inactive"),
  ],
  [
    "a disabled Member continues not even their own Thread",
    disabledMember,
    "thread.continue",
    gracesThread,
    deny("user-inactive"),
  ],
  [
    "a disabled Admin's guest link stops",
    { ...admin, inactive: true },
    "guestLink.create",
    organization,
    deny("user-inactive"),
  ],

  // A removed User's Personal space: frozen, read by the Owner, who may only delete from it.
  ["the Owner reads a frozen Personal space", owner, "space.view", frozenPersonal, allow],
  [
    "the Owner deletes a Thread from a frozen Personal space without archiving it",
    owner,
    "thread.delete",
    owned("thread", "grace", { space: frozenPersonal }),
    allow,
  ],
  [
    "the Owner deletes a Project from a frozen Personal space",
    owner,
    "project.delete",
    owned("project", "grace", { space: frozenPersonal }),
    allow,
  ],
  [
    "the Owner stops a running Thread in a frozen Personal space",
    owner,
    "thread.stop",
    owned("thread", "grace", { space: frozenPersonal }),
    allow,
  ],
  [
    "the Owner archives nothing in a frozen Personal space",
    owner,
    "project.archive",
    owned("project", "grace", { space: frozenPersonal }),
    deny("personal-space-read-only"),
  ],
  [
    "the Owner continues nothing in a frozen Personal space",
    owner,
    "thread.continue",
    owned("thread", "grace", { space: frozenPersonal }),
    deny("personal-space-read-only"),
  ],
  [
    "the Owner starts no Thread in a frozen Personal space",
    owner,
    "thread.create",
    frozenPersonal,
    deny("space-frozen"),
  ],
  // An Organization's lifecycle is the Owner's: archive, restore, and delete once archived.
  ["the Owner archives an Organization", owner, "organization.archive", organization, allow],
  [
    "the Owner restores an archived Organization",
    owner,
    "organization.restore",
    archivedOrganization,
    allow,
  ],
  [
    "the Owner deletes an archived Organization",
    owner,
    "organization.delete",
    archivedOrganization,
    allow,
  ],
  [
    "not even the Owner deletes an Organization that is not archived",
    owner,
    "organization.delete",
    organization,
    deny("not-archived"),
  ],
  ["an Admin cannot archive", admin, "organization.archive", organization, deny("owner-only")],
  [
    "an Admin cannot restore",
    admin,
    "organization.restore",
    archivedOrganization,
    deny("owner-only"),
  ],
  [
    "an Admin cannot delete",
    admin,
    "organization.delete",
    archivedOrganization,
    deny("owner-only"),
  ],
  [
    "a Personal space is not archived like an Organization",
    owner,
    "organization.archive",
    personalOf("grace"),
    deny("wrong-resource"),
  ],

  // Moving a Project: Admin (or its Personal space's User) in the origin and in the destination.
  [
    "an Admin of both moves between them",
    adminOfBoth,
    "project.move",
    move(organization, otherOrganization),
    allow,
  ],
  [
    "an Admin of the origin who is a Member of the destination cannot",
    adminHereMemberThere,
    "project.move",
    move(organization, otherOrganization),
    deny("role-not-allowed"),
  ],
  [
    "a Member of the origin cannot, even as Admin of the destination",
    adminHereMemberThere,
    "project.move",
    move(otherOrganization, organization),
    deny("role-not-allowed"),
  ],
  [
    "nobody moves into an Organization they are not in",
    admin,
    "project.move",
    move(organization, otherOrganization),
    deny("not-a-member"),
  ],
  [
    "a User moves their Project from their Personal space into an Organization they run",
    personalAdmin,
    "project.move",
    move(personalOf("grace"), organization),
    allow,
  ],
  ["and back", personalAdmin, "project.move", move(organization, personalOf("grace")), allow],
  [
    "not out of someone else's Personal space",
    admin,
    "project.move",
    move(personalOf("grace"), organization),
    deny("not-your-personal-space"),
  ],
  [
    "the Owner moves between Organizations",
    owner,
    "project.move",
    move(organization, otherOrganization),
    allow,
  ],
  [
    "the Owner moves out of their own Personal space",
    owner,
    "project.move",
    move(personalOf("owner"), organization),
    allow,
  ],
  [
    "not even the Owner moves into another User's Personal space",
    owner,
    "project.move",
    move(organization, personalOf("grace")),
    deny("personal-space-read-only"),
  ],
  [
    "not even the Owner moves out of another User's Personal space",
    owner,
    "project.move",
    move(personalOf("grace"), organization),
    deny("personal-space-read-only"),
  ],
  [
    "the Owner moves out of a removed User's frozen Personal space, which was handed to them",
    owner,
    "project.move",
    move({ ...personalOf("grace"), frozen: true }, organization),
    allow,
  ],
  [
    "nobody moves into a frozen Personal space",
    owner,
    "project.move",
    move(organization, { ...personalOf("owner"), frozen: true }),
    deny("space-frozen"),
  ],
  [
    "nobody moves into an archived Organization",
    owner,
    "project.move",
    move(otherOrganization, archivedOrganization),
    deny("space-archived"),
  ],
  [
    "the Owner rescues a Project from an archived Organization",
    owner,
    "project.move",
    move(archivedOrganization, otherOrganization),
    allow,
  ],
  [
    "an Admin cannot move out of an archived Organization",
    adminOfBoth,
    "project.move",
    move(archivedOrganization, otherOrganization),
    deny("space-archived"),
  ],
  [
    "a move to the same Space is no move",
    owner,
    "project.move",
    move(organization, organization),
    deny("wrong-resource"),
  ],
  [
    "a move is decided on its origin and destination",
    owner,
    "project.move",
    organization,
    deny("wrong-resource"),
  ],
  // Environments (owned-resources 06): every active User joins their own machines, with no
  // Installation permission, and a personal one is its owner's alone.
  ["Owner registers a machine", owner, "environment.register", AccessPolicy.installation, allow],
  [
    "an Admin registers their own machine",
    admin,
    "environment.register",
    AccessPolicy.installation,
    allow,
  ],
  [
    "a Member with no permission registers their own machine",
    member,
    "environment.register",
    AccessPolicy.installation,
    allow,
  ],
  [
    "a User in no Organization registers their own machine",
    personalCreator,
    "environment.register",
    AccessPolicy.installation,
    allow,
  ],
  [
    "a Guest registers their own machine",
    guest,
    "environment.register",
    AccessPolicy.installation,
    allow,
  ],
  [
    "a disabled User registers nothing",
    disabledMember,
    "environment.register",
    AccessPolicy.installation,
    deny("user-inactive"),
  ],
  [
    "registering is decided on the Installation",
    member,
    "environment.register",
    organization,
    deny("wrong-resource"),
  ],
  ["a Member renames their own machine", member, "environment.rename", gracesLaptop, allow],
  ["a Member removes their own machine", member, "environment.remove", gracesLaptop, allow],
  [
    "a Member does not remove another User's machine",
    member,
    "environment.remove",
    ownersLaptop,
    deny("owner-only"),
  ],
  ["a Member uses the Hub machine", member, "environment.view", hubMachine, allow],
  [
    "a Member does not see the Owner's personal machine",
    member,
    "environment.view",
    ownersLaptop,
    deny("not-yours"),
  ],
  ["Owner sees their personal machine", owner, "environment.view", ownersLaptop, allow],
  ["a Member runs a Thread on the Hub machine", member, "environment.use", hubMachine, allow],
  ["Owner runs a Thread on their machine", owner, "environment.use", ownersLaptop, allow],
  [
    "a Member does not run a Thread on the Owner's machine",
    member,
    "environment.use",
    ownersLaptop,
    deny("not-yours"),
  ],
  [
    "Owner does not run a Thread on another User's machine",
    owner,
    "environment.use",
    gracesLaptop,
    deny("not-yours"),
  ],
  ["Owner sees another User's personal machine", owner, "environment.view", gracesLaptop, allow],
  ["Owner removes another User's machine", owner, "environment.remove", gracesLaptop, allow],
  [
    "a Member does not see another Member's machine",
    principal("ada", { roles: [[ORG, "member"]] }),
    "environment.view",
    gracesLaptop,
    deny("not-yours"),
  ],
  ["a Member sees their own machine", member, "environment.view", gracesLaptop, allow],
  ["Owner renames their machine", owner, "environment.rename", ownersLaptop, allow],
  ["Owner renames the Hub machine", owner, "environment.rename", hubMachine, allow],
  ["Owner removes their machine", owner, "environment.remove", ownersLaptop, allow],
  ["nobody removes the Hub machine", owner, "environment.remove", hubMachine, deny("hub-machine")],
  [
    "an Admin does not rename the Hub machine",
    admin,
    "environment.rename",
    hubMachine,
    deny("owner-only"),
  ],
  [
    "a disabled User sees no Environment",
    disabledMember,
    "environment.view",
    hubMachine,
    deny("user-inactive"),
  ],
  [
    "an Environment action needs an Environment",
    owner,
    "environment.view",
    organization,
    deny("wrong-resource"),
  ],
  ["an Admin runs a Thread in the Sandbox", admin, "environment.use", acmeSandbox(ORG), allow],
  ["a Member runs a Thread in the Sandbox", member, "environment.use", acmeSandbox(ORG), allow],
  [
    "a Guest runs nothing in the Sandbox",
    guest,
    "environment.use",
    acmeSandbox(ORG),
    deny("role-not-allowed"),
  ],
  ["a Guest sees the Sandbox", guest, "environment.view", acmeSandbox(ORG), allow],
  [
    "another Organization's Admin does not see the Sandbox",
    outsider,
    "environment.view",
    acmeSandbox(ORG),
    deny("not-a-member"),
  ],
  [
    "another Organization's Admin runs nothing there, even for their own Space",
    outsider,
    "environment.use",
    acmeSandbox(OTHER_ORG),
    deny("other-space"),
  ],
  [
    "a Sandbox runs no Thread of another Space, even its Members'",
    personalAdmin,
    "environment.use",
    acmeSandbox(personalOf("grace").id),
    deny("other-space"),
  ],
  [
    "a Sandbox runs a Thread only for a known Space",
    member,
    "environment.use",
    acmeSandbox(undefined),
    deny("other-space"),
  ],
  [
    "nothing runs in an archived Organization's Sandbox",
    owner,
    "environment.use",
    { ...acmeSandbox(ORG), space: archivedOrganization },
    deny("space-archived"),
  ],
  [
    "Owner runs a Thread in any Organization's Sandbox",
    owner,
    "environment.use",
    acmeSandbox(ORG),
    allow,
  ],
  [
    "a User runs their Personal space's Sandbox",
    personalCreator,
    "environment.use",
    personalSandbox("grace"),
    allow,
  ],
  [
    "Owner sees another User's Personal Sandbox but runs nothing there",
    owner,
    "environment.use",
    personalSandbox("grace"),
    deny("personal-space-read-only"),
  ],
  ["Owner sees every Sandbox", owner, "environment.view", personalSandbox("grace"), allow],
  [
    "a Sandbox is not renamed as a machine",
    owner,
    "environment.rename",
    acmeSandbox(ORG),
    deny("sandbox"),
  ],
  [
    "a Sandbox is not removed as a machine",
    owner,
    "environment.remove",
    acmeSandbox(ORG),
    deny("sandbox"),
  ],
  [
    "an Admin does not remove the Sandbox",
    admin,
    "environment.remove",
    acmeSandbox(ORG),
    deny("owner-only"),
  ],
  ["Owner sees every Sandbox's use and limits", owner, "sandbox.inspect", acmeSandbox(ORG), allow],
  [
    "an Admin sees their Sandbox's use and limits",
    admin,
    "sandbox.inspect",
    acmeSandbox(ORG),
    allow,
  ],
  [
    "a Member does not see the Sandbox's use and limits",
    member,
    "sandbox.inspect",
    acmeSandbox(ORG),
    deny("role-not-allowed"),
  ],
  [
    "another Organization's Admin does not see its use",
    outsider,
    "sandbox.inspect",
    acmeSandbox(ORG),
    deny("not-a-member"),
  ],
  [
    "a User sees their Personal space's Sandbox use",
    personalCreator,
    "sandbox.inspect",
    personalSandbox("grace"),
    allow,
  ],
  [
    "Owner starts, stops and limits any Sandbox",
    owner,
    "sandbox.manage",
    personalSandbox("grace"),
    allow,
  ],
  [
    "an Admin does not start, stop or limit their Sandbox",
    admin,
    "sandbox.manage",
    acmeSandbox(ORG),
    deny("owner-only"),
  ],
  ["a Sandbox action needs a Sandbox", owner, "sandbox.manage", hubMachine, deny("wrong-resource")],
  [
    "a disabled Admin sees no Sandbox use",
    disabledMember,
    "sandbox.inspect",
    acmeSandbox(ORG),
    deny("user-inactive"),
  ],
  // The master key that encrypts every secret: only the Owner backs it up (spec 5 «Vaults»).
  ["Owner backs up the master key", owner, "masterKey.backup", AccessPolicy.installation, allow],
  [
    "an Admin does not back up the master key",
    admin,
    "masterKey.backup",
    AccessPolicy.installation,
    deny("owner-only"),
  ],
  [
    "a Member does not back up the master key",
    member,
    "masterKey.backup",
    AccessPolicy.installation,
    deny("owner-only"),
  ],
  [
    "a Guest does not back up the master key",
    guest,
    "masterKey.backup",
    AccessPolicy.installation,
    deny("owner-only"),
  ],
  [
    "a User in no Organization does not back up the master key",
    personalCreator,
    "masterKey.backup",
    AccessPolicy.installation,
    deny("owner-only"),
  ],
  [
    "the master key is backed up on the Installation, not a Space",
    owner,
    "masterKey.backup",
    organization,
    deny("wrong-resource"),
  ],
  // Who may sign in at all: the sign-in settings are the Owner's alone (Keycloak sign-in, 01).
  [
    "Owner manages the sign-in settings",
    owner,
    "signInSettings.manage",
    AccessPolicy.installation,
    allow,
  ],
  ...(
    [
      ["an Admin", admin],
      ["a Member", member],
      ["a Guest", guest],
      ["a User in no Organization", personalCreator],
    ] as const
  ).map(
    ([who, principal]) =>
      [
        `${who} does not manage the sign-in settings`,
        principal,
        "signInSettings.manage",
        AccessPolicy.installation,
        deny("owner-only"),
      ] as const,
  ),
  [
    "the sign-in settings are the Installation's, not a Space's",
    owner,
    "signInSettings.manage",
    organization,
    deny("wrong-resource"),
  ],
  // Issue #27: whether the Owner lists other Users' Personal spaces is the Owner's alone.
  [
    "Owner manages the Platform settings",
    owner,
    "platformSettings.manage",
    AccessPolicy.installation,
    allow,
  ],
  ...(
    [
      ["an Admin", admin],
      ["a Member", member],
      ["a Guest", guest],
    ] as const
  ).map(
    ([who, principal]) =>
      [
        `${who} does not manage the Platform settings`,
        principal,
        "platformSettings.manage",
        AccessPolicy.installation,
        deny("owner-only"),
      ] as const,
  ),
  // Makita ticket 01: the bot's GitHub account, its token and «Stop all Makita work».
  [
    "Owner manages Makita's account",
    owner,
    "makita.manageAccount",
    AccessPolicy.installation,
    allow,
  ],
  ...(
    [
      ["an Admin", admin],
      ["a Member", member],
      ["a Guest", guest],
      ["a User in no Organization", personalCreator],
    ] as const
  ).map(
    ([who, principal]) =>
      [
        `${who} does not manage Makita's account`,
        principal,
        "makita.manageAccount",
        AccessPolicy.installation,
        deny("owner-only"),
      ] as const,
  ),
  [
    "Makita's account is the Installation's, not a Space's",
    owner,
    "makita.manageAccount",
    organization,
    deny("wrong-resource"),
  ],
  // Makita ticket 08: a linked GitHub account is its own User's; the Owner may only unlink it.
  [
    "a User manages their own GitHub link",
    member,
    "githubIdentity.manage",
    { kind: "github-identity", userId: member.userId },
    allow,
  ],
  [
    "a User does not read another's GitHub link",
    admin,
    "githubIdentity.manage",
    { kind: "github-identity", userId: member.userId },
    deny("not-yours"),
  ],
  [
    "the Owner does not read another's GitHub link",
    owner,
    "githubIdentity.manage",
    { kind: "github-identity", userId: member.userId },
    deny("not-yours"),
  ],
  [
    "a User unlinks their own GitHub account",
    guest,
    "githubIdentity.unlink",
    { kind: "github-identity", userId: guest.userId },
    allow,
  ],
  [
    "the Owner unlinks anyone's GitHub account",
    owner,
    "githubIdentity.unlink",
    { kind: "github-identity", userId: member.userId },
    allow,
  ],
  [
    "an Admin does not unlink a Member's GitHub account",
    admin,
    "githubIdentity.unlink",
    { kind: "github-identity", userId: member.userId },
    deny("not-yours"),
  ],
  [
    "a GitHub link is decided on its User only",
    member,
    "githubIdentity.manage",
    organization,
    deny("wrong-resource"),
  ],
  // Makita ticket 02: «may use Makita», the Owner's row per User and Space.
  ["a Member with the Owner's row uses Makita", member, "makita.use", makita(organization), allow],
  ["an Admin with the Owner's row uses Makita", admin, "makita.use", makita(organization), allow],
  [
    "a Member without the row does not use Makita",
    member,
    "makita.use",
    makita(organization, false),
    deny("makita-not-permitted"),
  ],
  [
    "an Admin without the row does not use Makita",
    admin,
    "makita.use",
    makita(organization, false),
    deny("makita-not-permitted"),
  ],
  [
    "a Guest never uses Makita, even with a row",
    guest,
    "makita.use",
    makita(organization),
    deny("role-not-allowed"),
  ],
  [
    "a row in a Space one has left takes no effect",
    outsider,
    "makita.use",
    makita(organization),
    deny("not-a-member"),
  ],
  [
    "a row in Acme says nothing of another Organization",
    member,
    "makita.use",
    makita(otherOrganization),
    deny("not-a-member"),
  ],
  [
    "a User with the row uses Makita in their own Personal space",
    personalCreator,
    "makita.use",
    makita(personalOf("grace")),
    allow,
  ],
  [
    "a User without the row does not use Makita in their own Personal space",
    personalCreator,
    "makita.use",
    makita(personalOf("grace"), false),
    deny("makita-not-permitted"),
  ],
  [
    "nobody uses Makita in someone else's Personal space",
    admin,
    "makita.use",
    makita(personalOf("grace")),
    deny("not-your-personal-space"),
  ],
  ["the Owner uses Makita with no row", owner, "makita.use", makita(organization, false), allow],
  [
    "the Owner uses Makita in their own Personal space",
    owner,
    "makita.use",
    makita(personalOf("owner"), false),
    allow,
  ],
  [
    "the Owner does not use Makita in another User's Personal space",
    owner,
    "makita.use",
    makita(personalOf("grace"), false),
    deny("personal-space-read-only"),
  ],
  [
    "nobody uses Makita in an archived Organization",
    member,
    "makita.use",
    makita(archivedOrganization),
    deny("space-archived"),
  ],
  [
    "not even the Owner uses Makita in an archived Organization",
    owner,
    "makita.use",
    makita(archivedOrganization),
    deny("space-archived"),
  ],
  [
    "a disabled User does not use Makita",
    disabledMember,
    "makita.use",
    makita(organization),
    deny("user-inactive"),
  ],
  [
    "an Admin sees the Makita configurations of their Organization without the row",
    admin,
    "makita.view",
    makita(organization, false),
    allow,
  ],
  [
    "an Admin sees them in an archived Organization",
    admin,
    "makita.view",
    makita(archivedOrganization, false),
    allow,
  ],
  [
    "a Member with the row sees them, also once archived",
    member,
    "makita.view",
    makita(archivedOrganization),
    allow,
  ],
  [
    "a Member without the row does not see them",
    member,
    "makita.view",
    makita(organization, false),
    deny("makita-not-permitted"),
  ],
  [
    "a Guest does not see them",
    guest,
    "makita.view",
    makita(organization, false),
    deny("role-not-allowed"),
  ],
  [
    "nobody sees another Organization's",
    outsider,
    "makita.view",
    makita(organization),
    deny("not-a-member"),
  ],
  [
    "the Owner sees every Space's, another User's Personal space too",
    owner,
    "makita.view",
    makita(personalOf("grace"), false),
    allow,
  ],
  [
    "Makita is decided on a Makita Space, not a bare Space",
    owner,
    "makita.use",
    organization,
    deny("wrong-resource"),
  ],
  [
    "a Makita Space decides nothing else",
    owner,
    "space.view",
    makita(organization),
    deny("wrong-resource"),
  ],
  // Makita ticket 03: one configuration, made by Grace (a Member of Acme with the row).
  ["its creator pauses a configuration", member, "makita.pause", gracesConfig(), allow],
  [
    "an Admin pauses a configuration of their Organization",
    admin,
    "makita.pause",
    gracesConfig(),
    allow,
  ],
  ["the Owner pauses any configuration", owner, "makita.pause", gracesConfig(), allow],
  [
    "a Guest does not pause someone else's configuration",
    guest,
    "makita.pause",
    gracesConfig(),
    deny("role-not-allowed"),
  ],
  [
    "nobody outside the Organization pauses it",
    outsider,
    "makita.pause",
    gracesConfig(),
    deny("not-a-member"),
  ],
  [
    "pausing holds in an archived Organization",
    admin,
    "makita.pause",
    gracesConfig({ space: archivedOrganization }),
    allow,
  ],
  ["its creator resumes it", member, "makita.resume", gracesConfig(), allow],
  [
    "an Admin does not resume someone else's configuration",
    admin,
    "makita.resume",
    gracesConfig(),
    deny("not-yours"),
  ],
  [
    "its creator does not resume what the Owner paused",
    member,
    "makita.resume",
    gracesConfig({ pausedByOwner: true }),
    deny("owner-only"),
  ],
  [
    "the Owner resumes what they paused",
    owner,
    "makita.resume",
    gracesConfig({ pausedByOwner: true }),
    allow,
  ],
  [
    "its creator does not resume it without the row",
    member,
    "makita.resume",
    gracesConfig({ permitted: false }),
    deny("makita-not-permitted"),
  ],
  [
    "nothing resumes in an archived Organization",
    owner,
    "makita.resume",
    gracesConfig({ space: archivedOrganization }),
    deny("space-archived"),
  ],
  ["its creator edits it", member, "makita.edit", gracesConfig(), allow],
  [
    "an Admin does not edit someone else's configuration",
    admin,
    "makita.edit",
    gracesConfig(),
    deny("not-yours"),
  ],
  [
    "the Owner does not edit someone else's configuration",
    owner,
    "makita.edit",
    gracesConfig(),
    deny("not-yours"),
  ],
  [
    "its creator does not edit it after losing the row",
    member,
    "makita.edit",
    gracesConfig({ permitted: false }),
    deny("makita-not-permitted"),
  ],
  ["its creator deletes it", member, "makita.delete", gracesConfig(), allow],
  ["the Owner deletes any configuration", owner, "makita.delete", gracesConfig(), allow],
  [
    "an Admin does not delete someone else's configuration",
    admin,
    "makita.delete",
    gracesConfig(),
    deny("not-yours"),
  ],
  [
    "its creator, gone from the Organization, no longer reaches it",
    { ...member, roles: new Map() },
    "makita.delete",
    gracesConfig(),
    deny("not-a-member"),
  ],
  // Makita ticket 11: approving a waiting push from the Hub is the Owner's alone.
  ["the Owner approves a waiting push", owner, "makita.approve", gracesConfig(), allow],
  [
    "its creator does not approve from the Hub",
    member,
    "makita.approve",
    gracesConfig(),
    deny("owner-only"),
  ],
  [
    "an Admin does not approve from the Hub",
    admin,
    "makita.approve",
    gracesConfig(),
    deny("owner-only"),
  ],
  [
    "nothing is approved in an archived Organization",
    owner,
    "makita.approve",
    gracesConfig({ space: archivedOrganization }),
    deny("space-archived"),
  ],
  [
    "a configuration decides nothing else",
    owner,
    "makita.use",
    gracesConfig(),
    deny("wrong-resource"),
  ],
  // Keycloak sign-in, ticket 04: a Platform invitation makes a User whatever the Registration
  // mode, so it is the Owner's alone, as the mode is.
  [
    "Owner manages Platform invitations",
    owner,
    "platformInvitation.manage",
    AccessPolicy.installation,
    allow,
  ],
  ...(
    [
      ["an Admin", admin],
      ["a Member", member],
      ["a Guest", guest],
      ["a User in no Organization", personalCreator],
    ] as const
  ).map(
    ([who, principal]) =>
      [
        `${who} does not manage Platform invitations`,
        principal,
        "platformInvitation.manage",
        AccessPolicy.installation,
        deny("owner-only"),
      ] as const,
  ),
  [
    "Platform invitations are the Installation's, not a Space's",
    owner,
    "platformInvitation.manage",
    organization,
    deny("wrong-resource"),
  ],
  // Vaults (spec 5 «Vaults», owned-resources 03): the Owner does all; an Organization's Admins
  // manage its groups and edit them without reading Secrets; its Members and Guests see names;
  // the Owner's `default` (the Main vault) is the Owner's alone.
  ...(
    [
      ["Owner", owner, ["vault.view", "vault.edit", "vault.manage", "vault.dangerousName"], []],
      ["Admin", admin, ["vault.view", "vault.edit", "vault.manage"], ["vault.dangerousName"]],
      ["Member", member, ["vault.view"], ["vault.edit", "vault.manage", "vault.dangerousName"]],
      ["Guest", guest, ["vault.view"], ["vault.edit", "vault.manage", "vault.dangerousName"]],
    ] as const
  ).flatMap(([who, actor, allowed, denied]) => [
    ...allowed.map((action): Row => [
      `${who}: ${action} on its Organization's Vault`,
      actor,
      action,
      orgVault,
      allow,
    ]),
    ...denied.map((action): Row => [
      `${who}: no ${action} on its Organization's Vault`,
      actor,
      action,
      orgVault,
      action === "vault.dangerousName" ? deny("owner-only") : deny("role-not-allowed"),
    ]),
  ]),
  ...(["vault.view", "vault.edit", "vault.manage", "vault.dangerousName"] as const).flatMap(
    (action): ReadonlyArray<Row> => [
      [
        `Owner: ${action} on the Main vault`,
        owner,
        action,
        mainVault,
        action === "vault.manage" ? deny("default-group") : allow,
      ],
      ...([admin, member, guest] as const).map((actor): Row => [
        `${actor.userId}: no ${action} on the Main vault`,
        actor,
        action,
        mainVault,
        action === "vault.manage" ? deny("default-group") : deny("owner-only"),
      ]),
      [
        `another Organization's Admin: no ${action}`,
        outsider,
        action,
        orgVault,
        action === "vault.dangerousName" ? deny("owner-only") : deny("not-a-member"),
      ],
    ],
  ),
  [
    "Admin: no edit in an archived Organization",
    admin,
    "vault.edit",
    archivedOrgVault,
    deny("space-archived"),
  ],
  ["Owner: edits in an archived Organization", owner, "vault.edit", archivedOrgVault, allow],
  // Owned-resources 03: a Vault per owner, of groups. An Organization's groups are its Admins'
  // (and the Owner's) to create, rename, archive and delete, never its `default`.
  ["Acme's Admin manages a named group of Acme", admin, "vault.manage", orgVault, allow],
  [
    "nobody manages a `default`, the Owner neither",
    owner,
    "vault.manage",
    orgDefault,
    deny("default-group"),
  ],
  ["nor Acme's Admin", admin, "vault.manage", orgDefault, deny("default-group")],
  ["Acme's Admin edits Acme's `default`", admin, "vault.edit", orgDefault, allow],
  ["Acme's Member sees Acme's `default`", member, "vault.view", orgDefault, allow],
  [
    "Globex's Admin does not manage Acme's",
    outsider,
    "vault.manage",
    orgVault,
    deny("not-a-member"),
  ],
  [
    "Globex's Member does not see Acme's",
    globexMember,
    "vault.view",
    orgVault,
    deny("not-a-member"),
  ],
  ["Globex's Guest does not see Acme's", globexGuest, "vault.view", orgVault, deny("not-a-member")],
  [
    "Acme's Admin does not in an archived Acme",
    admin,
    "vault.manage",
    archivedOrgVault,
    deny("space-archived"),
  ],
  [
    "an Admin does not create a group of the Owner's",
    admin,
    "vault.manage",
    ownersVault,
    deny("owner-only"),
  ],
  [
    "nor does a group of a gone Organization",
    admin,
    "vault.view",
    vault(null, { ownerUser: "owner" }),
    deny("owner-only"),
  ],
  [
    "the Owner's identity entries stay the Owner's",
    admin,
    "vault.identityEntry",
    orgDefault,
    deny("owner-only"),
  ],
  ["Owner's own Vault: not an Admin's", admin, "vault.view", ownersVault, deny("owner-only")],
  ["a Vault action on a Space", owner, "vault.view", organization, deny("wrong-resource")],
  ["a Space action on a Vault", owner, "space.view", orgVault, deny("wrong-resource")],
  // Owned-resources 04: every User's personal Vault is theirs alone; the Owner reads names and
  // Variables, never edits; nobody else sees it. Provider and identity entries stay the Owner's,
  // never in someone else's Vault.
  ...(
    [
      ["vault.view", allow],
      ["vault.readVariables", allow],
      ["vault.edit", allow],
      ["vault.manage", allow],
      ["vault.dangerousName", allow],
      ["vault.providerEntry", deny("owner-only")],
      ["vault.identityEntry", deny("owner-only")],
    ] as const
  ).map(([action, decision]): Row => [
    `Ana: ${action} on her own named group`,
    ana,
    action,
    anasGroup,
    decision,
  ]),
  ["Ana edits her own `default`", ana, "vault.edit", anasDefault, allow],
  ["Ana never manages her `default`", ana, "vault.manage", anasDefault, deny("default-group")],
  ...(["vault.view", "vault.readVariables"] as const).map((action): Row => [
    `the Owner: ${action} on Ana's`,
    owner,
    action,
    anasGroup,
    allow,
  ]),
  ...(
    [
      "vault.edit",
      "vault.manage",
      "vault.dangerousName",
      "vault.providerEntry",
      "vault.identityEntry",
    ] as const
  ).map((action): Row => [
    `the Owner: no ${action} on Ana's`,
    owner,
    action,
    anasGroup,
    deny("personal-space-read-only"),
  ]),
  ...([admin, member, outsider] as const).flatMap((actor) =>
    (["vault.view", "vault.readVariables", "vault.edit"] as const).map((action): Row => [
      `${actor.userId}: no ${action} on Ana's`,
      actor,
      action,
      anasGroup,
      deny("not-yours"),
    ]),
  ),
  // Grants ticket 07: a lent group is read-only in the Spaces it is lent to. Whoever works there
  // sees its names; Admins and Members (not Guests) read its Variables; nobody there writes it,
  // the Owner's lent groups included (Acme's Admins edited one allowed to Acme alone before).
  ...([admin, member, guest] as const).map((actor): Row => [
    `${actor.userId} sees the names of Ana's group lent to Acme`,
    actor,
    "vault.view",
    anasLentToAcme,
    allow,
  ]),
  ...([admin, member] as const).map((actor): Row => [
    `${actor.userId} reads the Variables of Ana's group lent to Acme`,
    actor,
    "vault.readVariables",
    anasLentToAcme,
    allow,
  ]),
  ["a Guest does not read them", guest, "vault.readVariables", anasLentToAcme, deny("not-yours")],
  ...([admin, member, guest] as const).flatMap((actor) =>
    (
      [
        "vault.edit",
        "vault.manage",
        "vault.dangerousName",
        "vault.providerEntry",
        "vault.identityEntry",
      ] as const
    ).map((action): Row => [
      `${actor.userId}: no ${action} on Ana's group lent to Acme`,
      actor,
      action,
      anasLentToAcme,
      deny("not-yours"),
    ]),
  ),
  [
    "another Organization sees nothing of it",
    outsider,
    "vault.view",
    anasLentToAcme,
    deny("not-yours"),
  ],
  ["Ana still edits what she lends", ana, "vault.edit", anasLentToAcme, allow],
  ["Ana still manages it", ana, "vault.manage", anasLentToAcme, allow],
  ["the Owner reads its names", owner, "vault.view", anasLentToAcme, allow],
  ["an Admin sees the Owner's group lent to Acme", admin, "vault.view", ownersLentToAcme, allow],
  [
    "an Admin does not edit the Owner's group lent to Acme",
    admin,
    "vault.edit",
    ownersLentToAcme,
    deny("owner-only"),
  ],
  [
    "nor adds a Provider entry to it",
    admin,
    "vault.providerEntry",
    ownersLentToAcme,
    deny("owner-only"),
  ],
  [
    "a Guest does not read the Owner's lent Variables",
    guest,
    "vault.readVariables",
    ownersLentToAcme,
    deny("owner-only"),
  ],
  [
    "a Globex Member sees Acme's group lent there",
    globexMember,
    "vault.view",
    acmesLentToGlobex,
    allow,
  ],
  ["and reads its Variables", globexMember, "vault.readVariables", acmesLentToGlobex, allow],
  [
    "a Globex Guest does not read them",
    globexGuest,
    "vault.readVariables",
    acmesLentToGlobex,
    deny("not-a-member"),
  ],
  [
    "a Globex Admin does not edit it",
    outsider,
    "vault.edit",
    acmesLentToGlobex,
    deny("not-a-member"),
  ],
  ["Acme's Admin still edits it", admin, "vault.edit", acmesLentToGlobex, allow],
  [
    "a Personal space's User sees one lent to it",
    personalCreator,
    "vault.view",
    anasLentToGracesPersonal,
    allow,
  ],
  [
    "and reads its Variables",
    personalCreator,
    "vault.readVariables",
    anasLentToGracesPersonal,
    allow,
  ],
  [
    "and does not edit it",
    personalCreator,
    "vault.edit",
    anasLentToGracesPersonal,
    deny("not-yours"),
  ],
  [
    "nothing through an archived Organization",
    admin,
    "vault.view",
    anasLentToArchivedAcme,
    deny("not-yours"),
  ],
  [
    "a `default` is never lent, whatever a row says",
    admin,
    "vault.view",
    vault(null, { ownerUser: "ana", isDefault: true, lentTo: [organization] }),
    deny("not-yours"),
  ],
  // Spec «Variables y Secrets sellados», ticket 01 (decision 4): whoever sees a Vault reads its
  // Variables' values, Guests excepted (an invitation can leave the Organization).
  ["Owner reads Variables of the Main vault", owner, "vault.readVariables", mainVault, allow],
  ["Owner reads an Organization's Variables", owner, "vault.readVariables", orgVault, allow],
  ["an Admin reads its Organization's Variables", admin, "vault.readVariables", orgVault, allow],
  ["a Member reads its Organization's Variables", member, "vault.readVariables", orgVault, allow],
  [
    "a Guest does not read its Organization's Variables",
    guest,
    "vault.readVariables",
    orgVault,
    deny("role-not-allowed"),
  ],
  [
    "another Organization's Admin does not",
    outsider,
    "vault.readVariables",
    orgVault,
    deny("not-a-member"),
  ],
  ["nor an Admin the Main vault's", admin, "vault.readVariables", mainVault, deny("owner-only")],
  // Ticket 03: a Provider entry is the Vault's editors' (an Admin's only through a scope allowed
  // to the Vault, which Vaults checks); Members and Guests never.
  ["Owner adds a Provider entry", owner, "vault.providerEntry", orgVault, allow],
  // Vaults ticket 07: a workload identity entry is the Owner's alone, in any Vault.
  ["Owner adds a workload identity entry", owner, "vault.identityEntry", orgVault, allow],
  [
    "not an Admin, even of its Organization",
    admin,
    "vault.identityEntry",
    orgVault,
    deny("owner-only"),
  ],
  [
    "nor on the Owner's group lent to Acme",
    admin,
    "vault.identityEntry",
    ownersLentToAcme,
    deny("owner-only"),
  ],
  ["an Admin adds one to its Organization's Vault", admin, "vault.providerEntry", orgVault, allow],
  ...([member, guest] as const).map((actor): Row => [
    `${actor.userId}: no Provider entry`,
    actor,
    "vault.providerEntry",
    orgVault,
    deny("role-not-allowed"),
  ]),
  ["nor an Admin the Main vault", admin, "vault.providerEntry", mainVault, deny("owner-only")],
  // Secret providers' scopes and «Test connection»: the Owner's, on the Installation.
  [
    "Owner manages secret providers",
    owner,
    "secretProvider.manage",
    AccessPolicy.installation,
    allow,
  ],
  ...([admin, member, guest] as const).map((actor): Row => [
    `${actor.userId}: no secret provider`,
    actor,
    "secretProvider.manage",
    AccessPolicy.installation,
    deny("owner-only"),
  ]),
  // Choosing a Space's defaults and its Projects' adds and removes.
  ["Owner chooses an Organization's Vaults", owner, "vault.choose", organization, allow],
  // Owned-resources 04: a Personal space's groups are its User's to choose; the Owner reads.
  [
    "Owner does not choose another's Personal space's Vaults",
    owner,
    "vault.choose",
    personalOf("grace"),
    deny("personal-space-read-only"),
  ],
  ["Owner chooses their own Personal space's", owner, "vault.choose", personalOf("owner"), allow],
  ["an Admin chooses Acme's Vaults", admin, "vault.choose", organization, allow],
  ["a Member does not", member, "vault.choose", organization, deny("role-not-allowed")],
  ["a Guest does not", guest, "vault.choose", organization, deny("role-not-allowed")],
  [
    "another Organization's Admin does not",
    outsider,
    "vault.choose",
    organization,
    deny("not-a-member"),
  ],
  [
    "an Admin does not in an archived Organization",
    admin,
    "vault.choose",
    archivedOrganization,
    deny("space-archived"),
  ],
  [
    "a Personal space's User chooses its Vaults",
    personalCreator,
    "vault.choose",
    personalOf("grace"),
    allow,
  ],
  [
    "nobody else chooses in someone's Personal space",
    admin,
    "vault.choose",
    personalOf("grace"),
    deny("not-your-personal-space"),
  ],
  [
    "nobody chooses in a frozen Personal space",
    personalCreator,
    "vault.choose",
    frozenPersonal,
    deny("space-frozen"),
  ],
  ["choosing is decided on a Space", owner, "vault.choose", orgVault, deny("wrong-resource")],
  // Space MCPs and Skills (.scratch/mcps-and-skills): managed as Vault choices are; seen by all.
  ["an Admin manages Acme's MCPs and Skills", admin, "spaceTool.manage", organization, allow],
  ["the Owner manages Acme's", owner, "spaceTool.manage", organization, allow],
  [
    "a Member does not manage them",
    member,
    "spaceTool.manage",
    organization,
    deny("role-not-allowed"),
  ],
  [
    "a Guest does not manage them",
    guest,
    "spaceTool.manage",
    organization,
    deny("role-not-allowed"),
  ],
  [
    "another Organization's Admin does not",
    outsider,
    "spaceTool.manage",
    organization,
    deny("not-a-member"),
  ],
  [
    "the Owner does not in another's Personal space",
    owner,
    "spaceTool.manage",
    personalOf("grace"),
    deny("personal-space-read-only"),
  ],
  ["a Personal space's User does", personalCreator, "spaceTool.manage", personalOf("grace"), allow],
  ["a Member sees their names", member, "spaceTool.view", organization, allow],
  ["a Guest sees their names", guest, "spaceTool.view", organization, allow],
  ["an outsider does not", outsider, "spaceTool.view", organization, deny("not-a-member")],
  ["they are decided on a Space", admin, "spaceTool.manage", orgVault, deny("wrong-resource")],
  // Dedicated machines (owned-resources 07): the Owner or an Organization's Admins give one to it,
  // and it becomes the Organization's; whoever works there uses it for its Threads, as its
  // Sandbox; other Spaces neither see nor use it.
  ["Owner dedicates a machine to Acme", owner, "environment.dedicate", organization, allow],
  ["Acme's Admin dedicates a machine to Acme", admin, "environment.dedicate", organization, allow],
  [
    "Acme's Member does not dedicate a machine to Acme",
    member,
    "environment.dedicate",
    organization,
    deny("role-not-allowed"),
  ],
  [
    "Acme's Guest does not dedicate a machine to Acme",
    guest,
    "environment.dedicate",
    organization,
    deny("role-not-allowed"),
  ],
  [
    "Globex's Admin does not dedicate a machine to Acme",
    outsider,
    "environment.dedicate",
    organization,
    deny("not-a-member"),
  ],
  [
    "an Admin does not dedicate a machine to their archived Organization",
    admin,
    "environment.dedicate",
    archivedOrganization,
    deny("space-archived"),
  ],
  [
    "nor does the Owner",
    owner,
    "environment.dedicate",
    archivedOrganization,
    deny("space-archived"),
  ],
  [
    "nothing is dedicated to a Personal space",
    personalCreator,
    "environment.dedicate",
    personalOf("grace"),
    deny("wrong-resource"),
  ],
  [
    "dedicating is decided on the Organization, not the Installation",
    owner,
    "environment.dedicate",
    AccessPolicy.installation,
    deny("wrong-resource"),
  ],
  [
    "a disabled Admin dedicates nothing",
    { ...admin, inactive: true },
    "environment.dedicate",
    organization,
    deny("user-inactive"),
  ],
  // Changing a machine's mode or Organization takes power over where it is and where it goes.
  [
    "an Admin of both moves a dedicated machine between their Organizations",
    adminOfBoth,
    "environment.move",
    moveMachine(acmeVps(undefined), otherOrganization),
    allow,
  ],
  [
    "an Admin here and Member there does not move it there",
    adminHereMemberThere,
    "environment.move",
    moveMachine(acmeVps(undefined), otherOrganization),
    deny("role-not-allowed"),
  ],
  [
    "Globex's Admin does not take Acme's machine",
    outsider,
    "environment.move",
    moveMachine(acmeVps(undefined), otherOrganization),
    deny("not-a-member"),
  ],
  [
    "the Owner moves a dedicated machine to another Organization",
    owner,
    "environment.move",
    moveMachine(acmeVps(undefined), otherOrganization),
    allow,
  ],
  [
    "an Admin makes their Organization's machine their own personal one",
    admin,
    "environment.move",
    moveMachine(acmeVps(undefined), null),
    allow,
  ],
  [
    "a Member does not make the Organization's machine theirs",
    member,
    "environment.move",
    moveMachine(acmeVps(undefined), null),
    deny("role-not-allowed"),
  ],
  [
    "an Admin of an archived Organization moves nothing out of it",
    admin,
    "environment.move",
    moveMachine(archivedAcmeVps, null),
    deny("space-archived"),
  ],
  [
    "a personal machine's owner dedicates it to an Organization they run",
    personalAdmin,
    "environment.move",
    moveMachine(gracesLaptop, organization),
    allow,
  ],
  [
    "a personal machine's owner does not dedicate it where they are only a Member",
    member,
    "environment.move",
    moveMachine(gracesLaptop, organization),
    deny("role-not-allowed"),
  ],
  [
    "an Admin does not dedicate someone else's personal machine",
    admin,
    "environment.move",
    moveMachine(gracesLaptop, organization),
    deny("not-yours"),
  ],
  [
    "nor does the Owner",
    owner,
    "environment.move",
    moveMachine(gracesLaptop, organization),
    deny("not-yours"),
  ],
  [
    "the Owner dedicates their own personal machine",
    owner,
    "environment.move",
    moveMachine(ownersLaptop, organization),
    allow,
  ],
  [
    "the Owner takes a machine whose Organization is gone",
    owner,
    "environment.move",
    moveMachine(spacelessVps, null),
    allow,
  ],
  [
    "nobody else does",
    admin,
    "environment.move",
    moveMachine(spacelessVps, null),
    deny("owner-only"),
  ],
  [
    "the Hub machine does not move",
    owner,
    "environment.move",
    moveMachine(hubMachine, organization),
    deny("wrong-resource"),
  ],
  [
    "a Sandbox does not move",
    owner,
    "environment.move",
    moveMachine(acmeSandbox(undefined), null),
    deny("wrong-resource"),
  ],
  [
    "moving is decided on a machine and where it goes",
    owner,
    "environment.move",
    organization,
    deny("wrong-resource"),
  ],
  [
    "a disabled owner moves nothing",
    { ...personalAdmin, inactive: true },
    "environment.move",
    moveMachine(gracesLaptop, organization),
    deny("user-inactive"),
  ],
  [
    "a Member runs a Thread on Acme's dedicated machine",
    member,
    "environment.use",
    acmeVps(ORG),
    allow,
  ],
  [
    "an Admin runs a Thread on Acme's dedicated machine",
    admin,
    "environment.use",
    acmeVps(ORG),
    allow,
  ],
  [
    "a Guest runs nothing on the dedicated machine",
    guest,
    "environment.use",
    acmeVps(ORG),
    deny("role-not-allowed"),
  ],
  ["a Member sees Acme's dedicated machine", member, "environment.view", acmeVps(ORG), allow],
  [
    "another Organization's Admin does not see the dedicated machine",
    outsider,
    "environment.view",
    acmeVps(ORG),
    deny("not-a-member"),
  ],
  [
    "another Organization's Admin runs nothing there, even for their own Space",
    outsider,
    "environment.use",
    acmeVps(OTHER_ORG),
    deny("other-space"),
  ],
  [
    "a dedicated machine runs no Thread of another Space, even its Members'",
    personalAdmin,
    "environment.use",
    acmeVps(personalOf("grace").id),
    deny("other-space"),
  ],
  [
    "a dedicated machine is not its registrar's personal machine",
    owner,
    "environment.use",
    acmeVps(personalOf("owner").id),
    deny("other-space"),
  ],
  [
    "nothing runs on an archived Organization's dedicated machine",
    owner,
    "environment.use",
    { ...acmeVps(ORG), space: archivedOrganization },
    deny("space-archived"),
  ],
  [
    "a dedicated machine whose Space is gone runs nothing",
    member,
    "environment.use",
    spacelessVps,
    deny("wrong-resource"),
  ],
  [
    "Owner still sees a dedicated machine whose Space is gone",
    owner,
    "environment.view",
    spacelessVps,
    allow,
  ],
  ["…and renames it", owner, "environment.rename", spacelessVps, allow],
  ["…and removes it", owner, "environment.remove", spacelessVps, allow],
  ["…and runs nothing there", owner, "environment.use", spacelessVps, deny("wrong-resource")],
  [
    "nobody else sees a dedicated machine whose Space is gone",
    member,
    "environment.view",
    spacelessVps,
    deny("wrong-resource"),
  ],
  [
    "a dedicated machine has no Sandbox use or limits in Settings",
    owner,
    "sandbox.inspect",
    acmeVps(ORG),
    deny("wrong-resource"),
  ],
  ["Owner renames a dedicated machine", owner, "environment.rename", acmeVps(ORG), allow],
  ["Owner removes a dedicated machine", owner, "environment.remove", acmeVps(ORG), allow],
  [
    "Acme's Admin removes Acme's dedicated machine",
    admin,
    "environment.remove",
    acmeVps(ORG),
    allow,
  ],
  [
    "Acme's Admin renames Acme's dedicated machine",
    admin,
    "environment.rename",
    acmeVps(ORG),
    allow,
  ],
  [
    "Acme's Member does not remove it",
    member,
    "environment.remove",
    acmeVps(ORG),
    deny("role-not-allowed"),
  ],
  [
    "Globex's Admin does not rename it",
    outsider,
    "environment.rename",
    acmeVps(ORG),
    deny("not-a-member"),
  ],
  [
    "an Admin of an archived Organization does not rename its machine",
    admin,
    "environment.rename",
    archivedAcmeVps,
    deny("space-archived"),
  ],
  [
    "the Owner still removes an archived Organization's machine",
    owner,
    "environment.remove",
    archivedAcmeVps,
    allow,
  ],
  [
    "an Admin does not remove a dedicated machine whose Organization is gone",
    admin,
    "environment.remove",
    spacelessVps,
    deny("wrong-resource"),
  ],
  // AI accounts of a User (owned-resources 08): their own to manage, nobody else's, the Owner's
  // included; the Owner sees them and allows only their own.
  [
    "a User manages their own AI account",
    personalCreator,
    "aiAccount.manage",
    usersAccount("grace"),
    allow,
  ],
  [
    "a Member manages their own AI account",
    member,
    "aiAccount.manage",
    usersAccount("grace"),
    allow,
  ],
  ["a Guest manages their own AI account", guest, "aiAccount.manage", usersAccount("linus"), allow],
  [
    "an Admin does not manage a Member's AI account",
    admin,
    "aiAccount.manage",
    usersAccount("grace"),
    deny("not-yours"),
  ],
  [
    "the Owner does not manage another User's AI account",
    owner,
    "aiAccount.manage",
    usersAccount("grace"),
    deny("not-yours"),
  ],
  [
    "the Owner manages their own AI account",
    owner,
    "aiAccount.manage",
    usersAccount("owner"),
    allow,
  ],
  [
    "a disabled User manages not even their own",
    { ...personalCreator, inactive: true },
    "aiAccount.manage",
    usersAccount("grace"),
    deny("user-inactive"),
  ],
  [
    "the Owner sees another User's AI account",
    owner,
    "aiAccount.view",
    usersAccount("grace"),
    allow,
  ],
  ["a User sees their own AI account", member, "aiAccount.view", usersAccount("grace"), allow],
  [
    "an Admin does not see a Member's AI account",
    admin,
    "aiAccount.view",
    usersAccount("grace"),
    deny("not-yours"),
  ],
  [
    "an AI account action needs an AI account",
    member,
    "aiAccount.view",
    organization,
    deny("wrong-resource"),
  ],
  [
    "the Owner manages an Organization's AI account",
    owner,
    "aiAccount.manage",
    organizationsAccount(),
    allow,
  ],
  // AI accounts of an Organization (owned-resources 09): its Admins' and the Owner's to manage,
  // nobody's while it is archived.
  [
    "Acme's Admin manages Acme's AI account",
    admin,
    "aiAccount.manage",
    organizationsAccount(),
    allow,
  ],
  [
    "Acme's Member does not manage Acme's AI account",
    member,
    "aiAccount.manage",
    organizationsAccount(),
    deny("role-not-allowed"),
  ],
  [
    "Acme's Guest does not manage Acme's AI account",
    guest,
    "aiAccount.manage",
    organizationsAccount(),
    deny("role-not-allowed"),
  ],
  [
    "Globex's Admin does not manage Acme's AI account",
    outsider,
    "aiAccount.manage",
    organizationsAccount(),
    deny("not-a-member"),
  ],
  [
    "an archived Organization's AI account takes no change, from its Admin",
    admin,
    "aiAccount.manage",
    organizationsAccount(archivedOrganization),
    deny("space-archived"),
  ],
  [
    "…nor from the Owner",
    owner,
    "aiAccount.manage",
    organizationsAccount(archivedOrganization),
    deny("space-archived"),
  ],
  ["Acme's Admin sees Acme's AI account", admin, "aiAccount.view", organizationsAccount(), allow],
  [
    "an account of a deleted Organization is nobody's to manage",
    owner,
    "aiAccount.manage",
    organizationsAccount(null),
    deny("wrong-resource"),
  ],
  // The Installation's AI gateway as a whole (everyone's usage, the Hub's subscription limits).
  ["Owner manages AI accounts", owner, "aiAccount.manage", AccessPolicy.installation, allow],
  [
    "an Admin does not manage AI accounts",
    admin,
    "aiAccount.manage",
    AccessPolicy.installation,
    deny("owner-only"),
  ],
  [
    "a Member does not manage AI accounts",
    member,
    "aiAccount.manage",
    AccessPolicy.installation,
    deny("owner-only"),
  ],
  [
    "a Guest does not manage AI accounts",
    guest,
    "aiAccount.manage",
    AccessPolicy.installation,
    deny("owner-only"),
  ],
  [
    "AI accounts are managed on the Installation, not a Space",
    owner,
    "aiAccount.manage",
    organization,
    deny("wrong-resource"),
  ],
  ["an Admin uses AI accounts in their Organization", admin, "aiAccount.use", organization, allow],
  ["a Member uses AI accounts in their Organization", member, "aiAccount.use", organization, allow],
  ["a Guest uses AI accounts in their Organization", guest, "aiAccount.use", organization, allow],
  [
    "nobody uses AI accounts in an Organization they are not in",
    outsider,
    "aiAccount.use",
    organization,
    deny("not-a-member"),
  ],
  [
    "nobody uses AI accounts in an archived Organization",
    member,
    "aiAccount.use",
    archivedOrganization,
    deny("space-archived"),
  ],
  [
    "a disabled Member uses no AI account",
    disabledMember,
    "aiAccount.use",
    organization,
    deny("user-inactive"),
  ],
  [
    "the Owner uses no AI account in another User's Personal space",
    owner,
    "aiAccount.use",
    personalOf("grace"),
    deny("personal-space-read-only"),
  ],
  [
    "AI accounts are used in a Space, not on the Installation",
    member,
    "aiAccount.use",
    AccessPolicy.installation,
    deny("wrong-resource"),
  ],
  // AI usage (spec 4 ticket 05): the whole Space's usage is the Owner's and its Admins'.
  ["the Owner reads an Organization's AI usage", owner, "aiUsage.viewSpace", organization, allow],
  ["an Admin reads their Organization's AI usage", admin, "aiUsage.viewSpace", organization, allow],
  [
    "an Admin reads an archived Organization's AI usage (history)",
    admin,
    "aiUsage.viewSpace",
    archivedOrganization,
    allow,
  ],
  [
    "a Member reads no one else's AI usage in their Organization",
    member,
    "aiUsage.viewSpace",
    organization,
    deny("role-not-allowed"),
  ],
  [
    "a Guest reads no one else's AI usage in their Organization",
    guest,
    "aiUsage.viewSpace",
    organization,
    deny("role-not-allowed"),
  ],
  [
    "nobody reads the AI usage of an Organization they are not in",
    outsider,
    "aiUsage.viewSpace",
    organization,
    deny("not-a-member"),
  ],
  [
    "a disabled Member reads no AI usage",
    disabledMember,
    "aiUsage.viewSpace",
    organization,
    deny("user-inactive"),
  ],
  [
    "the Owner reads another User's Personal space usage",
    owner,
    "aiUsage.viewSpace",
    personalOf("grace"),
    allow,
  ],
  [
    "a User reads no whole-Space usage of a Personal space (their own rows are theirs)",
    member,
    "aiUsage.viewSpace",
    personalOf("grace"),
    deny("owner-only"),
  ],
  [
    "AI usage is read by Space, not on the Installation",
    owner,
    "aiUsage.viewSpace",
    AccessPolicy.installation,
    deny("wrong-resource"),
  ],
  // Access keys (access-keys ticket 01): a Space's, given by whoever runs its AI accounts.
  [
    "an Admin makes their Organization's access keys",
    admin,
    "accessKey.manage",
    organization,
    allow,
  ],
  ["the Owner makes an Organization's access keys", owner, "accessKey.manage", organization, allow],
  [
    "a Member makes no access key in their Organization",
    member,
    "accessKey.manage",
    organization,
    deny("role-not-allowed"),
  ],
  [
    "a Guest makes no access key in their Organization",
    guest,
    "accessKey.manage",
    organization,
    deny("role-not-allowed"),
  ],
  [
    "nobody makes an access key in an Organization they are not in",
    outsider,
    "accessKey.manage",
    organization,
    deny("not-a-member"),
  ],
  [
    "no access key is made in an archived Organization, not even by the Owner",
    owner,
    "accessKey.manage",
    archivedOrganization,
    deny("space-archived"),
  ],
  [
    "an Admin makes no access key in an archived Organization",
    admin,
    "accessKey.manage",
    archivedOrganization,
    deny("space-archived"),
  ],
  [
    "a User makes access keys in their own Personal space",
    member,
    "accessKey.manage",
    personalOf("grace"),
    allow,
  ],
  [
    "the Owner makes access keys in their own Personal space",
    owner,
    "accessKey.manage",
    personalOf("owner"),
    allow,
  ],
  [
    "the Owner makes no access key in another User's Personal space",
    owner,
    "accessKey.manage",
    personalOf("grace"),
    deny("personal-space-read-only"),
  ],
  [
    "a User makes no access key in someone else's Personal space",
    admin,
    "accessKey.manage",
    personalOf("grace"),
    deny("not-your-personal-space"),
  ],
  [
    "a disabled User makes no access key, even in their own Personal space",
    disabledMember,
    "accessKey.manage",
    personalOf("grace"),
    deny("user-inactive"),
  ],
  [
    "no access key is made in a frozen Personal space",
    owner,
    "accessKey.manage",
    frozenPersonal,
    deny("personal-space-read-only"),
  ],
  [
    "an Admin sees and revokes their Organization's access keys",
    admin,
    "accessKey.view",
    organization,
    allow,
  ],
  [
    "an Admin sees and revokes access keys of their archived Organization",
    admin,
    "accessKey.view",
    archivedOrganization,
    allow,
  ],
  [
    "a Member sees no access key of their Organization",
    member,
    "accessKey.view",
    organization,
    deny("role-not-allowed"),
  ],
  [
    "a Guest sees no access key of their Organization",
    guest,
    "accessKey.view",
    organization,
    deny("role-not-allowed"),
  ],
  [
    "nobody sees the access keys of an Organization they are not in",
    outsider,
    "accessKey.view",
    organization,
    deny("not-a-member"),
  ],
  [
    "the Owner sees and revokes the access keys of an archived Organization",
    owner,
    "accessKey.view",
    archivedOrganization,
    allow,
  ],
  [
    "the Owner sees and revokes the access keys of another User's Personal space",
    owner,
    "accessKey.view",
    personalOf("grace"),
    allow,
  ],
  [
    "a User sees the access keys of their own Personal space",
    member,
    "accessKey.view",
    personalOf("grace"),
    allow,
  ],
  [
    "a User sees no access key of someone else's Personal space",
    admin,
    "accessKey.view",
    personalOf("grace"),
    deny("not-your-personal-space"),
  ],
  [
    "access keys are decided on a Space, not on the Installation",
    owner,
    "accessKey.view",
    AccessPolicy.installation,
    deny("wrong-resource"),
  ],
  // Grants: Grace (a Member of Acme, with a Personal space) lends her machine.
  [
    "a User lends their machine to an Organization they are in",
    member,
    "grant.give",
    toAcme,
    allow,
  ],
  [
    "a User lends to the Personal space of someone they share a Space with",
    member,
    "grant.give",
    toLinus,
    allow,
  ],
  [
    "nobody lends to a Space they cannot name",
    member,
    "grant.give",
    { ...toAcme, targetKnown: false },
    deny("not-a-member"),
  ],
  [
    "nobody lends someone else's machine, not even the Owner",
    owner,
    "grant.give",
    toAcme,
    deny("not-yours"),
  ],
  ["an Admin does not lend a Member's machine", admin, "grant.give", toAcme, deny("not-yours")],
  [
    "a machine is not lent to its owner's own Personal space",
    member,
    "grant.give",
    { ...toAcme, target: personalOf("grace") },
    deny("wrong-resource"),
  ],
  [
    "nothing is lent into an archived Organization",
    member,
    "grant.give",
    { ...toAcme, target: archivedOrganization },
    deny("space-archived"),
  ],
  [
    "a disabled lender lends nothing",
    { ...member, inactive: true },
    "grant.give",
    toAcme,
    deny("user-inactive"),
  ],
  ["the lender revokes their Grant", member, "grant.revoke", toAcme, allow],
  ["the lender cancels a waiting Grant", member, "grant.cancel", toAcme, allow],
  ["the lender changes its limits", member, "grant.setLimits", toAcme, allow],
  ["the lender sees the Grants they gave", member, "grant.viewGiven", toAcme, allow],
  [
    "an Admin of the destination does not revoke it",
    admin,
    "grant.revoke",
    toAcme,
    deny("not-yours"),
  ],
  ["an Admin of the destination accepts or rejects it", admin, "grant.decide", toAcme, allow],
  [
    "a Member of the destination does not decide",
    member,
    "grant.decide",
    toAcme,
    deny("role-not-allowed"),
  ],
  [
    "the Owner does not decide in an Organization they are not an Admin of",
    owner,
    "grant.decide",
    toAcme,
    deny("not-a-member"),
  ],
  [
    "a Personal space's User decides on Grants to it",
    principal("linus"),
    "grant.decide",
    toLinus,
    allow,
  ],
  [
    "the Owner decides on Grants to their own Personal space",
    owner,
    "grant.decide",
    { ...toLinus, target: personalOf("owner") },
    allow,
  ],
  [
    "nobody else decides on a Grant to a Personal space, the Owner included",
    owner,
    "grant.decide",
    toLinus,
    deny("not-your-personal-space"),
  ],
  [
    "no Grant is accepted into an archived Organization",
    admin,
    "grant.decide",
    { ...toAcme, target: archivedOrganization },
    deny("space-archived"),
  ],
  [
    "an archived Organization still returns a Grant",
    admin,
    "grant.return",
    { ...toAcme, target: archivedOrganization },
    allow,
  ],
  ["a Member does not return a Grant", member, "grant.return", toAcme, deny("role-not-allowed")],
  ["a Member sees the Grants their Space received", member, "grant.viewReceived", toAcme, allow],
  [
    "a Guest does not see the Grants their Space received",
    guest,
    "grant.viewReceived",
    toAcme,
    deny("role-not-allowed"),
  ],
  [
    "an outsider sees nothing of another Space's Grants",
    outsider,
    "grant.viewReceived",
    toAcme,
    deny("not-a-member"),
  ],
  // Grants ticket 01: an Organization lends what it owns through its Admins.
  ["an Admin lends their Organization's AI account", admin, "grant.give", fromAcme, allow],
  ["an Admin revokes what their Organization lent", admin, "grant.revoke", fromAcme, allow],
  ["an Admin sees what their Organization lent", admin, "grant.viewGiven", fromAcme, allow],
  [
    "a Member does not lend their Organization's AI account",
    member,
    "grant.give",
    fromAcme,
    deny("role-not-allowed"),
  ],
  [
    "a Member does not see what their Organization lent",
    member,
    "grant.viewGiven",
    fromAcme,
    deny("role-not-allowed"),
  ],
  [
    "an Admin of another Organization lends nothing of Acme's",
    outsider,
    "grant.give",
    fromAcme,
    deny("not-yours"),
  ],
  [
    "the Owner does not lend an Organization's AI account they do not run",
    owner,
    "grant.give",
    fromAcme,
    deny("not-yours"),
  ],
  ["the Owner does not lend Grace's AI account", owner, "grant.give", toLinus, deny("not-yours")],
  [
    "an Organization does not lend to itself",
    admin,
    "grant.give",
    { ...fromAcme, target: organization },
    deny("wrong-resource"),
  ],
  [
    "an archived Organization lends nothing new",
    admin,
    "grant.give",
    { ...fromAcme, lender: { kind: "organization", space: archivedOrganization } },
    deny("space-archived"),
  ],
  [
    "an archived Organization's Admin still takes back its loans",
    admin,
    "grant.revoke",
    { ...fromAcme, lender: { kind: "organization", space: archivedOrganization } },
    allow,
  ],
  [
    "a gone Organization's loans have no lender",
    admin,
    "grant.revoke",
    { ...fromAcme, lender: { kind: "organization", space: null } },
    deny("not-yours"),
  ],
  [
    "a Member does not see the loans waiting for their Organization",
    member,
    "grant.decide",
    toAcme,
    deny("role-not-allowed"),
  ],
  [
    "Grant actions are decided on a Grant",
    member,
    "grant.give",
    organization,
    deny("wrong-resource"),
  ],
  // Grants ticket 06: a lending link is offered by the lender alone; no destination is named, so
  // none is checked (whoever applies it decides there).
  [
    "a User offers a link to their own AI account",
    member,
    "grant.offer",
    { ...toAcme, targetKnown: false },
    allow,
  ],
  [
    "an Admin offers a link to their Organization's AI account",
    admin,
    "grant.offer",
    { ...fromAcme, targetKnown: false },
    allow,
  ],
  [
    "a Member offers no link to their Organization's AI account",
    member,
    "grant.offer",
    fromAcme,
    deny("role-not-allowed"),
  ],
  [
    "a Guest offers no link to their Organization's AI account",
    guest,
    "grant.offer",
    fromAcme,
    deny("role-not-allowed"),
  ],
  [
    "an Admin of another Organization offers nothing of Acme's",
    outsider,
    "grant.offer",
    fromAcme,
    deny("not-yours"),
  ],
  [
    "the Owner offers no link to Grace's AI account",
    owner,
    "grant.offer",
    toAcme,
    deny("not-yours"),
  ],
  [
    "the Owner offers no link to an Organization's AI account they do not run",
    owner,
    "grant.offer",
    fromAcme,
    deny("not-yours"),
  ],
  [
    "an archived Organization offers no link",
    admin,
    "grant.offer",
    { ...fromAcme, lender: { kind: "organization", space: archivedOrganization } },
    deny("space-archived"),
  ],
  [
    "a frozen Organization offers no link",
    admin,
    "grant.offer",
    { ...fromAcme, lender: { kind: "organization", space: { ...organization, frozen: true } } },
    deny("space-frozen"),
  ],
  [
    "a disabled User offers no link",
    { ...member, inactive: true },
    "grant.offer",
    toAcme,
    deny("user-inactive"),
  ],
];

describe("AccessPolicy.decide", () => {
  it.each(rows)("%s", (_name, who, action, resource, expected) => {
    expect(AccessPolicy.decide(who, action, resource)).toEqual(expected);
  });
});
