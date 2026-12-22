# Install T3 Code

T3 Code runs coding agents on your computer and lets you control them from its
desktop, web, or mobile app. Set up the machine where the agents will work first.

## Requirements

You need an installed, authenticated provider before starting a thread. You can
launch T3 Code and configure providers afterwards.

## Command line

From a checkout of this repository:

```bash
T3CODE_VERSION=<version> T3CODE_RELEASE_BASE_URL=<release source> sh scripts/install.sh
```

On Windows, in PowerShell:

```powershell
$env:T3CODE_VERSION = "<version>"; $env:T3CODE_RELEASE_BASE_URL = "<release source>"
.\scripts\install.ps1
```

This installs the `t3` command to `~/.local/bin`. If that folder is not on your
`PATH` yet, the installer says so and, for zsh, bash on Linux, and fish, prints
a command to add it. On Windows, `t3` works in the same PowerShell window right
away; add the folder to your `PATH` for new windows. If a `t3` that the
installer or the desktop app did not create is already there, it leaves that
one alone and stops. Set `T3CODE_VERSION` to the exact version to install and
`T3CODE_RELEASE_BASE_URL` to your release source; see
[Updating T3 Code](./updating.md#install-a-new-version).

| Task                                  | Command                                                                 |
| ------------------------------------- | ----------------------------------------------------------------------- |
| Start the server and open the web app | `t3`                                                                    |
| Start the server without a browser    | `t3 serve`                                                              |
| Use it from your other devices        | `t3 up` ([details](./remote-access.md))                                 |
| Keep it running in the background     | `t3 service install` ([details](./background-service.md))               |
| Reclaim database space                | `t3 doctor` ([details](./background-service.md#reclaim-database-space)) |
| Remove it again                       | `t3 uninstall`                                                          |

Run `t3 help` or `t3 --help` for the full reference. To start in a new working
directory, use an explicit path such as `t3 ./my-project`. A bare directory name
is accepted only if it already exists.

If `t3` or `t3 start` reports an already running server, run the `t3 pair`
command it names and open the pairing URL to connect to that server. Stop it
before starting a replacement, or use a different `--base-dir` for an
independent server.

To try T3 Code once without installing it, run `npx t3@latest` instead (needs
Node.js for `npx`). It offers to install the `t3` command first. If you say no,
it asks again at the next minor release, and `npx t3 install` installs it later.
`npx t3` always runs the version npm picked, even when a `t3` is installed. On
the nightly train, run your installed `t3` (for example `t3 serve`), not
`npx t3`, which runs the latest stable release.

### Intel Macs

There is no `t3` executable for Intel Macs (the desktop app is available). To
run a server there, build it from source with `vp`, which provides the Node version it needs
([Install vp](../operations/development.md#first-checkout)):

```bash
git clone https://github.com/pingdotgg/t3code
cd t3code && vp i && vp run build:desktop
node apps/server/dist/bin.mjs
```

The background service does not apply to a server run this way; update it
with `git pull` and a rebuild.

## Desktop app

Download a release from [GitHub Releases](https://github.com/pingdotgg/t3code/releases),
or use a package manager:

| Platform           | Install                                                      |
| ------------------ | ------------------------------------------------------------ |
| Windows            | `winget install T3Tools.T3Code`                              |
| Windows (Scoop)    | `scoop install extras/t3code`                                |
| macOS              | `brew install --cask t3-code`                                |
| Debian, Ubuntu     | `sudo apt install ./T3-Code-*.deb`                           |
| Arch Linux         | `yay -S t3code-bin`                                          |
| Arch Linux nightly | `yay -S t3code-nightly-bin`                                  |
| Nix                | `nix profile add github:NixOS/nixpkgs/nixos-unstable#t3code` |

If you haven't added the Extras bucket, run `scoop bucket add extras` before installing with Scoop.

### Linux

AppImage and `.deb` downloads are available for x86_64 and ARM64. Check your
architecture with `uname -m`: for `x86_64`, choose a file ending in
`x86_64.AppImage` or `amd64.deb`; for `aarch64`, choose `arm64.AppImage` or
`arm64.deb`.

To launch an AppImage, open a terminal in its download folder. Replace
`T3-Code.AppImage` below with the exact filename you downloaded:

```bash
chmod +x ./T3-Code.AppImage
./T3-Code.AppImage
```

The desktop app does not update itself. To update, install the new build the
same way; see [Updating T3 Code](./updating.md).

The AUR packages currently support x86_64 only; on ARM64, use the AppImage.
Update AUR installs with your AUR helper, such as `yay -Syu`, instead of the
in-app updater.

### Nix (nixpkgs)

T3 Code is maintained in [nixpkgs](https://github.com/NixOS/nixpkgs/tree/nixos-unstable/pkgs/by-name/t3/t3code).
The command above installs from `nixos-unstable` and requires Nix 2.30 or later with
`nix-command` and `flakes` enabled. Launch the desktop app with `t3code-desktop`;
the package also includes the `t3` command.

On NixOS, you can instead add the package to your system configuration, using
a nixpkgs revision that includes `t3code`:

```nix
environment.systemPackages = [ pkgs.t3code ];
```

Apply the change with `sudo nixos-rebuild switch`. For Home Manager, add
`pkgs.t3code` to `home.packages` and run `home-manager switch`.

Update a profile installation with `nix profile upgrade t3code`. For NixOS or
Home Manager, update your configuration's nixpkgs input or channel and rebuild.
Nix manages both the desktop app and the bundled
`t3` command; use Nix to update them.

### The `t3` command

The desktop app includes the `t3` command-line tool. A new install sets it up
on first launch; after an update, or any time, choose **Install** next to
**t3 command** in **User settings → About**. On macOS and Linux it adds a `t3` link
in `~/.local/bin` (or `~/bin`); on Windows it adds the app's command folder to
your `PATH`. Open a new terminal afterwards. If the folder is not on your
`PATH`, **Add to PATH** on the Welcome page or in **User settings → About** adds one
line to your shell's startup file. **Remove** takes it off, and the app does not
add it again. If you already have another `t3`, it stays as it is.

### Windows Subsystem for Linux

Choose a WSL distro in **User settings → Machines → This computer → Network** to run agents and projects
there. Install the provider CLIs inside that distro. T3 Code installs its own
server runtime there automatically; the first launch after an app update can
take longer. With **WSL only** on, the `t3` command installs inside that distro,
where it uses the same server and data as the app.

### Open a project from a terminal

With the desktop app already running on the same machine:

```bash
t3 app
```

This opens a new thread for the current directory, adding the project if needed.
Pass a path, such as `t3 app ../my-project`, to open another directory. It requires
the desktop app, so a standalone server or an SSH session is not enough. If the
command cannot reach the app, start or update the desktop app and try again.

### Drop a folder on the sidebar

Drag one or more folders from Finder, Explorer, or your file manager onto the
sidebar. Each one opens as a project on this computer, the same as `t3 app`.
Files dropped on a thread still attach to that thread. Browsers do not share
folder paths, so in the web app use **Add project** instead.

## Mobile app

Install T3 Code from the
[App Store](https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824) or
[Google Play](https://play.google.com/store/apps/details?id=com.t3tools.t3code).
The phone connects to a server on another machine. Follow
[remote access](./remote-access.md) to link it with a pairing URL.

Store links and QR codes are also available in **User settings → About → Mobile app**
on web and desktop. The store apps work with both stable and Nightly servers. Test builds are optional:

- **iPhone and iPad:** TestFlight is invite-only.
- **Android:** download an APK from the
  [Android beta releases](https://github.com/pingdotgg/t3code/releases?q=android-beta-).

If the app crashes during launch, open User settings → Machines → ‹machine› → Diagnostics on the next launch
that succeeds. It lists startup crashes from the last 7 days with the error and
component stack that store crash reports leave out. Copy the report and paste it
into a GitHub issue. Error messages can quote values from the app, so read it over
before sharing.

## Providers

Open **User settings → Machines → ‹machine› → Providers** in the web or desktop app, select the environment,
and enable the provider you want. Installation, login, and configuration belong
to that environment's machine, even when you connect from a phone or another
computer.

| Provider         | Install and authenticate                                                                                                                                       | Guide                                     |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| **Codex**        | Install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`, or use the [Welcome wizard](./welcome-wizard.md#check-your-agents).        | [Codex](./providers-codex.md)             |
| **Claude**       | Install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`, or use the [Welcome wizard](./welcome-wizard.md#check-your-agents). | [Claude](./providers-claude.md)           |
| **Grok Build**   | Enable Grok Build and sign in in Settings, or set `CURSOR_API_KEY`.                                                                                            | [Grok Build](./providers-grok.md)         |
| **Antigravity**  | Install and sign in with Google from T3 Code's provider settings.                                                                                              | [Antigravity](./providers-antigravity.md) |
| **OpenCode**     | Install [OpenCode](https://opencode.ai) and run `opencode auth login`.                                                                                         | [OpenCode](./providers-opencode.md)       |
| **Kiro**         | Install [Kiro CLI](https://kiro.dev/docs/cli/) and run `kiro-cli login`.                                                                                       | [Kiro](./providers-kiro.md)               |
| **Pi**           | Install [Pi](./providers-pi.md) (Node.js 22.19+) and run `pi` → `/login`.                                                                                      | [Pi](./providers-pi.md)                   |
| **Muse Code**    | Install [Muse Code](https://dev.meta.ai/docs/muse-code) and run `muse login`.                                                                                  | [Muse Code](./providers-muse.md)          |
| **fx**           | Install [fx](https://fx.sh) and run `fx login`.                                                                                                                | [fx](./providers-fx.md)                   |
| **ACP Registry** | Add GitHub Copilot and other agents in **User settings → Machines → ‹machine› → Providers → Add provider → Show more**.                                        | [ACP](./providers-acp.md)                 |

Provider CLIs must be on the server's `PATH`. If T3 Code cannot find one, set its
**Binary path** in provider settings, especially when using a version manager.
Grok Build runs through the bundled Cursor SDK and needs no CLI. Antigravity can use
its managed runtime without a `PATH` entry.

T3 Code warns when a provider version has known compatibility problems with your
release. Check **User settings → Machines → ‹machine› → Providers** on that environment for the recommended
version or range. When its package manager supports installing a specific version,
you can install the recommendation there. Otherwise use the provider's installer
on the environment's machine. An unlisted version is unverified.

When a provider CLI is behind its latest release, its provider card shows the
available version. **Update now** runs the installer that owns the CLI
(Homebrew, mise, or a global npm, pnpm, Yarn, Bun, Volta, or Vite+ install), or
the CLI's own update command when T3 Code cannot tell. Claude, Codex, and
OpenCode installs T3 Code cannot identify stay manual: update them through the
installer you used. T3 Code runs `mise upgrade`
only for a tool your mise config requests as `latest` when the provider's binary
path is a mise shim or under the tool's `installs/<tool>/latest` link; update a
pinned version, or a path into one version's directory, through mise yourself.
Update a CLI installed with Nix through Nix.
Grok Build and Antigravity update with T3 Code. Homebrew and Chocolatey installs
compare against the version their package manager offers, which can trail the
npm release; update Claude installed with Chocolatey through Chocolatey.

The managed runtimes for Antigravity and for Codex connected through ChatGPT
first install the release T3 Code tested. When T3 Code finds a newer compatible
release, their setup in **User settings → Machines → ‹machine› → Providers** offers an update.

Add another provider instance for a separate account or configuration. Each
instance can have its own environment variables, such as API keys or a custom
base URL. Mark secret values as sensitive; after saving, T3 Code does not display
their original values.

### Create the Owner account

The first time a new server starts, the pairing URL it prints or opens asks you
to create the Owner account: enter your name, register a passkey, and save the
recovery codes. They are shown only once, and each one signs you in once if you
lose your passkey. After that the URL no longer creates accounts, and opening it
again says it was already used.

Once the Owner exists, opening the server's address in any signed-out browser
goes straight to sign-in; no pairing link or code is needed. A passkey works
only on the address you registered it on, so create the account from the address
you plan to keep using. Sign out from **User settings → Account**.

Everyone else signs in with Keycloak once you set it up under **Platform →
Keycloak** (see [Publish the Hub on your domain](./public-hub.md#sign-in-with-keycloak)),
and their passwords, second factors and recovery live in Keycloak. Your own
passkey and recovery codes stay: they are how you always get in, whatever
Keycloak is doing. You can also **Connect Keycloak** under **User settings →
Account** to sign in with your Keycloak account as well; your passkey and
recovery codes keep working.

For a device without a passkey, add a password under **User settings →
Account**. You choose a sign-in name there too, and first set up an
authenticator app (1Password, Google Authenticator and similar) in the same
section, then sign in with the password plus the app's six-digit code. Adding,
changing or removing a password or authenticator app asks you to confirm it's
you with your passkey, your current password, or Keycloak if you connected it,
and signs out your other devices. After repeated wrong passwords or codes,
sign-in pauses for a while before you can try again.

### Your sessions

A browser sign-in lasts 30 days and renews each time you use it, so a device
you use regularly stays signed in. Tokens for apps, outside agents and scripts
last 30 days from when they were issued. A person who signs in with Keycloak
stays signed in only while Keycloak still has their account: the Hub checks in
the background, at most once an hour while the session is in use, and ends the
sign-in, with the apps, outside agents and links you approved from it, when the
account is disabled or deleted, or when Keycloak says the session ended. Keycloak
being unreachable signs nobody out. **User settings → Sessions** lists your
browsers, devices and outside agents; revoke any of them there and its open
connections close at once. The Owner sees and can revoke every User's sessions.

The desktop and mobile apps sign in to a Hub through your browser; see
[Sign in to a Hub](./remote-access.md#sign-in-to-a-hub-from-the-desktop-or-mobile-app).
**Create link** in the same section is an optional shortcut: it makes a
one-time link or QR code that signs another device in as you, and it ends when
the sign-in it came from does. Signing out of the Hub from a Keycloak sign-in
offers **Also sign out of Keycloak** on the page you land on. A link or
session created from the server's shell (`t3 pair`, `t3 auth session issue`)
belongs to the Owner.

If you, the Owner, lose every passkey and recovery code, run this in the server's shell:

```bash
t3 auth owner-reset --base-url https://hub.example.com
```

It prints a link that lets you register a new passkey. The link works once and
expires after an hour, and running the command again cancels the previous link.
Your old passkeys stop working and every signed-in device is signed out. Open
the link on the address you sign in on, since a passkey works only there. Anyone holding the link can take over the Owner account, so
don't share it.

For provider-specific setup and accounts, see [Codex](./providers-codex.md),
[Claude](./providers-claude.md), [OpenCode](./providers-opencode.md),
[Antigravity](./providers-antigravity.md), [Kiro](./providers-kiro.md),
[Pi](./providers-pi.md), [Muse Code](./providers-muse.md), and [fx](./providers-fx.md).

### Provider check timeouts

If a provider works in its CLI but T3 Code reports a timeout while checking it,
allow more time in the T3 server's environment. For example, give Codex and
Claude readiness checks 60 seconds:

```bash
T3CODE_CODEX_PROBE_TIMEOUT_MS=60000 T3CODE_CLAUDE_PROBE_TIMEOUT_MS=60000 t3 serve
```

For a remote environment, set these on the machine running the T3 server.
Keep them in your launcher or service configuration to retain them across
updates, then restart the server. For systemd, add
`Environment=T3CODE_CODEX_PROBE_TIMEOUT_MS=60000` under `[Service]` in a service
override, reload systemd, and restart the service. Provider instances can also
set their own overrides in User settings → Machines → ‹machine› → Providers.

Each variable extends that provider's readiness-probe deadlines; a phase whose
default is already longer keeps its default. Providers with several phases can
take longer than one deadline in total. Values must be whole milliseconds no
greater than 2147483647; unset or invalid values keep the defaults.

| Provider     | Environment variable                   |
| ------------ | -------------------------------------- |
| Codex        | `T3CODE_CODEX_PROBE_TIMEOUT_MS`        |
| Claude       | `T3CODE_CLAUDE_PROBE_TIMEOUT_MS`       |
| Grok Build   | `T3CODE_CURSOR_PROBE_TIMEOUT_MS`       |
| Antigravity  | `T3CODE_ANTIGRAVITY_PROBE_TIMEOUT_MS`  |
| Kiro         | `T3CODE_KIRO_PROBE_TIMEOUT_MS`         |
| fx           | `T3CODE_FX_PROBE_TIMEOUT_MS`           |
| Pi           | `T3CODE_PI_PROBE_TIMEOUT_MS`           |
| Muse Code    | `T3CODE_MUSE_PROBE_TIMEOUT_MS`         |
| OpenCode     | `T3CODE_OPENCODE_PROBE_TIMEOUT_MS`     |
| ACP Registry | `T3CODE_ACP_REGISTRY_PROBE_TIMEOUT_MS` |

Longer deadlines also take longer to report a stalled check. These overrides
cover readiness and discovery, including OpenCode server startup. Usage and
config enrichment retain their own shorter limits. Turn execution, package
installation, update checks, and shutdown limits keep their existing behavior.

### The four settings modals

Settings are four modals, each for one thing you own or govern:

- **User settings** is yours: Account, Sessions, Appearance, your Vault, AI accounts and Machines.
- **Space settings** is for the Space you are in: Members, Invitations, its Vault, AI accounts, Machines, Scheduled tasks and Archive.
- **Project settings** is for one project: name, Vaults, machine, defaults and Actions.
- **Platform** is the Owner's, for the whole Hub: Users, Audit log, Master key, AI gateway, Sandboxes, Hub machine, Hub defaults and Labs. Nobody else sees it.

Open them from the footer of the sidebar (your name opens User settings), the Space selector
(**Space settings**, and **Platform** for the Owner), a project's menu in the sidebar
(**Project settings**), the command palette, or the shortcuts in [Keybindings](./keybindings.md):
`mod+,` opens User settings. On the desktop app, **Settings…** in the app menu does the same.
Old bookmarks and links to the previous Settings page still land on the right section.

### Spaces and organizations

Every project and thread belongs to a Space: your Personal space or an
organization. Pick the current Space from the selector at the bottom of the
sidebar; new projects and threads go there, and a thread started in a project
joins that project's Space. Each person's choice is remembered in their browser.

Anyone can create an organization from the same selector with **Create
organization** (on mobile, in the thread list options under **Space**), and
becomes its Admin. An Admin needs a second factor: with Keycloak, a sign-in
that Keycloak confirms with one (see
[Sign in with Keycloak](./public-hub.md#sign-in-with-keycloak)); locally, a
passkey, or a password with an authenticator app. Without one you act as a
Member there; meanwhile the Owner runs it. No two
organizations can have the same name, whatever the case or spacing. As its
Admin you invite Members and Guests, and an invitation also creates the account
of someone who has none yet, if the Hub lets them in (see
[Registration modes](#registration-modes-and-platform-invitations)); the audit
log records who invited whom. Archiving or
deleting an organization and naming its Admins stay with the Owner, who sees
every organization, also the ones they did not create.

Everything you do from the sidebar stays in the current Space: the projects and
threads it lists, search, Settled, and the projects you can start a new thread
in, from the button, the command palette or a shortcut. To see another Space,
switch to it in the selector. Opening a thread or a draft of another Space, from
a link, a notification or the browser's history, switches the current Space to
its own. The mobile app does the same for each Hub. Without Spaces, such as on a
local install, the sidebar lists everything.

You see the projects and threads of your Personal space and of every
organization you belong to, whoever created them, and nothing else. Work in an
archived organization disappears for its members. The Owner sees everything.

### Personal spaces

Everyone has a Personal space from the moment their account exists, also after
leaving every organization, so there is always somewhere to work outside them.
Nobody needs a permission from the Owner for it, nor to join their own machines
to the Hub (see [Join a machine to your Hub](#join-a-machine-to-your-hub)).

The Owner can see every Personal space, and reads them but changes nothing in
them. The selector lists other people's under **Personal spaces (read only)**
only after the Owner turns on **List other Users' Personal spaces** in
**Platform → Users** (off by default); with it off, a direct link still opens
one. The selector reminds you of this while your Personal space is the current
Space.
Nothing in a Personal space is shared with anyone else: no invitations, no guest
links; to share work, it has to move to an organization.

Everyone also has their own **vault**, under **User settings → Vault**: secrets
and variables for your own agents, without asking the Owner. Its **default** group
reaches every thread of your Personal space, and only those: a thread of yours in an
organization never receives it. You create, rename and delete your other groups,
and choose which of them your Personal space and its projects receive. The Owner
sees the names in your vault and its Variables' values, never a Secret's, and
changes nothing there; nobody else sees it at all.

### Disabling and removing people

For people who sign in with Keycloak, the first place to cut access is Keycloak:
disable or delete their account there. The Hub notices on its next check (within
about an hour of their using it, at once when Keycloak sends a logout) and ends
every sign-in they made, apps and outside agents included, so a person who
leaves the company needs no step in the Hub to lose access. That does not stop
what already runs as them: their agent turns and scheduled tasks go on until
you disable them in the Hub. If their Keycloak account is only paused and later
enabled, they sign in again as the same User.

In **Platform → Users** the Owner can **Disable** a person: they are signed
out everywhere at once (browsers, the desktop and mobile apps, outside agents and
`t3` tokens), their pending reset links, pairing codes and invitations stop
working, their running agent turns stop, their scheduled tasks pause (the Owner
can delete them), and signing in tells them the Owner disabled the account.
They stay in their organizations, and nothing of theirs is deleted: their vault
and AI accounts stay, unused while they are off, and loans to their Personal
space stay but nothing runs on a machine lent to it. Their own machines are
removed from the Hub, and stay removed when they come back (they join them
again). **Turn back on** lets them sign in again, resumes the tasks that were
paused, and gives them back their vault and AI accounts as they were.

**Remove** is for good and asks you to type their sign-in name. On top of
disabling, it takes them out of every organization (what they made there stays),
takes back every vault you allowed them, deletes what they own (their vault
with every group and secret, and their AI accounts, which also leave the AI
gateway), ends every loan they gave and every loan to their Personal space, and
freezes their Personal space: it is listed for the Owner as "name (removed)"
under **Personal spaces (read only)** (while that listing is on), nobody can add to or change it, and the
Owner can only read it, move its projects to an organization, or delete what is
in it. Their name stays on what they did. The Owner
cannot be disabled or removed.

### Audit log

The Owner can see who did what in the sensitive actions: open **Platform → Audit log**,
which the Space selector's **Platform** entry also opens. It lists invitations
created, accepted and revoked, Role changes, people removed or leaving an
organization, reset links, people disabled, turned
back on or removed, organizations archived, restored and deleted, projects
moved and deleted, threads deleted for good, guest links, and the app and
outside-agent sign-ins you approved, plus tokens and Owner reset links issued
from the Hub's shell with `t3`. Each entry names the person, the space, what
they acted on and when; filter by action, person or space. Entries are kept
for good, and none contains a token, password or code.

What you can change depends on your Role in the organization:

| Action                               | Admin | Member |    Guest     |
| ------------------------------------ | :---: | :----: | :----------: |
| Start threads and continue your own  |  yes  |  yes   |     yes      |
| Continue someone else's thread       |  no   |   no   |      no      |
| Create projects                      |  yes  |  yes   |      no      |
| Archive your own                     |  yes  |  yes   | threads only |
| Archive or stop someone else's       |  yes  |   no   |      no      |
| Pin, settle or snooze someone else's |  yes  |   no   |      no      |
| Permanently delete what is archived  |  yes  |   no   |      no      |
| Create guest links                   |  yes  |   no   |      no      |
| Invite as Member or Guest            |  yes  |   no   |      no      |
| Change Roles or remove (not Admins)  |  yes  |   no   |      no      |

On a teammate's thread the composer explains that only its creator can continue
it, and that holds for the Owner too; start a new thread in the same project to
build on their work. A thread's terminals, previews and app tools are its
creator's too, and a Guest opens terminals only in their own threads' folders.
Agents act with the permissions of the person whose thread they run in. Guest
links are never made from a Personal space. Everything else here, the Owner can do
everywhere.

### Back up the master key

Every secret the Hub stores (sign-in keys, provider and source-control
credentials, the SSH key kept for updates) is encrypted with a master key kept
in its own file, `master.key` in the Hub's state folder. A copy of the disk or
of a backup without that file reveals none of them, and without it they are
lost and everyone signs in again. Until you back it up, **Platform → Master key**
warns «Back up the master key»: **Download master key backup** asks for your
passkey (or password and code, or Keycloak) and saves it, then asks you to type the first 8
characters of the key from the saved file; the warning clears only then. From
the Hub's shell:

- `t3 secrets key export --output <file>` writes it to a new owner-only file;
- `t3 secrets key import <file>` (Hub stopped) restores it, for example on a new
  server after copying the state folder; a key that does not open the secrets
  there is refused;
- `t3 secrets key rotate` (Hub stopped) re-encrypts everything with a new key and
  keeps the old one as `master.key.previous` until you delete it.

To keep the key off the disk you back up, set `T3CODE_MASTER_KEY_FILE` to its
absolute path. The key must be readable by you alone (`chmod 600`); a read-only
secret mount owned by root that others cannot read (`0440`) is accepted too, and on a file system without
permissions (WSL's `/mnt/c`, some NFS) set
`T3CODE_MASTER_KEY_ALLOW_LOOSE_PERMISSIONS=1`, which warns at every start. A Hub
started with a missing or different key refuses to start and says why; it never
makes a new key over encrypted secrets.

### Vaults: Variables and sealed Secrets

The **Vault** sections (**User settings → Vault**, **Space settings → Vault**) hold what your agents receive as environment variables. Each
owner has one Vault: the Owner's own, and one per organization. A Vault is made of
**groups**: its **default** group, which every thread of its space receives and which
is never deleted or renamed, and named groups an organization's admins (or the Owner)
create and choose per space or project. When the Hub was updated, the Main vault
became the Owner's default group and every other vault became a named group of its
owner, so threads kept receiving the same entries.
When you add an entry, **Kind** says what it is:

- a **Variable** is configuration, such as `AWS_REGION` or `KUBE_SERVER`. It is
  visible to everyone who receives its group: its value is shown in the list and in
  a thread's **Secrets** panel to the Owner, Admins and Members who see it (never to
  Guests), agents read it from `list_secret_names`, and it is never hidden in a
  Thread's history. If a Variable looks like a
  credential (a name ending in `_TOKEN` or `_PASSWORD`, a value starting `ghp_` or
  `sk-`...), Settings warns you, but it still saves it.
- a **Secret** is never shown again once saved: nobody can read it back from the
  Hub, not even the Owner. It can only be replaced, renamed, described or deleted.
  Secrets saved before this were made unreadable too when the Hub was updated.

**Make variable** asks for a new value, so changing the kind never shows a Secret.
**Make secret** keeps the Variable's value, but whatever was already printed in a
Thread's history stays visible there. Secret links and copies became independent
secrets when the Hub was updated: rotating the original no longer changes them, and
Settings lists them once to the Owner.

Sealing protects reading through the Hub's screens and APIs. It does not stop
someone who has the Hub's disk and its master key, and it does not stop the agent
that receives the value from printing it. Use short-lived credentials when that
matters.

### Read secrets from a provider: Provider scopes

**Platform → Secret providers** (shown while `T3CODE_FEATURE_SECRETS` is on) lists the secret providers the Hub can read: 1Password, and OpenBao or
HashiCorp Vault (see [Connect OpenBao](#connect-openbao-or-hashicorp-vault)).
**Test connection** checks that the Hub can sign in. It never shows a secret.

A **Provider scope** says what Vaults may read through a provider:

- the **allowed path prefixes**, one per line. `kv/acme` allows `kv/acme` and everything
  under it (`kv/acme/app#token`), but not `kv/acme-evil`. Paths are case-sensitive;
- the **role** (and mount or namespace) the Hub signs in with for this scope;
- a **probe path** inside those prefixes, which **Test connection** reads to check the scope;
- the **Vaults** that may use it (tick them under the scope).

Give each scope its own role in the provider, limited to the same paths. Then the provider's own
policy keeps Organizations apart too, not only the Hub.

In a Vault, **Add a Provider entry** picks a scope and a reference, for example
`kv/acme/app#token`. The value is read from the provider each time a turn, terminal or script
starts. It is never stored in the Hub and never shown. An Organization's Admins can add these only
through the scopes allowed to their Vault. You can also add one **Direct**, without a scope.

Narrowing or deleting a scope, or taking it away from a Vault, first lists the entries that would
break and asks you to confirm. After that, those entries show «broken» and are no longer
delivered. Removing a provider shows the same list first.

### Connect OpenBao or HashiCorp Vault

The Hub reads KV secrets (v1 and v2) from OpenBao, or from HashiCorp Vault, which speaks the same
API. It signs in by itself and keeps its token only in memory.

1. **In OpenBao**, give each Organization its own policy and role. For a Hub running in
   Kubernetes as the ServiceAccount `t3-hub`:

   ```sh
   bao auth enable kubernetes
   bao write auth/kubernetes/config kubernetes_host=https://kubernetes.default.svc
   bao policy write acme-read - <<'EOF'
   path "kv/data/acme/*" { capabilities = ["read"] }
   EOF
   bao write auth/kubernetes/role/t3-acme \
     bound_service_account_names=t3-hub bound_service_account_namespaces=t3 \
     token_policies=acme-read ttl=1h
   ```

   On a KV v1 mount the policy path has no `data/`: `path "legacy/acme/*"`.

2. **Platform → Secret providers → Add provider**, kind **OpenBao / HashiCorp Vault**:
   - **Address**: `https://…`. Plain `http://` works only to `localhost` (`bao server -dev`).
     With several nodes, point it at the active node or the load balancer: the Hub does not
     follow a redirect to another host.
   - **KV mounts**: one per line with its version, like `kv v2` or `legacy v1`.
   - **CA certificate**: the PEM of a private CA, if the server uses one. It is added to the
     system's CAs. Certificate checks cannot be turned off.
   - **Sign-in**:
     - **Kubernetes**: the role. The token file defaults to the Pod's ServiceAccount token.
     - **JWT from a file**: the role and the token file.
     - **AppRole**: the role ID and the secret ID.
     - **Client certificate**: the certificate (PEM) and its private key.
     - **Token**: a token. Use it only to try things out. The Hub cannot sign in again with it,
       so you replace it here when it expires.

   The secret ID, private key or token is kept in the Hub's secret store and never shown again.
   It can also be read from another secret provider.

3. **Test connection** signs in and checks the token.
4. Add a **Provider scope** for each Organization: its **role** (`t3-acme`) and its allowed paths
   (`kv/acme`). The Hub then signs in with that role for that scope's entries, so OpenBao's own
   policy keeps Organizations apart. A scope can change the role, the sign-in mount and the
   namespace, but not the sign-in method.

A reference is `mount/path#field`, for example `kv/acme/app#token`. On a KV v2 mount,
`kv/acme/app?version=3#token` reads a fixed version. Without one, the latest version is read, and
a changed value reaches the Hub within the refresh interval (5 minutes).

**Files the Hub reads to sign in.** A token file is read only if it sits under one of the
directories in `T3CODE_SECRET_PROVIDER_FILE_ROOTS`. Set that variable in the Hub's environment,
not in Settings, as absolute directories separated by `:`. It defaults to `/var/run/secrets`,
where Kubernetes puts ServiceAccount tokens. The file must still be inside one of those
directories once links are followed, and it must be a regular file of at most 64 KiB. Any other
path is refused when the provider is saved, and again at each sign-in, and is never opened. This
stops a settings change from sending a file the Hub can read to an address someone typed in.

### Vaults: files and templates

**Delivery** says how an entry reaches the agent:

- **Environment variable** (the default): the variable holds the value.
- **File**: the value is written to a file in memory on the Thread's machine,
  readable only by the user T3 runs as. The variable holds the file's path, so
  `KUBECONFIG`, `GOOGLE_APPLICATION_CREDENTIALS` and the like work as tools expect.
  The file goes when the last terminal, script or session of that Thread ends on
  the machine, and the machine clears them all when T3 starts.
- **Not delivered**: no process gets it by itself; it only feeds a template of the
  same Vault. Settings warns you while no template uses it.

A file is never written to a disk. A machine with no folder in memory (macOS,
Windows, or Linux without `/dev/shm` or `$XDG_RUNTIME_DIR`) refuses to start a
Thread that would get one, and says which entries. Switch those entries to
**Environment variable** if you accept that. A machine that has not been updated
refuses too, until you update it.

A **Template** (in **Kind**) composes a value from entries of its own Vault, such
as a kubeconfig or a `DATABASE_URL`. Write `{{ NAME }}`, or `{{ NAME | filter }}`
with `base64`, `base64decode`, `urlencode`, `json` (escaped for inside a JSON
string), `trim` or `path` (the path of that entry's file; the entry must be
delivered as a **File**). Filters chain left to right. Write `{{"{{"}}` for a
literal `{{`. A template never names another template or another Vault's entries,
and the form previews it with `[NAME]` in place of each value.

A template is a Variable only if every entry it uses is one; otherwise it is a
sealed Secret, never revealed. If one of its entries cannot be read, the Thread's
turn does not start. Its text and each long line of a file (a certificate, a key)
are hidden in the Thread's history like any Secret.

### Workload identity: tokens instead of stored credentials

The Hub can sign a short-lived token for each Thread. Kubernetes, OpenBao or
HashiCorp Vault, AWS, Google Cloud and Azure can trust the Hub instead of a
credential you store for a Space. Their own logs then show which User and Thread
acted.

1. **Give the Hub an issuer.** Set `T3CODE_IDENTITY_ISSUER` to the Hub's public
   origin, for example `https://hub.example.com` (`https://`, no path). Without
   it the Hub uses `T3CODE_PUBLIC_URL`. With neither, workload identity is off and
   the Hub refuses identity entries. The issuer never comes from the address a
   request names.
2. **Verifiers fetch its public keys** from
   `<issuer>/.well-known/openid-configuration` and
   `<issuer>/.well-known/jwks.json`. These answer without a sign-in, so an access
   proxy in front of the Hub must let `/.well-known` through. They hold public keys
   only. Until an identity entry or an OpenBao provider using the Hub's identity
   exists, they answer like any unknown page.

   A verifier inside your network can fetch them from the Hub's internal
   address instead, such as Kubernetes' `issuer.discoveryURL` or OpenBao's
   `oidc_discovery_url`. Note that address down as
   `T3CODE_IDENTITY_DISCOVERY_URL_INTERNAL` in your setup. The Hub itself does not
   read it.

3. **Add an entry.** In a Vault, the Owner picks **Kind → Workload identity**, an
   **Audience** (what the verifier expects in `aud`) and a **Lifetime** (10 minutes
   unless you choose 1 to 60). Only the Owner adds, changes or deletes these. The
   entry is always a sealed **File**: the variable holds the token's path, and the
   Hub writes a new token there before the old one expires, while the Thread runs.
   A template uses it only as `{{ NAME | path }}`.

The token's claims come from the Thread, never from a Vault:

- `sub` is `t3:space:<space id>:project:<project id or ->:user:<login name>`;
- `username` is the login name;
- `groups` is `["t3:space:<space id>"]`;
- it also carries `installation`, `user_id`, `space_id`, `space_name`, `organization`,
  `project_id`, `thread_id`, `root_thread_id`, `environment_id`, `environment_kind`
  (`hub`, `sandbox`, `dedicated` or `personal`) and `role`.

Each token is audited as `identity.issue` (its audience, subject, id and expiry,
never the token).

The signing keys never leave the Hub. They rotate every 30 days: the next one is
published 7 days early and the old one stays published 7 days after. Restoring
the master key (`t3 secrets key import`) makes new keys, so verifiers pick up the
new keys on their own.

**Kubernetes** (`--authentication-config`, API server 1.30 or later):

```yaml
apiVersion: apiserver.config.k8s.io/v1beta1
kind: AuthenticationConfiguration
jwt:
  - issuer:
      url: https://hub.example.com
      discoveryURL: http://t3-hub.t3.svc:3773/.well-known/openid-configuration
      audiences: ["kubernetes"]
    claimMappings:
      username: { claim: username, prefix: "t3:" }
      groups: { claim: groups, prefix: "" }
    claimValidationRules:
      - expression: "claims.environment_kind in ['sandbox', 'dedicated']"
```

Bind each Space's group (`t3:space:<space id>`) to a Role with a RoleBinding. A
Vault entry with audience `kubernetes`, plus a kubeconfig template with
`tokenFile: {{ KUBE_TOKEN | path }}`, gives the Thread `kubectl`.

**OpenBao or HashiCorp Vault** (JWT auth):

```sh
bao auth enable jwt
bao write auth/jwt/config oidc_discovery_url=https://hub.example.com bound_issuer=https://hub.example.com
bao write auth/jwt/role/acme role_type=jwt user_claim=sub bound_audiences=vault \
  bound_claims='{"space_id":"<space id>"}' token_policies=acme-read token_ttl=10m
```

A Thread then signs in with `bao write auth/jwt/login role=acme jwt=@$BAO_TOKEN_FILE`.
The Hub can sign in this way too. Pick **This Hub's own identity (JWT)** as the OpenBao
provider's sign-in, with the role and audience. Its tokens have `sub` set to
`t3:hub:<installation>` and `scope` set to the Provider scope's id (or `direct`), so a
role can be bound per scope with `bound_claims`. No credential is stored for it.

**AWS:** create an IAM OIDC identity provider for the issuer with the audience you
chose. Put `AWS_ROLE_ARN` in a Variable and the identity entry in
`AWS_WEB_IDENTITY_TOKEN_FILE`, which takes a path, so the SDKs assume the role.

**Google Cloud:** create a workload identity pool provider for the issuer. A
template entry renders the `external_account` JSON with
`"credential_source": { "file": "{{ GCP_TOKEN | path }}" }`, delivered as a
**File** in `GOOGLE_APPLICATION_CREDENTIALS`.

**Azure:** add a federated credential to an app registration for the issuer and
`sub`. Put `AZURE_CLIENT_ID` and `AZURE_TENANT_ID` in Variables and the identity
entry in `AZURE_FEDERATED_TOKEN_FILE`.

Anyone who can read a Thread's files on a shared Sandbox can read its token while
it lives. Keep lifetimes short.

### Invite people

To add someone to an organization, switch to it in the Space selector, choose
**Invite people**, pick a Role and press **Create invite link**. Admins invite
Members and Guests; only the Owner invites Admins. Copy the link and send it over
any chat app: it is shown only once, works once and expires after 7 days. **Space settings → Invitations**
lists every invitation with its status (pending, accepted, expired or
revoked) and has **Revoke** for pending ones.

Opening the link shows the organization, the Role and who invited you, and tells
you that the Owner can see your Personal space. With Keycloak on, choose **Sign
in with Keycloak to accept**: you sign in there and land signed in, in that
organization, with a User created from your Keycloak account. An invitation for
Admin needs a Keycloak sign-in with a second factor. While the Hub still allows
local sign-in for everyone, you can instead create an account with a passkey, or
a sign-in name and password (an Admin who picks a password also sets up an
authenticator app on the same page). If you are already signed in, **Accept
invitation** adds the organization to your account instead. The mobile app
cannot accept invitations yet; open the link in a browser. Someone you invite
starts in your organization, not in the Owner's setup.

### Manage members

Switch to the organization and choose **Space settings** in the Space
selector, then **Members**. Everyone in it sees who belongs and with which Role. Admins change
Members' and Guests' Roles and remove them; only the Owner names Admins, changes
them or removes them. Whoever is removed or leaves loses access at once, on every
open device, and what they created stays in the organization. To come back they
need a new invitation. **Leave organization** in **Space settings → General** lets
anyone but the Owner leave.

An Admin needs a second factor. With Keycloak that is the sign-in itself: the
Admin signs in to Keycloak with one, or the Hub says **Retry with second
factor** and sends them back to confirm it there; an Admin promoted from a weaker
sign-in is signed out until they do. Locally it is a passkey, or a password
together with an authenticator app: someone made Admin who signs in with only a
password stays a Member until they add an app, and the sidebar shows **Set up an
authenticator app to become Admin**, which opens **User settings → Account**.
Invitations an Admin made end when they are removed or are no longer an Admin,
and so do the guest links they created.

For someone who signs in with Keycloak, a lost password or second factor is
Keycloak's to solve. For someone with a local account, the Owner can send a
reset link: **Reset link** next to their name in **Space settings → Members**
creates one. It works once and expires after an hour. If Keycloak is on, opening
it offers **Continue with Keycloak**, which connects their Keycloak account to
the User; that also removes their local passkeys, password and authenticator
app. Otherwise it lets them register a new passkey, or choose **Set a new
password instead**. Either way the old ones stop working and every device is
signed out. Anyone holding the link can take over the account, so send it only
to them. While local sign-in is closed, a reset link of anyone but the Owner can
only connect Keycloak.

### Registration modes and Platform invitations

Under **Platform → Registration** the Owner chooses who gets a new User when
someone signs in with Keycloak:

- **Invitation only** (the default): a new person needs an Invitation to an
  organization or to the Hub, or belongs to a Keycloak group you mapped.
- **Open:** anyone who signs in gets a User with no organization. The Hub warns
  that the terms of use people accept are not in place yet; keep it for a Hub
  that is not public.
- **Closed:** only a Platform invitation adds someone new.

The mode never touches people who already have a User. A **Platform invitation**
is the Owner's way to give one person a User by hand whatever the mode: under
**Registration**, create one and send the link (shown once, single use, 7 days,
revocable). It creates a User and nothing more: no organization, no Role. Someone
who already has a User is told so and the link stays unused. A person who
already has a local account does not register again: they sign in, then use
**Connect Keycloak** under **User settings → Account**, which moves that account
to Keycloak (their passkeys, password and authenticator app are removed and
their other sessions end), or the Owner sends a reset link.

### Keycloak groups and Memberships

A Keycloak group can give people a Membership. In **Platform → Keycloak** map a
group to an organization and a Role; only organizations you steward can be
chosen (see [Publish the Hub on your domain](./public-hub.md#sign-in-with-keycloak)
for the claim). At every sign-in and check, people in the group get that
Membership, marked managed by Keycloak: nobody, you included, can change its Role,
remove it or leave it by hand. In **Invitation only**, a mapped group lets a new
person in without an Invitation.

Lowering a mapping's Role lowers its people when you save; raising one applies at
their next sign-in. Only leaving the group in Keycloak removes the Membership.
When a mapping is deleted, or no longer applies, its Memberships stop being
managed and stay as they are, with their Role, for you to handle by hand.

### Archive, restore or delete an organization

The Owner can pause an organization: in **Space settings → General**, **Archive
organization** hides it from its Members at once, on every open device, stops its
running threads and keeps its scheduled tasks from running. Nothing new starts in
it, not even from the Owner. The Owner still sees it in the Space selector under
**Archived**, where **Restore organization** brings it back as it was. Only an
archived organization can be deleted: **Delete organization** asks you to type its
name, then deletes its projects, threads, members and invitations for good, its
own vault with every group and secret, and its AI accounts (they also leave the AI
gateway). Every loan to it ends, and a machine lent to it stops serving it at once;
every loan it gave ends too. Groups of the Owner's that it was allowed keep their
secrets and only lose that organization. Machines dedicated to it stay: the Owner
sees them, with no Space, and removes them or dedicates them elsewhere. While an
organization is archived, its vault, AI accounts and machines are kept but not
used, and machines lent to it run nothing until it is restored.

### Move a project to another Space

In **Project settings**, a project you may move shows **Move to another Space**
with a **Move to…** list of the Spaces it can go to. You need to be an Admin where
the project is (or its owner, for your Personal space) and an Admin where it goes.
The Owner can move any project, except into or out of someone else's Personal
space, which the Owner only reads; a removed user's frozen Personal space is the
exception, and the Owner can move projects out of it. All its threads move with it,
and who can see it changes at once. Stop its running threads first: the move is
refused while any of them runs, and says which. In the new Space the project uses
that Space's vaults and AI accounts: nothing of the Space it leaves follows it,
your own vault and AI accounts included when it leaves your Personal space.
Before you confirm, the dialog lists the vault groups its threads stop receiving,
each with whose vault it is, and the AI accounts they lose; the project's own
group choices that do not reach the new Space are dropped, so allowing such a
group there later does not bring it back by itself.
Threads that ran on a machine the new Space does not use need an environment
after the move. Threads on someone's personal machine stay there, and only that
person reaches their files. The dialog lists both. You can bring your own
along: pick one of the new Space's environments (its Sandbox, a machine
dedicated to it, or the Hub machine) and they move after the project, with
their last checkpoint. Someone else's are only listed, because only they can
move them. A thread whose files you can't reach says **On a machine you can't
use**. On your own machine, in a shared Space, it says **Only you can reach
these files** and offers **Move…**.

### Join a machine to your Hub

Your PC, laptop or another server can become one of the Hub's Environments, so
work can later run there. On that machine, run:

```bash
t3 join https://hub.example.com
```

It prints a link to the Hub's **Register this machine** page and opens it in a
browser on that machine; add `--no-browser` to only print it, and open the link
on any device, your phone included. Sign in with your own account, check the
operating system, hostname and request time, change the name if you like, and
confirm with your passkey, your password and authenticator code, or Keycloak. Back on the
machine, `t3 join` says who approved it (`Approved by Grace (grace) as their
personal machine. Register it as theirs? [y/N]`); answer `y` only if that is
you, since anyone who saw the link could have approved it. Without a terminal,
add `--owner <your sign-in name>` (or your user id if you sign in only with a
passkey): the machine is registered only if that user approved it. Every user
can add their own machines; nobody needs a permission from the Owner. The machine
becomes the personal machine of whoever approved it: only they run work on it,
in any of their Spaces. Other users never see it; the Owner sees every machine
but runs nothing on someone else's. Each user sees their machines in **Settings
→ Environments**, where they rename and remove them; the mobile app lists them
under **Your machines**. Turning a user off stops their machines until they are
turned back on; removing them removes their machines. The Hub's address must be `https://`; plain `http://` is accepted
only for a Hub on the same machine.

Joining a server that already has its own users or threads cuts them off, since
a joined machine serves no sign-in; `t3 join` refuses unless you add `--force`.

Then start the joined machine's server with `t3 serve` (or restart it). A
joined machine serves no web app and no sign-in of its own: it keeps one
connection out to the Hub, so you open no ports, and it reconnects by itself
after a reboot or network drop. `t3 status` shows its Hub and whether it is
connected; `t3 leave` removes it from the Hub.

In the desktop app you can do the same without a terminal: in **User settings → Machines → This computer**, under **This app**, turn on **Use this computer as an
Environment**, enter the Hub's address and choose **Join**. The approval page
opens in your browser; once you approve, the app shows who approved it: choose
**Register as theirs** if that is you (or **Not me**), and it starts this computer's
Environment server by itself and shows whether it is connected. It runs apart
from the app's own local environment, in the `joined-environment` folder of
the T3 home, and the app stays connected to your Hub as before. Turning the
setting off stops that server and turning it on starts it again; it also starts
with the app. With **Keep running when the window is closed** on, closing the
window keeps the app, and this computer's Environment, running; quit the app to
stop it. **Leave** removes this computer from the Hub.

In **User settings → Machines**, **Machines on this Hub** lists every machine
with its status (online, reconnecting or offline; a Sandbox is running, stopped,
starting or failed to start), how it is used (Sandbox of a Space, dedicated to a
Space, or someone's personal machine), when it was last seen, its
providers and their versions, and its free CPU, memory and disk. **Rename**
changes its name; **Remove** disconnects it at once and its credential stops
working, so a lost machine loses access immediately. The Hub machine itself is
always listed and cannot be removed. Joining, renaming and removing are recorded
in the audit log. On mobile, the Owner sees the same list, read-only, under
**User settings → Machines**, with each machine's use, Space and status.

### Run Threads on a joined machine

When your Hub has another machine, the composer of a new Thread shows an
**Environment** picker. Pick the machine and send: the agent, its checkpoints and
the Project's files are on that machine, while the conversation, approvals and
diffs stream to every client through the Hub. The Thread's header shows where it
runs and whether that machine is online, reconnecting or offline, and so does the
sidebar for Threads off the Hub machine; both change on their own when the machine
drops or returns (a machine shows **Reconnecting** at once and **Offline** about a
minute later). A machine that is offline, or that lacks the selected provider, is
listed but can't be picked, with the reason. Only the machine's owner can run
Threads on it; everyone else runs on the Hub machine.

Your apps connect only to the Hub, never to the machines themselves: one sign-in
shows every Thread, whichever machine runs it, and a Thread's link (`/<thread>`)
stays the same wherever it runs. Older links that also named an environment still
open the Thread.

To skip the picker, open the Project's settings and set **Preferred environment**
to a machine you can use. New Threads in that Project start there unless someone
picks another machine in the composer; a person who can't use that machine starts
on the Hub machine instead.

The machine works in its own copy of the Project, under its `projects` folder in
the T3 home. The first Thread there clones it from the Project's `origin` remote
on the Hub; a Project without one must already be checked out on the machine.
New worktrees can't be made on a joined machine yet, so start such Threads in
the Project's checkout (moving a Thread that has one, below, makes it there). Each machine uses the provider sign-ins it already has.
**User settings → Machines** counts the Threads running on each machine.

After each turn the machine uploads the turn's checkpoint, with your uncommitted
changes, to the Hub, which keeps its own git repository per Project. Turn and
Thread diffs then open even while that machine is off, and undoing a turn works
there from the Hub's copy. Until the upload finishes the turn's changed files
say **Checkpoint not uploaded yet**; a failed upload retries by itself, and right
away when the machine reconnects. While the disk the Hub keeps its data on is
almost full (under 5% or 512 MiB free), the Hub takes no uploads, so it never
fills; they wait until there is room. The Hub's repository is separate from your
own remotes: checkpoints are never pushed to `origin`. A machine can only reach
the repositories of Projects its owner works in, and loses access as soon as it
is removed.

Checkpoints skip what `.gitignore` ignores, and two more things even without a
`.gitignore`: untracked files over 50 MiB, and untracked dependency and build
folders (`node_modules`, `.venv`, `venv`, `__pycache__`, `.next`, `.nuxt`,
`.svelte-kit`, `.turbo`, `.parcel-cache`, `.gradle`, `target`, `dist`). Undoing
a turn leaves them exactly as they are: it neither deletes nor overwrites them.
A turn that skipped large files says **N files not saved**, with their names.
Committed files are always saved. To keep one of those folders in checkpoints,
add a line like `!dist/` to the Project's `.gitignore`.

A Thread's terminals, its Files panel, file search and previews open on the
machine it runs on, in that machine's copy of the Project. When the machine is
off they say **Environment offline** instead; nothing you type or save is kept
for later, so start the machine and try again.

Images, PDFs, HTML pages (with the images and styles they load), videos and
downloads from the Files panel also come from that machine, streamed through the
Hub; the Hub keeps no copy of them. Only files inside the Thread's workspace
there open this way: a link to a file elsewhere on that machine says so instead.
A link you were given stops working once the Thread moves to another machine;
open the file again. A machine on a release from before this says
**<machine> needs an update to preview and download this Thread's files**:
install the Hub's release of T3 on it and start it again.

### Download files and folders

Right-click a file in the Files panel and choose **Download** to save it as it is.
For a folder, or several selected items, choose **Download as .zip**. Small
downloads start at once. Above 500 MB, or when the download needs more than one
.zip file, you confirm it first. Large folders are split into .zip files of up
to 2 GB each (`name-part-1-of-3.zip`, and so on). The **Downloads** card in the
corner shows each part's progress, and lets you cancel a part or retry it.

`.git` and `node_modules` are left out unless you include them in the
confirmation. Links to other places are never followed. Anything left out is
listed in `SKIPPED.txt` inside the archive. For a Thread that runs on another
machine, you can download single files up to 512 MB, but not folders yet.

### Run Threads in your Space's Sandbox

Every Space has a **Sandbox**: a server of its own that the Hub runs for that
Space, with its own files, Project checkouts and provider sign-ins. The Hub
itself runs no agents: a Thread you start without choosing a machine runs in its
Space's Sandbox (or on the Project's **Preferred environment**, while that one
can take it). The composer's **Environment** picker lists it as **<Space> Sandbox** (for example
**Acme Sandbox**) beside your machines. The first time, the
Hub creates the Sandbox, and later Threads reuse it. Threads that ran on the Hub
machine before Sandboxes say **Needs an environment**; move them to the Sandbox
or one of your machines to go on.

Sandboxes need Podman on the Hub's machine (see below). Until the Hub can run
them they are not listed, and a new Thread can only run on a machine of your
own: the composer says **No Environment can run this Thread** with the reason
(for example that the Hub has no Podman, or does not listen on loopback only)
until you pick one. A Sandbox stops by itself
after 30 minutes with no turns, open terminals or previews
(`T3CODE_SANDBOX_IDLE_SECONDS` on the Hub changes it), and starts again when you
send a message, open a terminal or browse its files; meanwhile the Thread says
**Starting the Sandbox…**. If it cannot start, the Thread says why with **Try
again**.
Only Admins and Members of the Space can run Threads there (not Guests), and
only that Space's Threads run in it; another Space's Sandbox never shows in the
picker. A Sandbox reaches only its own Space's repositories on the Hub. Turns,
checkpoints, terminals and moves work as on a joined machine.

Agents in a Sandbox can create, read and edit Word, PowerPoint, Excel and PDF
files without installing anything: ask for a report, a deck or a spreadsheet
and the agent writes the file in the Project, and can turn it into a PDF. They
can also browse websites with T3's browser, for example to fill in a form on a
site you sign them in to. The Sandbox has no desktop, so it cannot open Office
or other apps with a window.
Sandboxes made from an older image get this once the Owner builds the image
again.

To run Sandboxes, the Hub's machine needs:

- **Rootless Podman** 3.4 or newer with `slirp4netns`, and subuid/subgid ranges
  for the user the Hub runs as (`/etc/subuid`, `/etc/subgid`).
- **The Sandbox image**, `localhost/t3code-sandbox:<version>` (or another one
  named in `T3CODE_SANDBOX_IMAGE`), built as below.
- **A Hub that listens on loopback only.** A Sandbox's container can reach every
  other address of the machine, so start the Hub with `T3CODE_HOST=127.0.0.1`
  and publish it through a reverse proxy (or `t3 up`). A Hub listening on
  `0.0.0.0` or a LAN address runs no Sandboxes, and `t3 serve` warns at startup
  when Podman is there but Sandboxes are off for that reason.

Each Sandbox has CPU, memory, process and disk limits: the Owner sets the
defaults (2 CPUs, 4 GiB of memory, 4096 processes, 20 GiB of disk to begin with)
and a Space's own in **Platform → Sandboxes**, which also shows
each Sandbox's status, uptime, use and image, and lets the Owner start, stop
and restart it; a Space's Admins see their Sandbox there too. A Space whose
Sandbox runs only on a dedicated machine has a row there too, where the Owner
changes its limits. CPU, memory and
process limits apply on the Sandbox's next start, and Podman enforces them only
when the Hub runs in a systemd user session (with `dbus-user-session`
installed): otherwise Settings shows **Limits not enforced on this host** and
why. The disk limit is the Hub's own: a Sandbox whose files go over it stops,
its running turns end saying so, and its Threads say its disk is full until the
Owner raises the limit and starts it again. The Hub checks every minute, so a
Sandbox can briefly go past its limit: keep the Sandboxes' folder
(`<Hub home>-sandboxes`) on a disk of its own (or a size-capped mount) so it can
never fill the disk the Hub keeps its data on. Whatever the limits, no Sandbox
runs while that disk has less than 5% (at most 10 GiB) free. A Sandbox the Owner
stops from Settings stays stopped until someone starts it.

Each Sandbox runs in a container of its own, with no access to the Hub's
files, other Sandboxes, or anything on the machine's loopback. It reaches the
internet, and the Hub only through a private socket. A Sandbox clones a
Project from the Project's own remote, so use a remote it can reach over the
internet.

#### The Sandbox image

Every Sandbox runs the same image: Debian with Node, git, ripgrep and common
build tools, the CLIs of Claude Code, Codex, OpenCode, Pi and Grok, and the T3
server of the Hub's own version. Build it on the Hub's machine with:

```bash
t3 sandbox image build
```

or, as the Owner, with **Build image** in **Platform → Sandboxes
image**, which shows the build's output as it runs and why it failed if it
did. The first build downloads a few gigabytes and takes several minutes;
later ones reuse most of it. A Hub that started before the image existed runs
Sandboxes once you restart it.

The same section shows the version each Sandbox runs. After a new build, a
stopped Sandbox uses it from its next start. A running one keeps its image
until you choose **Update** beside it; the Hub refuses while a turn is running
there and says so, so updating never interrupts work. Provider sign-ins live
in the Sandbox's own files, not in the image, so they survive every update.
Each build and update is recorded in the audit log.

### The AI gateway

The Hub runs its own copy of [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI),
which later lets agents use the AI accounts you share. It runs only the releases this version
of T3 Code pins, each checked against a checksum kept in T3 Code itself, on the Hub's loopback
address, where only the Hub reaches it. Nothing to install or configure. A machine joined to a
Hub never runs one.

**Platform → AI gateway** shows whether it is running, its version and uptime as they change.
When a T3 Code update pins a newer release, **Update to …** starts it beside the current one
and switches once it answers; **Roll back to …** returns to the one before, and stays there
until you update again. Both are recorded in the audit log. In the desktop app, and on a Hub
run from source (`vp run dev`), the gateway is off until you choose **Turn on** there;
`T3CODE_AI_GATEWAY=managed` or `off` decides instead, on any Hub.

Everyone can add AI accounts of their own in **User settings → AI accounts**, under **Mine**: an API
key, a direct credential, or a subscription you sign in to (one sign-in at a time on the Hub; a
new subscription stays off until you check who it signed in as). Your own accounts serve only
your Threads in your Personal space, first, before anything the Owner allowed you there; nobody
else sees or uses them, and the Owner sees only their name, provider and status. You order,
rename, disable, replace and delete them there; the phone shows them read-only. The Owner's
accounts work as before: allowed to Spaces and Users, and used in the Owner's own Personal space
without an allowance. An organization has its own AI accounts too: its Admins add and manage
them in a section of their own on the same page, and everyone who works in the organization
(Guests included) uses them there, before anything the Owner allowed; Members see their name,
provider and status. Nothing of an organization's reaches another Space or a Personal space.

### Dedicate a machine to an organization

A server of your own, such as a VPS, can serve a whole organization instead of
one person: every Admin and Member of that organization can run its Threads
there, and nobody else sees it. On that machine, with rootless Podman and the
Sandbox image built there (`t3 sandbox image build` on that machine, as for
Sandboxes, above), run:

```bash
t3 join --dedicated Acme https://hub.example.com
```

`t3 join` checks Podman and the image first, and says how to build the image
if it is missing. Open the link as an Admin of Acme (or the Owner): under
**Used by**, **Everyone in Acme (dedicated)** is already chosen (an Admin is
offered only the organizations they run, the Owner every one; anyone else
registers machines only as their own). The machine becomes the organization's,
not yours. Confirm, and
back on the machine answer `y` to `Approved by … as a machine dedicated to
Acme. Register it for Acme? [y/N]`. Then start it with `t3 serve`: it runs the
organization's work inside a Sandbox container, with the same isolation as the
Hub's Sandboxes, so the agents see none of the machine's own files or users.
`t3 status` shows whether that container is running. The container can reach
any service the machine listens to on an address other than `127.0.0.1`, so
it starts only when there is none: bind such services to `127.0.0.1`, or list
the ports the organization may reach in `T3CODE_SANDBOX_HOST_PORTS` (for
example `T3CODE_SANDBOX_HOST_PORTS=22`; the older `T3CODE_DEDICATED_HOST_PORTS`
still works). `t3 status` names any it found.

The organization's Admins and Members see it in the composer's **Environment**
picker for that organization's Threads, and can make it a Project's
**Preferred environment**; Guests see it but run nothing there, and other
organizations never see it. New Threads never land on it unless someone picks
it or the Project prefers it.

In **User settings → Machines** the organization's Admins (and the Owner)
rename and remove its dedicated machines, and **Change use** makes one their
own personal machine again, or dedicates it to another organization they also
run. Your own personal machine's **Change use** dedicates it to an organization
you run. The Owner no longer takes someone else's personal machine (they can
still remove it), and a machine lent to another Space keeps its use until its
loans end. It works only once no
Thread is on the machine: otherwise it names the Threads to move (or delete)
first; archived Threads there don't block it, and need another Environment
when unarchived. The organization's work files on the machine are deleted
with the change, so no other organization or owner ever sees them. Each change
is recorded in the audit log. A dedicated machine follows the change by itself;
a personal machine dedicated this way stops taking work until you restart its
server with `t3 serve`, which then runs that work in a Sandbox container. If
the organization is deleted, the Owner can still rename or remove the machine,
and it runs nothing.

### Lend your machine to another Space

A personal machine you joined with `t3 join` can also work for someone else:
an organization you are in, or the Personal space of someone you share a Space
with (the Owner can lend to anyone's). You keep using it as before; each Space
you lend it to gets its own Sandbox container on it, with the CPU, memory,
processes and disk you give it.

**Before lending.** The machine needs rootless Podman and the Sandbox image
(`t3 sandbox image build` on it), as for a dedicated machine. Its containers can
reach any service the machine listens to on an address other than
`127.0.0.1`, so it hosts nothing until each such port is dealt with. Its
**Lend…** dialog (and `t3 status`) names them, for example:

> its Sandbox containers could reach this machine's 0.0.0.0:22, 0.0.0.0:443,
> 0.0.0.0:8080. Either bind those services to 127.0.0.1, or let Sandboxes reach
> those ports by listing them in T3CODE_SANDBOX_HOST_PORTS …

Bind the services that should stay private to `127.0.0.1`. For services that
are public anyway (SSH, a website), list their ports in the machine's
environment and restart `t3 serve`:

```bash
T3CODE_SANDBOX_HOST_PORTS=22,443 t3 serve
```

Every listed port is shown in the dialog as reachable by the borrowing Spaces.
They reach it as if from the machine itself, which can get past a firewall or
an allow-list by IP address. Only list ports you would show the internet.

**Lend.** In **User settings → Machines**, choose **Lend…** on the machine,
pick the Space and the limits, and confirm. A loan to a Space where you also
decide (an organization you run) starts at once and asks for your passkey or
authenticator code. Any other loan waits for that Space to accept it.

**What you accept as the lender:**

- All the Sandboxes on the machine run as your Linux user. If someone breaks
  out of one, they have your account on that machine, and can reach the other
  Sandboxes. Lend from a Linux user that holds nothing else.
- Their traffic leaves from your machine's address and can reach your network.
- CPU, memory and process limits apply only where the machine's cgroups
  delegate them; the dialog says which ones don't. Disk is measured, not
  capped (see below).

**Accept.** An Admin of the organization, or the owner of the Personal space,
sees the loan under **User settings → Machines → Loans** with the machine, its
lender and its limits, and accepts it with their passkey, authenticator code or
a second factor confirmed in Keycloak. A password alone cannot accept a machine. The acceptance warns: «<Lender>
controls this machine and can see everything that runs on it: files,
processes, the Secrets turns receive and each Thread's AI gateway key.» Only
accept machines of people you trust that much.

Once accepted, the machine appears for that Space's Admins and Members in the
composer's **Environment** picker, marked as lent, and can be a Project's
**Preferred environment**. New Threads never land on it unless someone picks
it. Guests and other Spaces never see it. The lender sees the Sandbox's state
and use, never its Threads.

**Disk.** The machine measures each lent Sandbox's files every minute; both
sides see the size on the loan. Over the loan's disk limit, new turns there are
refused with a message saying how much it uses, and nothing is deleted:
terminals and files keep working so the Space can clean up, or the lender can
raise the limit. If the machine itself runs almost out of disk, the lent
Sandboxes stop and no new turn starts on them, while the owner's own work goes
on.

**Take it back, or give it back.** The lender's **Take back** (in **User settings → Machines → Loans**) or the Space's **Give back** ends the loan at once: no new turn
starts on that machine for the Space. Turns already running are stopped and
get up to two minutes to save their last checkpoint; changes made by hand
since the last turn may be lost. Then the Sandbox and its files are deleted
from the machine, and the Space's Threads that ran there show **needs an
environment**: pick another Environment for each (for example the Space's own
Sandbox) and it continues from its last saved checkpoint, with its history.
Removing the machine from the Hub ends all its loans the same way.

### Add a machine over SSH

Instead of running `t3 join` on a server yourself, an organization's Admins (for the
organizations they run) and the Owner can let the Hub do it. In
**User settings → Machines**, **Add over SSH** asks for the machine's host, port and user (not
`root`), a private key (with its passphrase, if it has one) or the Hub's own SSH agent, the
organization to dedicate it to, its name, and the Hub's address as that machine reaches it.

**Connect** shows the machine's host key: compare it with what
`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` prints on the machine, then **Trust this key
and install**. Only whoever started the run sees it and confirms its key. Each step shows its
output as it runs:

1. **Check the system and Podman.** The machine must run Linux. With systemd, the user needs
   lingering (so the service runs while nobody is logged in): the Hub turns it on if it may,
   otherwise it stops and says what to run as root (`loginctl enable-linger <user>`). If Podman is
   missing and the user can use `sudo` without a password, the Hub installs it; otherwise it stops
   and says what to install. Nothing is installed before these checks pass.
2. **Install T3 Code**, this Hub's version (from your release source, `T3CODE_RELEASE_BASE_URL`),
   and build the Sandbox image there.
3. **Register the machine**, dedicated to the organization, with a one-time grant: nothing to
   approve.
4. **Start its service** (`t3 service install`), and wait until it reaches the Hub.

If a step fails, or you press **Cancel installation** (closing the dialog cancels too), the run
stops there, stops what that step was still doing on the machine, shows that step's output, and
leaves no machine registered; fix the cause and **Try again**. What was already installed there
stays (the output says what, and how to remove it). The key is used for that
run only and forgotten, unless you tick **Keep the key for updates**: then the Hub keeps it in its
secret store until you remove the machine. A machine already installed is not installed again
(remove it first), and a later run to that address that shows another host key is refused. The
registration is in the audit log as `environment.register`, via `ssh`, with the host and never the
key. The Hub never connects to link-local addresses (such as a cloud's metadata service at
169.254.169.254), nor to its own machine (`localhost` or any of its addresses): an organization
there has its Sandbox already.

### Move a Thread to another machine

To go on with a Thread elsewhere, open its menu (its title in the header, or
right-click it in the sidebar) and choose **Move to another Environment**. The
dialog lists the machines you can use with their status, and explains what will
happen; pick one and choose **Move Thread**. If a turn is running you choose
between **Wait for the turn to finish** (the default) and **Stop the turn**.

The Thread's header and the dialog show each step: finishing the turn (or waiting
for your answer, when the turn asked you something), uploading a final checkpoint,
fetching it, preparing the workspace, and ready. **Cancel move**, in the header or
the dialog, stops it before it switches; the Thread stays where it was. While a
Thread moves it takes no new messages, and messages already queued start on the
new machine. When the machine it leaves is online it first uploads everything in
the workspace, including changes you made by hand. On the new machine the Thread
gets a worktree of its own (your shared copy of the Project there is never
changed), with its branch, the files from the checkpoint, and the Project's setup
script run in it, which also rebuilds ignored files such as dependencies; the
script's output shows in the Thread. If the old machine is off, the move continues
from the last checkpoint it uploaded and says which turn that was. A branch the
new machine had with commits of its own is kept under a `refs/t3/recovered/...`
ref there and named in the dialog, never thrown away.

The Thread's link stays the same, and its timeline shows **Moved from Laptop to
Hub machine** (with who moved it and what it continues from). The next turn runs
on the new machine in a fresh session, which starts with a handoff: short notes on
what was done and what is next, written by the Thread's provider on the old machine,
followed by the Thread's most recent messages (long ones cut). When the old machine
is off, the Hub machine writes the notes for the Owner's own Threads; for anyone
else's Thread the notes are assembled from the history instead, so your
conversation is never sent with another person's provider account. Keys, tokens
and passwords that look like ones are blanked out first. The agent is told the
notes may be wrong and to check them, and it can search and read the whole
conversation with its `thread_history` tool, which reads only this Thread. The
timeline shows **Handoff to Desktop** with who wrote the notes; open it to read
exactly what the new agent was told. Writing the notes is one model call; if it
fails or takes over three minutes, the move still goes on with notes assembled
from the Thread's history (its last requests and reply and the files it changed),
and the timeline says why. A Thread that stays on its machine resumes its own
session as always, with no handoff. If a
step fails, the Thread stays on the machine it was on and
the dialog says which step failed and why. Only one move of a Thread runs at a
time, only the Thread's creator can move it, and the audit log records each move.

A Thread without a project works the same way. It can start on a joined machine,
in its own folder there (under the machine's `projects/scratch`), and its
checkpoints go to a repository on the Hub of that Thread alone, which only the
machine running it can reach. Moving it takes its folder to the new machine,
with its branches and commits, and with no worktree and no setup script. Git
repositories nested inside the folder don't move, and the timeline says which.
Whatever the new machine's old copy of the folder had is kept under a
`refs/t3/recovered/...` ref, in that folder and on the Hub.

### When a machine goes away

If a Thread's machine drops while a turn runs, the Thread's header, its sidebar row
and the composer say **Paused, environment offline**. The machine keeps what the
agent does meanwhile and sends it when it reconnects, so nothing is lost or shown
twice: if the agent was still running, the turn simply goes on. If the machine's
T3 server stopped too, the turn ends as interrupted ("The agent on Laptop stopped
while Laptop was offline"); send a message to go on there, or move the Thread.
Messages you send to a paused Thread wait in its queue and start when the turn
ends there or once you move it. To move a paused Thread right away, choose **Stop
the turn** in the move dialog: **Wait for the turn to finish** waits for the
machine to come back.

When a machine that was off comes back with changes for a Thread that moved away
in the meantime (files you edited by hand in the Thread's own worktree there,
never uploaded), it puts them on a separate branch in the Hub's repository,
`refs/t3/recovered/<thread>/return/<time>`, and the Thread's timeline says
**Recovered changes from Laptop** with that branch. Nothing is merged and the
machine's own files are left as they are, so you can still bring the changes back
yourself from either place. A Thread that worked in the machine's shared copy of
the Project is not collected from there, since other Threads use it too: its
timeline says which folder on which machine may still hold changes.

**Remove** a machine and its Threads keep all their history but run nowhere: they
say **Needs an environment** and take no new messages until you move them (the
composer offers **Move to another Environment**). A turn that was running there
ends as interrupted.

## Next steps

- [Working with threads](./thread-sidebar.md): start tasks and organize parallel work.
- [Permission modes](./permission-modes.md): choose when agents ask before acting.
- [Remote access](./remote-access.md): connect from another device.
- [Running in the background](./background-service.md): keep a host available.
- [Updating T3 Code](./updating.md): update the app and connected servers.
- [Managed policy](./managed-policy.md): configure T3 Code for everyone on a machine.
