// @effect-diagnostics nodeBuiltinImport:off - Hands a real file on disk to a real desktop browser.
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as HostProcess from "@t3tools/shared/HostProcess";
import { it as effectIt } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { chromium, type Browser, type BrowserContext, type BrowserType } from "playwright-core";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  presentAsChrome,
  type ProfilePlace,
  ServerBrowserContexts,
} from "./ServerBrowserContexts.ts";

const launches = vi.hoisted(() => ({
  launch: vi.fn<BrowserType["launch"]>(),
  persistent: vi.fn<BrowserType["launchPersistentContext"]>(),
  mkdir: vi.fn().mockResolvedValue(undefined),
  rm: vi.fn().mockResolvedValue(undefined),
  writeFile: vi.fn().mockResolvedValue(undefined),
  utimes: vi.fn().mockResolvedValue(undefined),
  readdir: vi.fn().mockResolvedValue([]),
  readFile: vi.fn().mockRejectedValue(new Error("ENOENT")),
  rename: vi.fn().mockResolvedValue(undefined),
  stat: vi.fn().mockRejectedValue(new Error("ENOENT")),
  lstat: vi.fn().mockRejectedValue(new Error("ENOENT")),
}));
const launchChromium = chromium.launch.bind(chromium);
const launchPersistentChromium = chromium.launchPersistentContext.bind(chromium);
vi.spyOn(chromium, "launch").mockImplementation(launches.launch);
vi.spyOn(chromium, "launchPersistentContext").mockImplementation(launches.persistent);
vi.mock("node:fs/promises", () => ({
  mkdir: launches.mkdir,
  rm: launches.rm,
  writeFile: launches.writeFile,
  utimes: launches.utimes,
  readdir: launches.readdir,
  readFile: launches.readFile,
  rename: launches.rename,
  stat: launches.stat,
  lstat: launches.lstat,
}));

const USER = "1".repeat(32);
const SPACE = "2".repeat(32);
/** Folder names as `PreviewProfiles` makes them: 32 hex digits. */
const FOLDERS: Record<string, string> = {
  "work/team": "3".repeat(32),
  "never-opened": "4".repeat(32),
};
const place = (profile: string, user = USER): ProfilePlace => ({
  owner: { userId: "alice", spaceId: "acme" },
  userFolder: user,
  spaceFolder: SPACE,
  profileFolder: FOLDERS[profile]!,
});
const directoryOf = (profile: string) => `/test/profiles/${USER}/${SPACE}/${FOLDERS[profile]}`;
const folderEntry = (name: string) => ({ name, isDirectory: () => true });

const makeContext = () => {
  const events = new NodeEvents.EventEmitter();
  let closed = false;
  return {
    on: vi.fn((event: string, listener: () => void) => events.on(event, listener)),
    pages: vi.fn(() => []),
    newPage: vi.fn(async () => ({ once: vi.fn() })),
    isClosed: () => closed,
    close: vi.fn(async () => {
      if (!closed) {
        closed = true;
        events.emit("close");
      }
    }),
  };
};

const makeBrowser = () => {
  const events = new NodeEvents.EventEmitter();
  const contexts: ReturnType<typeof makeContext>[] = [];
  return {
    created: contexts,
    contexts: () => contexts.filter((context) => !context.isClosed()),
    on: vi.fn((event: string, listener: () => void) => events.on(event, listener)),
    newContext: vi.fn(async () => {
      const context = makeContext();
      contexts.push(context);
      return context as unknown as BrowserContext;
    }),
    close: vi.fn(async () => {
      for (const context of contexts) await context.close();
      events.emit("disconnected");
    }),
  };
};

const options = () => ({
  profilesDir: "/test/profiles",
  executable: vi.fn(async () => "/test/chromium"),
  env: {},
  chrome: { version: "157.0.8103.78", platform: "linux" as NodeJS.Platform },
});

const withLauncher = () => {
  const release = vi.fn(async () => {});
  return {
    release,
    configuration: {
      ...options(),
      launcher: vi.fn(async (executable: string) => ({ path: `${executable}-launcher`, release })),
    },
  };
};

beforeEach(() => {
  launches.launch.mockReset();
  launches.persistent.mockReset();
  launches.mkdir.mockClear();
  launches.rm.mockReset().mockResolvedValue(undefined);
  launches.writeFile.mockClear();
  launches.utimes.mockClear();
  launches.readdir.mockReset().mockResolvedValue([]);
  launches.readFile.mockReset().mockRejectedValue(new Error("ENOENT"));
  launches.rename.mockReset().mockResolvedValue(undefined);
  launches.stat.mockReset().mockRejectedValue(new Error("ENOENT"));
  launches.lstat.mockReset().mockRejectedValue(new Error("ENOENT"));
});

describe("ServerBrowserContexts", () => {
  it("closes the shared browser only after it holds no context for the idle period", async () => {
    vi.useFakeTimers();
    try {
      const first = makeBrowser();
      const second = makeBrowser();
      launches.launch
        .mockResolvedValueOnce(first as unknown as Browser)
        .mockResolvedValueOnce(second as unknown as Browser);
      const pool = new ServerBrowserContexts({ ...options(), idleBrowserMs: 10 });
      const agent = await pool.contextFor(null, "agent");
      await pool.scratchPage();
      await agent.close();
      await vi.advanceTimersByTimeAsync(10);
      expect(first.close).not.toHaveBeenCalled();
      await first.created[1]!.close();
      await vi.advanceTimersByTimeAsync(9);
      const next = await pool.contextFor(null, "next");
      await vi.advanceTimersByTimeAsync(10);
      expect(first.close).not.toHaveBeenCalled();
      await next.close();
      await vi.advanceTimersByTimeAsync(10);
      expect(first.close).toHaveBeenCalledOnce();
      await pool.contextFor(null, "later");
      expect(launches.launch).toHaveBeenCalledTimes(2);
      expect(second.newContext).toHaveBeenCalledOnce();
      await pool.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes a scratch context when creating its page fails", async () => {
    const browser = makeBrowser();
    launches.launch.mockResolvedValue(browser as unknown as Browser);
    const pool = new ServerBrowserContexts(options());
    const peer = await pool.contextFor(null, "peer");
    const context = await browser.newContext();
    const failure = new Error("newPage failed");
    browser.created[1]!.newPage.mockRejectedValueOnce(failure);
    browser.newContext.mockResolvedValueOnce(context);
    try {
      await expect(pool.scratchPage()).rejects.toBe(failure);
      expect(context.close).toHaveBeenCalledOnce();
      expect(browser.contexts()).toEqual([peer]);
      expect(peer.close).not.toHaveBeenCalled();
      expect(browser.close).not.toHaveBeenCalled();
    } finally {
      await pool.close();
    }
  });

  it("lazily shares one browser across concurrent isolated sessions and reuses each context", async () => {
    const browser = makeBrowser();
    const launch = Promise.withResolvers<Browser>();
    const started = Promise.withResolvers<void>();
    launches.launch.mockImplementation(() => {
      started.resolve();
      return launch.promise;
    });
    const { configuration, release } = withLauncher();
    const pool = new ServerBrowserContexts(configuration);
    expect(configuration.executable).not.toHaveBeenCalled();
    const first = pool.contextFor(null, "agent-a");
    const again = pool.contextFor(null, "agent-a");
    const second = pool.contextFor(null, "agent-b");
    const incognito = pool.contextFor(place("work/team"), "incognito-tab");
    await started.promise;
    // Playwright may retry the same path until the launch settles.
    expect(release).not.toHaveBeenCalled();
    launch.resolve(browser as unknown as Browser);
    const [a, reused, b, privateContext] = await Promise.all([first, again, second, incognito]);
    expect(release).toHaveBeenCalledTimes(1);
    expect(a).toBe(reused);
    expect(new Set([a, b, privateContext]).size).toBe(3);
    expect(launches.launch).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ executablePath: "/test/chromium-launcher" }),
    );
    expect(launches.persistent).not.toHaveBeenCalled();
    expect(browser.newContext).toHaveBeenCalledWith({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
    });
    await pool.close();
    expect(browser.close).toHaveBeenCalledTimes(1);
    for (const context of browser.created) expect(context.close).toHaveBeenCalled();
  });

  it("keeps human profiles persistent without sharing their storage with agents", async () => {
    const human = makeContext();
    const browser = makeBrowser();
    launches.persistent.mockResolvedValue(human as unknown as BrowserContext);
    launches.launch.mockResolvedValue(browser as unknown as Browser);
    const { configuration, release } = withLauncher();
    const pool = new ServerBrowserContexts(configuration);
    const persistent = await pool.contextFor(place("work/team"));
    expect(await pool.contextFor(place("work/team"))).toBe(persistent);
    expect(await pool.contextFor(place("work/team"), "agent")).not.toBe(persistent);
    // Another User's profile of the same id is another profile.
    launches.persistent.mockResolvedValueOnce(makeContext() as unknown as BrowserContext);
    expect(await pool.contextFor(place("work/team", "5".repeat(32)))).not.toBe(persistent);
    expect(launches.persistent).toHaveBeenCalledWith(
      directoryOf("work/team"),
      expect.objectContaining({
        chromiumSandbox: true,
        executablePath: "/test/chromium-launcher",
        args: expect.arrayContaining([expect.stringMatching(/^--disk-cache-size=\d+$/)]),
      }),
    );
    expect(launches.persistent).toHaveBeenCalledTimes(2);
    expect(release).toHaveBeenCalledTimes(3);
    expect(launches.mkdir).toHaveBeenCalledWith(directoryOf("work/team"), { recursive: true });
    // Whose the Space folder is goes in whole, before the profile folder exists.
    const ownerFile = `/test/profiles/${USER}/${SPACE}/owner.json`;
    expect(launches.writeFile).toHaveBeenCalledWith(
      expect.stringMatching(/owner\.json\..+\.tmp$/),
      JSON.stringify({ userId: "alice", spaceId: "acme" }),
    );
    expect(launches.rename).toHaveBeenCalledWith(
      expect.stringMatching(/owner\.json\..+\.tmp$/),
      ownerFile,
    );
    expect(launches.rename.mock.invocationCallOrder[0]).toBeLessThan(
      launches.mkdir.mock.invocationCallOrder.find(
        (_, index) => launches.mkdir.mock.calls[index]?.[0] === directoryOf("work/team"),
      )!,
    );
    await pool.close();
    expect(human.close).toHaveBeenCalledTimes(1);
  });

  it("never gives a tab with no owner a shared persistent profile", async () => {
    const pool = new ServerBrowserContexts(options());
    await expect(pool.contextFor(null)).rejects.toThrow("needs a profile of its own");
    expect(launches.persistent).not.toHaveBeenCalled();
    await pool.close();
  });

  it("removes a User's profiles in one Space, closing them first", async () => {
    const human = makeContext();
    launches.persistent.mockResolvedValue(human as unknown as BrowserContext);
    const pool = new ServerBrowserContexts(options());
    await pool.contextFor(place("work/team"));
    await pool.removeProfiles(USER, SPACE);
    expect(human.close).toHaveBeenCalledTimes(1);
    expect(launches.rm).toHaveBeenCalledExactlyOnceWith(`/test/profiles/${USER}/${SPACE}`, {
      recursive: true,
      force: true,
    });
    await pool.close();
  });

  it("diagnoses a launcher failure against the real executable", async () => {
    const diagnosed = new Error("diagnosed");
    const diagnose = vi.fn(async () => diagnosed);
    const pool = new ServerBrowserContexts({
      ...options(),
      diagnose,
      launcher: vi.fn(async () => {
        throw new Error("EACCES");
      }),
    });
    await expect(pool.contextFor(null, "agent")).rejects.toBe(diagnosed);
    expect(diagnose).toHaveBeenCalledExactlyOnceWith("/test/chromium", expect.any(Error));
    expect(launches.launch).not.toHaveBeenCalled();
  });

  it("creates no launcher for a profile whose storage cannot be created", async () => {
    launches.mkdir.mockRejectedValueOnce(new Error("EACCES"));
    const { configuration } = withLauncher();
    const pool = new ServerBrowserContexts(configuration);
    await expect(pool.contextFor(place("work/team"))).rejects.toThrow("EACCES");
    expect(configuration.launcher).not.toHaveBeenCalled();
  });

  it("clears a profile by closing its open context before deleting its storage", async () => {
    const human = makeContext();
    const browser = makeBrowser();
    launches.persistent.mockResolvedValue(human as unknown as BrowserContext);
    launches.launch.mockResolvedValue(browser as unknown as Browser);
    const onContextClose = vi.fn();
    const pool = new ServerBrowserContexts({ ...options(), onContextClose });
    const persistent = await pool.contextFor(place("work/team"));
    const agent = await pool.contextFor(place("work/team"), "agent");
    launches.readdir.mockResolvedValue([folderEntry(SPACE)]);
    launches.rm.mockImplementationOnce(async () => {
      expect(human.close).toHaveBeenCalledTimes(1);
    });
    await pool.clearProfile(USER, FOLDERS["work/team"]!);
    expect(onContextClose).toHaveBeenCalledExactlyOnceWith(persistent);
    expect(launches.rm).toHaveBeenCalledExactlyOnceWith(directoryOf("work/team"), {
      recursive: true,
      force: true,
    });
    expect(await pool.contextFor(place("work/team"), "agent")).toBe(agent);
    expect(browser.created[0]?.close).not.toHaveBeenCalled();
    launches.persistent.mockResolvedValue(makeContext() as unknown as BrowserContext);
    expect(await pool.contextFor(place("work/team"))).not.toBe(persistent);
    await pool.clearProfile(USER, FOLDERS["never-opened"]!);
    expect(launches.rm).toHaveBeenLastCalledWith(directoryOf("never-opened"), {
      recursive: true,
      force: true,
    });
    await pool.close();
  });

  it("waits for the context to close when the same profile is cleared concurrently", async () => {
    const human = makeContext();
    const closed = Promise.withResolvers<void>();
    human.close.mockImplementation(async () => closed.promise);
    launches.persistent.mockResolvedValue(human as unknown as BrowserContext);
    const pool = new ServerBrowserContexts(options());
    await pool.contextFor(place("work/team"));
    launches.readdir.mockResolvedValue([folderEntry(SPACE)]);

    const first = pool.clearProfile(USER, FOLDERS["work/team"]!);
    const second = pool.clearProfile(USER, FOLDERS["work/team"]!);
    const deletionsBeforeClose = launches.rm.mock.calls.length;
    closed.resolve();
    await Promise.all([first, second]);

    expect(deletionsBeforeClose).toBe(0);
    expect(human.close).toHaveBeenCalledTimes(1);
    // The second clear found it already closed and removed the folder again, harmlessly.
    expect(launches.rm).toHaveBeenCalledWith(directoryOf("work/team"), {
      recursive: true,
      force: true,
    });
    await pool.close();
  });

  it("opens a profile requested during its clear only after the storage is deleted", async () => {
    launches.persistent.mockImplementation(async () => makeContext() as unknown as BrowserContext);
    const configuration = options();
    const pool = new ServerBrowserContexts(configuration);
    await pool.contextFor(place("work/team"));
    launches.readdir.mockResolvedValue([folderEntry(SPACE)]);
    const removing = Promise.withResolvers<void>();
    const removed = Promise.withResolvers<void>();
    let deleted = false;
    launches.rm.mockImplementationOnce(async () => {
      removing.resolve();
      await removed.promise;
      deleted = true;
    });
    const launchedAfterDelete: Array<boolean> = [];
    configuration.executable.mockImplementation(async () => {
      launchedAfterDelete.push(deleted);
      return "/test/chromium";
    });
    const clearing = pool.clearProfile(USER, FOLDERS["work/team"]!);
    const reopening = pool.contextFor(place("work/team"));
    await removing.promise;
    removed.resolve();
    await Promise.all([clearing, reopening]);
    expect(launchedAfterDelete).toEqual([true]);
    await pool.close();
  });

  it.each([undefined, "default"])(
    "never retries a failed %s launch with the sandbox disabled",
    async (profile) => {
      const launch = profile ? launches.persistent : launches.launch;
      launch.mockRejectedValue(new Error("sandbox unavailable"));
      const pool = new ServerBrowserContexts(options());
      await expect(
        profile ? pool.contextFor(place("work/team")) : pool.contextFor(null, "incognito-tab"),
      ).rejects.toThrow("sandbox unavailable");
      expect(launch).toHaveBeenCalledTimes(1);
      expect(
        profile ? launches.persistent.mock.calls[0]?.[1] : launches.launch.mock.calls[0]?.[0],
      ).toMatchObject({ chromiumSandbox: true });
      await pool.close();
    },
  );

  it("allows only an explicit sandbox opt-out", async () => {
    const browser = makeBrowser();
    launches.launch.mockResolvedValue(browser as unknown as Browser);
    const pool = new ServerBrowserContexts({
      ...options(),
      env: { T3CODE_SERVER_BROWSER_SANDBOX: "0" },
    });
    await pool.contextFor(null, "incognito-tab");
    expect(launches.launch).toHaveBeenCalledWith(
      expect.objectContaining({ chromiumSandbox: false }),
    );
    await pool.close();
  });

  it("retries a failed startup on a later request with sandboxing still enabled", async () => {
    const browser = makeBrowser();
    launches.launch
      .mockRejectedValueOnce(new Error("executable unavailable"))
      .mockResolvedValue(browser as unknown as Browser);
    const pool = new ServerBrowserContexts(options());
    await expect(pool.contextFor(null, "agent")).rejects.toThrow("executable unavailable");
    await pool.contextFor(null, "agent");
    expect(launches.launch).toHaveBeenCalledTimes(2);
    expect(launches.launch).toHaveBeenLastCalledWith(
      expect.objectContaining({ chromiumSandbox: true }),
    );
    await pool.close();
  });

  it("cleans up a browser whose launch finishes during shutdown and rejects future work", async () => {
    const browser = makeBrowser();
    const launch = Promise.withResolvers<Browser>();
    launches.launch.mockReturnValue(launch.promise);
    const pool = new ServerBrowserContexts(options());
    const opening = expect(pool.contextFor(null, "agent")).rejects.toThrow("closed");
    const closing = pool.close();
    launch.resolve(browser as unknown as Browser);
    await Promise.all([opening, closing]);
    await expect(pool.contextFor(null, "agent")).rejects.toThrow("closed");
    await pool.close();
    expect(browser.close).toHaveBeenCalledTimes(1);
    expect(browser.created[0]?.close).toHaveBeenCalled();
  });

  it("uploads a file over 50 MB to a desktop tab, which shares the server's filesystem", async () => {
    const directory = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-desktop-upload-"));
    const userDataDir = NodePath.join(directory, "profile");
    const pool = new ServerBrowserContexts(options());
    try {
      // Chromium can write DevToolsActivePort after Playwright's launch resolves, so the port is chosen here.
      const reserved = NodeHttp.createServer();
      await new Promise<void>((resolve) => reserved.listen(0, "127.0.0.1", resolve));
      const { port } = reserved.address() as NodeNet.AddressInfo;
      await new Promise((resolve) => reserved.close(resolve));
      const desktop = await launchPersistentChromium(userDataDir, {
        headless: true,
        args: [`--remote-debugging-port=${port}`],
      });
      try {
        const { browser, page } = await pool.connectDesktopPage(`http://127.0.0.1:${port}`);
        try {
          const file = NodePath.join(directory, "large.bin");
          NodeFS.writeFileSync(file, "");
          NodeFS.truncateSync(file, 51 * 1024 * 1024);
          await page.setContent(`<input type="file">`);
          await page.locator("input").setInputFiles(file);
          expect(
            await page.$eval("input", (input) =>
              Array.from(
                (input as unknown as { files: ArrayLike<{ name: string; size: number }> }).files,
                ({ name, size }) => ({ name, size }),
              ),
            ),
          ).toEqual([{ name: "large.bin", size: 51 * 1024 * 1024 }]);
        } finally {
          await browser.close();
        }
      } finally {
        await pool.close();
        await desktop.close();
      }
    } finally {
      NodeFS.rmSync(directory, { recursive: true, force: true });
    }
  });

  const sendsOneChromeIdentity = async (host: {
    readonly platform: NodeJS.Platform;
    readonly arch: string;
  }) => {
    // The pool's own launch options, on the browser Playwright installs for tests.
    launches.launch.mockImplementation((launch = {}) => {
      const { executablePath: _installed, ...bundled } = launch;
      return launchChromium(bundled);
    });
    const server = NodeHttp.createServer((request, response) => {
      const send = (type: string, body: string) =>
        response.writeHead(200, { "content-type": type }).end(body);
      if (request.url === "/worker.js") {
        return send(
          "text/javascript",
          `addEventListener("activate", (event) => event.waitUntil(clients.claim()));
           addEventListener("fetch", (event) => event.respondWith(fetch(event.request)));`,
        );
      }
      if (request.url === "/identity") {
        return send(
          "application/json",
          JSON.stringify({
            userAgent: request.headers["user-agent"],
            brands: request.headers["sec-ch-ua"],
          }),
        );
      }
      return send("text/html", "<!doctype html>");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      // What this browser sends on this host without any override, as the oracle.
      const probe = await launchChromium();
      const version = probe.version();
      const major = version.split(".")[0];
      const headless = await (await probe.newPage()).evaluate(() => navigator.userAgent);
      await probe.close();
      const pool = new ServerBrowserContexts({
        ...options(),
        env: { ...process.env, T3CODE_SERVER_BROWSER_SANDBOX: "0" },
        chrome: { version, platform: host.platform },
      });
      try {
        const context = await pool.contextFor(null, "incognito");
        const page = await context.newPage();
        await presentAsChrome(await context.newCDPSession(page), host);
        await page.goto(`http://127.0.0.1:${(server.address() as NodeNet.AddressInfo).port}/`);
        const [fromPage, throughWorker] = (await page.evaluate(`(async () => {
          const identity = async () => (await fetch("/identity")).json();
          const fromPage = await identity();
          const controlled = new Promise((resolve) =>
            navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }),
          );
          await navigator.serviceWorker.register("/worker.js");
          await controlled;
          return [fromPage, await identity()];
        })()`)) as ReadonlyArray<{ readonly userAgent: string; readonly brands: string }>;
        expect(headless).toContain(`HeadlessChrome/${version} `);
        expect(fromPage?.userAgent).toBe(
          headless.replace(`HeadlessChrome/${version}`, `Chrome/${major}.0.0.0`),
        );
        expect(fromPage?.brands).toContain('"Google Chrome"');
        expect(throughWorker?.userAgent).toBe(fromPage?.userAgent);
      } finally {
        await pool.close();
      }
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };

  effectIt.live("sends one Chrome identity from a page and from its service worker", () =>
    Effect.gen(function* () {
      const host = { platform: yield* HostProcess.Platform, arch: yield* HostProcess.Architecture };
      yield* Effect.promise(() => sendsOneChromeIdentity(host));
    }),
  );
});

describe("ServerBrowserContexts while a profile opens", () => {
  it("never takes a profile that is opening for one whose owner is unknown", async () => {
    const human = makeContext();
    launches.persistent.mockResolvedValue(human as unknown as BrowserContext);
    // Its folders exist, but its owner is not written yet.
    const ownerWritten = Promise.withResolvers<void>();
    launches.readdir.mockImplementation(async (directory: string) =>
      directory === "/test/profiles"
        ? [folderEntry(USER)]
        : directory === `/test/profiles/${USER}`
          ? [folderEntry(SPACE)]
          : [],
    );
    const written = new Map<string, string>();
    launches.writeFile.mockImplementation(async (file: string, text: string) => {
      written.set(file, text);
    });
    launches.rename.mockImplementation(async (from: string, to: string) => {
      await ownerWritten.promise;
      written.set(to, written.get(from)!);
    });
    launches.readFile.mockImplementation(async (file: string) => {
      const text = written.get(file);
      if (text === undefined) throw new Error("ENOENT");
      return text;
    });
    const pool = new ServerBrowserContexts(options());
    const opening = pool.contextFor(place("work/team"));
    await vi.waitFor(() => expect(launches.mkdir).toHaveBeenCalled());
    // Folders that do not say whose they are go.
    const reconciling = pool.reconcile(async (entry) => entry.owner !== null);
    ownerWritten.resolve();
    await reconciling;
    await opening;
    expect(human.close).not.toHaveBeenCalled();
    expect(launches.rm).not.toHaveBeenCalled();
    await pool.close();
  });
});

describe("ServerBrowserContexts bounds", () => {
  it("marks a profile used only when it simply closed, never one a removal deletes", async () => {
    const human = makeContext();
    launches.persistent.mockResolvedValue(human as unknown as BrowserContext);
    const pool = new ServerBrowserContexts(options());
    await pool.contextFor(place("work/team"));
    launches.utimes.mockClear();
    launches.writeFile.mockClear();
    await pool.removeProfiles(USER, SPACE);
    await pool.reconcile(async () => true);
    expect(launches.utimes).not.toHaveBeenCalled();
    expect(launches.writeFile).not.toHaveBeenCalled();
    await pool.close();
  });

  it("opens a profile while a sweep measures others: the sweep takes no lock to read", async () => {
    launches.persistent.mockImplementation(async () => makeContext() as unknown as BrowserContext);
    launches.readdir.mockImplementation(async (directory: string) =>
      directory === "/test/profiles"
        ? [folderEntry(USER)]
        : directory === `/test/profiles/${USER}`
          ? [folderEntry(SPACE)]
          : directory === `/test/profiles/${USER}/${SPACE}`
            ? [folderEntry(FOLDERS["never-opened"]!)]
            : [],
    );
    // Used recently, but over its size: it loses its caches.
    launches.stat.mockResolvedValue({ mtimeMs: 10_000 });
    const measuring = Promise.withResolvers<void>();
    const measured = Promise.withResolvers<void>();
    launches.lstat.mockImplementationOnce(async () => {
      measured.resolve();
      await measuring.promise;
      return { isDirectory: () => false, size: 1 };
    });
    const pool = new ServerBrowserContexts(options());
    const sweeping = pool.sweep({ now: 10_000, maxIdleMs: 1_000, maxBytes: 0 });
    await measured.promise;
    await pool.contextFor(place("work/team"));
    measuring.resolve();
    await sweeping;
    expect(launches.rm).toHaveBeenCalledWith(`${directoryOf("never-opened")}/Default/Cache`, {
      recursive: true,
      force: true,
    });
    expect(launches.rm).not.toHaveBeenCalledWith(directoryOf("never-opened"), expect.anything());
    await pool.close();
  });
});
