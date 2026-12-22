import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vite-plus/test";

import type { ThreadDetailScreenProps } from "./ThreadDetailScreen";
import { ThreadScreenBinding, ThreadScreenHost } from "./ThreadScreenHost";

const screen = vi.hoisted(() => ({
  renders: 0,
  props: null as null | Record<string, unknown>,
}));

vi.mock("react-native", () => ({
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/ui/ScreenContent", () => ({
  ScreenContent: ({ children }: { children: ReactNode }) => (
    <section data-testid="content">{children}</section>
  ),
}));
vi.mock("./ThreadDetailScreen", () => ({
  ThreadDetailScreen: (props: Record<string, unknown>) => {
    screen.renders += 1;
    screen.props = props;
    return <p data-testid="body" />;
  },
}));

function Controller(props: {
  readonly title: string;
  readonly feed: ReadonlyArray<string>;
  readonly onSendMessage: () => string;
  readonly threadId?: string;
}) {
  return (
    <ThreadScreenBinding
      header={<h1>{props.title}</h1>}
      {...({
        selectedThread: { environmentId: "env", id: props.threadId ?? "a" },
        selectedThreadFeed: props.feed,
        onSendMessage: props.onSendMessage,
      } as unknown as ThreadDetailScreenProps)}
    />
  );
}

describe("ThreadScreenHost", () => {
  it("re-renders the thread screen only when its data changes", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    const container = document.createElement("div");
    const root = createRoot(container);
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
    const render = (title: string, feed: ReadonlyArray<string>, reply: string) =>
      act(() =>
        root.render(
          <ThreadScreenHost>
            <Controller title={title} feed={feed} onSendMessage={() => reply} />
          </ThreadScreenHost>,
        ),
      );

    render("First", ["a", "b"], "first");
    expect(screen.renders).toBe(1);
    const firstFeed = screen.props?.selectedThreadFeed;

    // A new handler and an equal feed array keep the screen as it is.
    render("First", ["a", "b"], "second");
    expect(screen.renders).toBe(1);
    const onSendMessage = screen.props?.onSendMessage as () => string;
    expect(onSendMessage()).toBe("second");

    // A header-only change updates the header without the screen.
    render("Renamed", ["a", "b"], "second");
    expect(screen.renders).toBe(1);
    expect(container.textContent).toBe("Renamed");

    render("Renamed", ["a", "b", "c"], "second");
    expect(screen.renders).toBe(2);
    expect(screen.props?.selectedThreadFeed).not.toBe(firstFeed);
    expect(screen.props?.selectedThreadFeed).toEqual(["a", "b", "c"]);
  });

  it("keeps a handler taken on one thread bound to that thread", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    const root = createRoot(document.createElement("div"));
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
    const render = (threadId: string, reply: string) =>
      act(() =>
        root.render(
          <ThreadScreenHost>
            <Controller title="t" feed={[]} threadId={threadId} onSendMessage={() => reply} />
          </ThreadScreenHost>,
        ),
      );

    render("a", "from a");
    const sendOnA = screen.props!.onSendMessage as () => string;
    // A send awaiting input on thread A must not run thread B's handler once B is shown.
    render("b", "from b");
    expect(sendOnA()).toBe("from a");
    const sendOnB = screen.props!.onSendMessage as () => string;
    expect(sendOnB()).toBe("from b");
  });
});

describe("ThreadScreenBinding notices", () => {
  function renderWithNotices(header: ReactNode) {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    const root = createRoot(container);
    const Binding = ThreadScreenBinding as unknown as (props: Record<string, unknown>) => ReactNode;
    act(() =>
      root.render(
        <ThreadScreenHost>
          <Binding
            header={header}
            notices={
              <>
                <i data-testid="environment-notice" />
                <i data-testid="secrets" />
              </>
            }
          />
        </ThreadScreenHost>,
      ),
    );
    return { container, root };
  }

  it("draws the notices and Secrets below the header, inside the screen content", () => {
    const { container, root } = renderWithNotices(<header data-testid="header" />);
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    const order = [...container.querySelectorAll("[data-testid]")].map((node) =>
      node.getAttribute("data-testid"),
    );
    expect(order).toEqual(["header", "content", "environment-notice", "secrets", "body"]);
    const content = container.querySelector('[data-testid="content"]')!;
    expect(content.contains(container.querySelector('[data-testid="secrets"]'))).toBe(true);
  });

  it("keeps the notices when there is no header (inspector)", () => {
    const { container, root } = renderWithNotices(null);
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    expect(container.querySelector('[data-testid="header"]')).toBeNull();
    expect(container.querySelector('[data-testid="secrets"]')).not.toBeNull();
  });
});
