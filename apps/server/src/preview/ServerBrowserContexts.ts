// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date, effecttsgo/global-timers -- Owns Playwright resources, their idle timer and profile folders outside the Effect runtime.
import { constVoid } from "effect/Function";
import * as NodeFSP from "node:fs/promises";
import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { Browser, BrowserContext, BrowserType, CDPSession } from "playwright-core";

import { sandboxDisabled } from "./PreviewBrowserHost.ts";

// Playwright needs its files on disk. createRequire also resolves it from a Node SEA executable.
const requirePlaywright = NodeModule.createRequire(import.meta.url);
const loadPlaywright = () =>
  requirePlaywright("playwright-core") as typeof import("playwright-core");

/**
 * Where one persistent profile lives: `<profilesDir>/<user>/<space>/<profile>`, folders named by
 * `PreviewProfiles` (unguessable, never shared by two Users, two Spaces or two profiles).
 */
export interface ProfilePlace {
  readonly owner: { readonly userId: string; readonly spaceId: string };
  readonly userFolder: string;
  readonly spaceFolder: string;
  readonly profileFolder: string;
}

/** Whose a Space folder is, written in it so a sweep can tell whom it holds. */
const OWNER_FILE = "owner.json";
/** Touched whenever its profile opens or closes; an old one marks a profile nobody uses. */
const LAST_USED_FILE = ".t3-last-used";
/** Chromium's caches, which a profile over its size limit loses first. */
const CACHE_FOLDERS = [
  "Default/Cache",
  "Default/Code Cache",
  "Default/GPUCache",
  "Default/Service Worker/CacheStorage",
  "Default/Service Worker/ScriptCache",
  "GrShaderCache",
  "ShaderCache",
  "GraphiteDawnCache",
];
/** Chromium's HTTP cache per profile; the rest of a profile is cookies and site storage. */
const DISK_CACHE_BYTES = 64 * 1024 * 1024;
/** Folder names `PreviewProfiles` makes; anything else in the profiles folder is not ours. */
const FOLDER_NAME = /^[0-9a-f]{32}$/;

const BADGE_STUB = `if (typeof WorkerNavigator === "function") for (const name of ["setAppBadge", "clearAppBadge"]) WorkerNavigator.prototype[name] = () => Promise.resolve();`;

interface CdpSession {
  send(method: string, params?: object): Promise<unknown>;
  createChildSession(...args: ReadonlyArray<unknown>): CdpSession;
}

// The headless shell binds no BadgeService for service workers and kills the renderer of a
// worker that calls navigator.setAppBadge. Playwright resumes each worker itself, so the stub
// can only go in ahead of that resume through its in-process session; without it nothing is stubbed.
const stubWorkerBadges = (client: Browser | BrowserContext) => {
  const { _connection: connection } = client as unknown as {
    readonly _connection?: {
      readonly toImpl?: (
        client: unknown,
      ) =>
        | { readonly _session?: CdpSession; readonly _browser?: { readonly _session?: CdpSession } }
        | undefined;
    };
  };
  const impl = connection?.toImpl?.(client);
  const root = impl?._browser?._session ?? impl?._session;
  if (!root) return;
  const createChildSession = root.createChildSession.bind(root);
  root.createChildSession = (...args) => {
    const session = createChildSession(...args);
    const send = session.send.bind(session);
    session.send = (method, params) => {
      if (method === "Runtime.runIfWaitingForDebugger") {
        void send("Runtime.evaluate", { expression: BADGE_STUB }).catch(constVoid);
      }
      return send(method, params);
    };
    return session;
  };
};

/** The file operations profiles take, replaceable by tests. */
type ProfileFiles = Pick<
  typeof NodeFSP,
  "mkdir" | "rm" | "writeFile" | "rename" | "utimes" | "readFile" | "readdir" | "stat" | "lstat"
>;

interface Options {
  readonly profilesDir: string;
  readonly executable: () => Promise<string>;
  /**
   * A path that starts `executable`, such as one that moves Chrome out of the server's cgroup.
   * Released after the whole launch call, since Playwright retries the same path after a glibc race.
   */
  readonly launcher?: (
    executable: string,
  ) => Promise<{ readonly path: string; readonly release: () => Promise<void> } | undefined>;
  readonly diagnose?: (executable: string, cause: unknown) => Promise<unknown>;
  readonly env?: NodeJS.ProcessEnv;
  /** Names Chrome in the browser's own user agent, which is all a service worker ever sends. */
  readonly chrome: { readonly version: string; readonly platform: NodeJS.Platform };
  /** Closes the shared browser once it has held no context for this long. */
  readonly idleBrowserMs?: number;
  readonly onContextClose?: (context: BrowserContext) => void;
  readonly browserType?: Pick<BrowserType, "launch" | "launchPersistentContext">;
  readonly fs?: ProfileFiles;
}

const UA_PLATFORMS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "macOS",
  linux: "Linux",
  win32: "Windows",
};

// Chrome froze its user agent apart from the major version.
const UA_SYSTEMS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "Macintosh; Intel Mac OS X 10_15_7",
  linux: "X11; Linux x86_64",
  win32: "Windows NT 10.0; Win64; x64",
};

const chromeToken = (major: string) => `Chrome/${major}.0.0.0`;

const chromeUserAgent = (chrome: Options["chrome"]) => {
  const major = /^\d+/.exec(chrome.version)?.[0];
  const system = UA_SYSTEMS[chrome.platform];
  return major && system
    ? `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) ${chromeToken(major)} Safari/537.36`
    : null;
};

/** Change user agent and Sec-CH-UA together; sites block mismatches. */
const chromeIdentity = (
  browser: { readonly product: string; readonly userAgent: string },
  host: { readonly platform: NodeJS.Platform; readonly arch: string; readonly release: string },
) => {
  // A launch that already named Chrome in the user agent still reports the headless product.
  const version = /^(?:Headless)?Chrome\/((\d+)[\d.]*)/.exec(browser.product);
  const fullVersion = version?.[1];
  const major = version?.[2];
  if (!version || !fullVersion || !major) return null;
  const brands = (names: (version: string) => string) => [
    { brand: "Chromium", version: names(major) },
    { brand: "Google Chrome", version: names(major) },
    { brand: "Not A(Brand", version: names("99") },
  ];
  return {
    userAgent: browser.userAgent.replace(/HeadlessChrome\/[\d.]+/, chromeToken(major)),
    userAgentMetadata: {
      brands: brands((value) => value),
      fullVersionList: brands((value) => (value === major ? fullVersion : `${value}.0.0.0`)),
      platform: UA_PLATFORMS[host.platform] ?? "Unknown",
      platformVersion: host.platform === "linux" ? host.release : "",
      architecture: host.arch.startsWith("arm") ? "arm" : "x86",
      bitness: host.arch.endsWith("64") ? "64" : "32",
      model: "",
      mobile: false,
      wow64: false,
    },
  };
};

export const presentAsChrome = async (
  cdp: CDPSession,
  host: { readonly platform: NodeJS.Platform; readonly arch: string },
) => {
  const browser = await cdp.send("Browser.getVersion");
  const identity = chromeIdentity(browser, { ...host, release: NodeOS.release() });
  if (identity) await cdp.send("Emulation.setUserAgentOverride", identity);
};

export class ServerBrowserContexts {
  private readonly options: Options;
  private readonly contexts = new Map<string, Promise<BrowserContext>>();
  /**
   * Work on profile folders, one step at a time: preparing a profile to open, removing profiles,
   * marking one used. A profile asked for after a removal opens after it.
   */
  private queue: Promise<void> = Promise.resolve();
  /** Persistent profiles whose preparing step has not run: a queued step never waits on them. */
  private readonly preparing = new Set<string>();
  private browser: Promise<Browser> | undefined;
  private closing: Promise<void> | undefined;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private pendingSharedContexts = 0;

  constructor(options: Options) {
    this.options = options;
  }

  private chromium() {
    return this.options.browserType ?? loadPlaywright().chromium;
  }

  private fs(): ProfileFiles {
    return this.options.fs ?? NodeFSP;
  }

  private async launchOptions() {
    const executable = await this.options.executable();
    const env = this.options.env ?? process.env;
    // A page's override never reaches its workers, so the browser itself must name Chrome.
    const userAgent = chromeUserAgent(this.options.chrome);
    return {
      executable,
      env,
      args: [
        "--disable-gpu",
        "--force-device-scale-factor=2",
        "--disable-blink-features=AutomationControlled",
        ...(userAgent ? [`--user-agent=${userAgent}`] : []),
      ],
      ignoreDefaultArgs: ["--enable-automation"],
      headless: true,
      // Only an explicit operator opt-out disables sandboxing. Launch errors never do.
      chromiumSandbox: !sandboxDisabled(env),
    };
  }

  private async launch<A>(executable: string, start: (executablePath: string) => Promise<A>) {
    let release: (() => Promise<void>) | undefined;
    try {
      const launcher = await this.options.launcher?.(executable);
      release = launcher?.release;
      return await start(launcher?.path ?? executable);
    } catch (cause) {
      throw (await this.options.diagnose?.(executable, cause)) ?? cause;
    } finally {
      await release?.().catch(constVoid);
    }
  }

  private sharedBrowser() {
    if (!this.browser) {
      const launched = this.launchOptions().then(async ({ executable, ...options }) => {
        const chromium = this.chromium();
        const browser = await this.launch(executable, (executablePath) =>
          chromium.launch({ ...options, executablePath }),
        );
        stubWorkerBadges(browser);
        browser.on("disconnected", () => {
          if (this.browser === launched) this.browser = undefined;
        });
        return browser;
      });
      this.browser = launched;
      void launched.catch(() => {
        if (this.browser === launched) this.browser = undefined;
      });
    }
    return this.browser;
  }

  private enqueue<A>(step: () => Promise<A>): Promise<A> {
    const run = this.queue.then(step);
    this.queue = run.then(constVoid, constVoid);
    return run;
  }

  private async sharedContext(options?: Parameters<Browser["newContext"]>[0]) {
    clearTimeout(this.idleTimer);
    this.pendingSharedContexts++;
    const launched = this.sharedBrowser();
    try {
      const context = await (await launched).newContext(options);
      context.on("close", () => this.retireWhenIdle(launched));
      return context;
    } finally {
      this.pendingSharedContexts--;
      this.retireWhenIdle(launched);
    }
  }

  private retireWhenIdle(launched: Promise<Browser>) {
    const delay = this.options.idleBrowserMs;
    if (delay === undefined || this.closing || this.pendingSharedContexts > 0) return;
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => void this.retire(launched), delay);
    this.idleTimer.unref();
  }

  private async retire(launched: Promise<Browser>) {
    const browser = await launched.catch(() => undefined);
    if (!browser || this.browser !== launched || this.pendingSharedContexts > 0) return;
    if (browser.contexts().length > 0) return;
    // Cleared first, so a request during the close launches a fresh browser.
    this.browser = undefined;
    await browser.close().catch(constVoid);
  }

  /**
   * The context of a persistent profile (`place`), or with `isolationKey` a throwaway one of its
   * own (incognito, an agent's tab, a tab whose owner is unknown). Never one shared otherwise.
   */
  contextFor(place: ProfilePlace | null, isolationKey?: string): Promise<BrowserContext> {
    if (this.closing) return Promise.reject(new Error("The preview browser is closed."));
    const persistent = isolationKey === undefined ? place : null;
    if (persistent === null && isolationKey === undefined) {
      return Promise.reject(new Error("A preview tab needs a profile of its own."));
    }
    const key = persistent === null ? isolatedKey(isolationKey!) : placeKey(persistent);
    const cached = this.contexts.get(key);
    if (cached) return cached;
    let created: Promise<BrowserContext>;
    if (persistent === null) {
      created = this.sharedContext(CONTEXT_OPTIONS);
    } else {
      this.preparing.add(key);
      created = this.enqueue(async () => {
        try {
          if (this.closing) throw new Error("The preview browser is closed.");
          await this.prepare(persistent);
        } finally {
          this.preparing.delete(key);
        }
      }).then(() => {
        if (this.closing) throw new Error("The preview browser is closed.");
        return this.launchPersistent(persistent);
      });
    }
    const pending = created.then(async (context) => {
      context.on("close", () => {
        // A removal took it out first and deletes its folder: only one that simply closed is used.
        const simplyClosed = this.contexts.get(key) === pending;
        if (simplyClosed) this.contexts.delete(key);
        if (persistent !== null && simplyClosed) {
          void this.enqueue(() => this.touch(persistent)).catch(constVoid);
        }
        this.options.onContextClose?.(context);
      });
      for (const page of context.pages()) await page.close().catch(constVoid);
      if (this.closing) {
        await context.close().catch(constVoid);
        throw new Error("The preview browser is closed.");
      }
      return context;
    });
    this.contexts.set(key, pending);
    void pending.catch(() => {
      if (this.contexts.get(key) === pending) this.contexts.delete(key);
    });
    return pending;
  }

  /** Whose the Space folder is goes in first, so no profile folder exists without it. */
  private async prepare(place: ProfilePlace) {
    const spaceDir = NodePath.join(this.options.profilesDir, place.userFolder, place.spaceFolder);
    await this.fs().mkdir(spaceDir, { recursive: true });
    const ownerFile = NodePath.join(spaceDir, OWNER_FILE);
    const written = `${ownerFile}.${process.pid}-${(this.writes += 1)}.tmp`;
    await this.fs().writeFile(written, JSON.stringify(place.owner));
    await this.fs().rename(written, ownerFile);
    await this.fs().mkdir(this.profileDirectory(place), { recursive: true });
    await this.touch(place);
  }

  private writes = 0;

  private async launchPersistent(place: ProfilePlace) {
    const { executable, args, ...options } = await this.launchOptions();
    const chromium = this.chromium();
    const context = await this.launch(executable, (executablePath) =>
      chromium.launchPersistentContext(this.profileDirectory(place), {
        ...options,
        args: [...args, `--disk-cache-size=${DISK_CACHE_BYTES}`],
        ...CONTEXT_OPTIONS,
        executablePath,
      }),
    );
    stubWorkerBadges(context);
    return context;
  }

  private profileDirectory(place: ProfilePlace) {
    return NodePath.join(
      this.options.profilesDir,
      place.userFolder,
      place.spaceFolder,
      place.profileFolder,
    );
  }

  /** Marks a profile used; never makes a folder a removal deleted. */
  private async touch(place: ProfilePlace) {
    const marker = NodePath.join(this.profileDirectory(place), LAST_USED_FILE);
    const now = Date.now() / 1000;
    await this.fs()
      .utimes(marker, now, now)
      .catch(() => this.fs().writeFile(marker, ""));
  }

  async scratchPage() {
    if (this.closing) throw new Error("The preview browser is closed.");
    const context = await this.sharedContext();
    try {
      const page = await context.newPage();
      page.once("close", () => void context.close().catch(constVoid));
      return page;
    } catch (cause) {
      await context.close().catch(constVoid);
      throw cause;
    }
  }

  async connectDesktopPage(endpoint: string) {
    const { chromium } = loadPlaywright();
    // Only a same-machine desktop backend gets the browser channel, so uploads can pass file paths.
    const browser = await chromium.connectOverCDP(endpoint, { isLocal: true, timeout: 15_000 });
    const page = browser.contexts().flatMap((context) => context.pages())[0];
    if (!page) {
      await browser.close().catch(constVoid);
      throw new Error("The desktop tab has no page.");
    }
    return { browser, page };
  }

  /** Closes the open contexts of every profile whose folders `matches`, then runs `remove`. */
  private removeWhere(
    matches: (folders: ReadonlyArray<string>) => boolean,
    remove: () => Promise<void>,
  ) {
    // Taken now, so a request right after this call opens a new context, after the removal.
    const open = this.takeOpen(matches);
    return this.enqueue(async () => {
      await closeContexts(open);
      await remove();
    });
  }

  /** Takes the contexts of profiles whose folders `matches` out of the pool, to close. */
  private takeOpen(matches: (folders: ReadonlyArray<string>) => boolean) {
    const open = [...this.contexts.entries()].filter(([key]) => {
      const folders = foldersOfKey(key);
      return folders !== null && matches(folders);
    });
    for (const [key] of open) this.contexts.delete(key);
    return open.map(([, pending]) => pending);
  }

  /** One profile of one User, in every Space they have it. */
  clearProfile(userFolder: string, profileFolder: string) {
    return this.removeWhere(
      ([user, , profile]) => user === userFolder && profile === profileFolder,
      async () => {
        const userDir = NodePath.join(this.options.profilesDir, userFolder);
        for (const space of await readFolders(this.fs(), userDir)) {
          await this.fs().rm(NodePath.join(userDir, space, profileFolder), {
            recursive: true,
            force: true,
          });
        }
      },
    );
  }

  /** Every profile of a User, or only those of one of their Spaces. */
  removeProfiles(userFolder: string, spaceFolder?: string) {
    return this.removeWhere(
      ([user, space]) =>
        user === userFolder && (spaceFolder === undefined || space === spaceFolder),
      () =>
        this.fs().rm(
          NodePath.join(
            this.options.profilesDir,
            userFolder,
            ...(spaceFolder === undefined ? [] : [spaceFolder]),
          ),
          { recursive: true, force: true },
        ),
    );
  }

  /** Every User's profiles: the Owner's explicit action. */
  clearAll() {
    return this.removeWhere(
      () => true,
      async () => {
        for (const user of await readFolders(this.fs(), this.options.profilesDir)) {
          await this.fs().rm(NodePath.join(this.options.profilesDir, user), {
            recursive: true,
            force: true,
          });
        }
      },
    );
  }

  /**
   * In one step, so no profile opens halfway through it: each Space folder (of `userFolder`, or
   * every one) whose owner `keep` refuses goes, its open profiles closed first. A folder that does
   * not say whose it is gets `owner` null. Profiles asked for after this call are left alone.
   */
  reconcile(keep: (entry: SpaceFolder) => Promise<boolean>, userFolder?: string) {
    return this.enqueue(async () => {
      for (const entry of await this.spaceFolders(userFolder)) {
        if (await keep(entry)) continue;
        const open = this.takeOpen(
          (folders) =>
            folders[0] === entry.userFolder &&
            folders[1] === entry.spaceFolder &&
            !this.preparing.has(placeKeyOf(folders)),
        );
        await closeContexts(open);
        await this.fs().rm(
          NodePath.join(this.options.profilesDir, entry.userFolder, entry.spaceFolder),
          { recursive: true, force: true },
        );
      }
    });
  }

  private async spaceFolders(onlyUser?: string) {
    const found: Array<SpaceFolder> = [];
    const users =
      onlyUser === undefined ? await readFolders(this.fs(), this.options.profilesDir) : [onlyUser];
    for (const userFolder of users) {
      const userDir = NodePath.join(this.options.profilesDir, userFolder);
      for (const spaceFolder of await readFolders(this.fs(), userDir)) {
        const owner = await this.fs()
          .readFile(NodePath.join(userDir, spaceFolder, OWNER_FILE), "utf8")
          .then(parseOwner)
          .catch(() => null);
        found.push({ userFolder, spaceFolder, owner });
      }
    }
    return found;
  }

  /**
   * Bounds what profiles keep: a closed one unused for `maxIdleMs` goes; one over `maxBytes`
   * loses its caches, then everything if that is not enough. Sizes are read outside the queue;
   * each deletion takes it only briefly, and only for a profile still closed then.
   */
  async sweep(limits: ProfileLimits) {
    for (const userFolder of await readFolders(this.fs(), this.options.profilesDir)) {
      const userDir = NodePath.join(this.options.profilesDir, userFolder);
      for (const spaceFolder of await readFolders(this.fs(), userDir)) {
        const spaceDir = NodePath.join(userDir, spaceFolder);
        for (const profileFolder of await readFolders(this.fs(), spaceDir)) {
          const key = placeKeyOf([userFolder, spaceFolder, profileFolder]);
          const directory = NodePath.join(spaceDir, profileFolder);
          if (this.contexts.has(key)) continue;
          const whileClosed = (step: () => Promise<void>) =>
            this.enqueue(async () => {
              if (!this.contexts.has(key)) await step();
            });
          if (await idle(this.fs(), directory, limits)) {
            // Used since? Then it stays.
            await whileClosed(async () => {
              if (await idle(this.fs(), directory, limits))
                await removeDirectory(this.fs(), directory);
            });
            continue;
          }
          if ((await sizeOf(this.fs(), directory)) <= limits.maxBytes) continue;
          await whileClosed(async () => {
            for (const cache of CACHE_FOLDERS) {
              await removeDirectory(this.fs(), NodePath.join(directory, cache));
            }
          });
          if ((await sizeOf(this.fs(), directory)) > limits.maxBytes) {
            await whileClosed(() => removeDirectory(this.fs(), directory));
          }
        }
      }
    }
  }

  close() {
    this.closing ??= this.dispose();
    return this.closing;
  }

  private async dispose() {
    clearTimeout(this.idleTimer);
    await Promise.allSettled([
      // Profile folders being prepared or removed: a removal in progress finishes first.
      this.queue,
      ...[...this.contexts.values()].map(async (pending) => (await pending).close()),
    ]);
    const browser = await this.browser?.catch(() => undefined);
    await browser?.close().catch(constVoid);
    this.contexts.clear();
  }
}

/** A Space folder of the profiles, and whose it says it is: null when it does not say. */
export interface SpaceFolder {
  readonly userFolder: string;
  readonly spaceFolder: string;
  readonly owner: { readonly userId: string; readonly spaceId: string } | null;
}

export interface ProfileLimits {
  readonly now: number;
  readonly maxIdleMs: number;
  readonly maxBytes: number;
}

const isolatedKey = (isolationKey: string) => JSON.stringify(["isolated", isolationKey]);
const placeKeyOf = (folders: ReadonlyArray<string>) => JSON.stringify(folders);
const placeKey = (place: ProfilePlace) =>
  placeKeyOf([place.userFolder, place.spaceFolder, place.profileFolder]);
const CONTEXT_OPTIONS = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 };

const closeContexts = (open: ReadonlyArray<Promise<BrowserContext>>) =>
  Promise.all(
    open.map(async (pending) => {
      const context = await pending.catch(() => undefined);
      await context?.close();
    }),
  );

const removeDirectory = (fs: ProfileFiles, directory: string) =>
  fs.rm(directory, { recursive: true, force: true });

/** Whether nobody opened the profile in `directory` for `maxIdleMs`; never marked counts. */
const idle = async (fs: ProfileFiles, directory: string, limits: ProfileLimits) => {
  const used = await fs.stat(NodePath.join(directory, LAST_USED_FILE)).catch(() => null);
  return used === null || limits.now - used.mtimeMs > limits.maxIdleMs;
};
/** The folders of a persistent profile's key; null for an isolated context's. */
const foldersOfKey = (key: string): ReadonlyArray<string> | null => {
  const parsed = JSON.parse(key) as ReadonlyArray<string>;
  return parsed[0] === "isolated" ? null : parsed;
};

const parseOwner = (text: string) => {
  const parsed = JSON.parse(text) as { readonly userId?: unknown; readonly spaceId?: unknown };
  return typeof parsed.userId === "string" && typeof parsed.spaceId === "string"
    ? { userId: parsed.userId, spaceId: parsed.spaceId }
    : null;
};

/** The folders in `directory` named as `PreviewProfiles` names them; none when it is missing. */
const readFolders = async (fs: ProfileFiles, directory: string) => {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isDirectory() && FOLDER_NAME.test(entry.name))
    .map((entry) => entry.name);
};

const sizeOf = async (fs: ProfileFiles, path: string): Promise<number> => {
  const stat = await fs.lstat(path).catch(() => null);
  if (stat === null) return 0;
  if (!stat.isDirectory()) return stat.size;
  let total = 0;
  for (const entry of await fs.readdir(path).catch(() => [])) {
    total += await sizeOf(fs, NodePath.join(path, entry));
  }
  return total;
};
