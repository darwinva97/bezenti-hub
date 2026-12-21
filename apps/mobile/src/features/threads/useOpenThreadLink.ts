import type { ScopedThreadRef } from "@t3tools/contracts";

import { useOpenLinkedThread } from "./useOpenLinkedThread";

/** Opens the thread a link or chip points at. */
export function useOpenThreadLink() {
  const openThread = useOpenLinkedThread();
  return (thread: ScopedThreadRef) =>
    openThread({
      environmentId: String(thread.environmentId),
      threadId: String(thread.threadId),
    });
}
