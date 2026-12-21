/**
 * Upstream v0.1.11+ issues, as `maskPullRequests.ts` does change requests: what a method naming
 * an issue answers (or fails with) is masked with the asking User's own values. An edit carrying
 * one of their `[NAME]`s was shown masked: refused, or it would put `[NAME]` on the tracker in
 * place of the value.
 */
import { IssueOperationError } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { hideErrorText } from "@t3tools/shared/secretMasking";

import { HIDDEN_OUTPUT } from "./heldText.ts";
import { HIDDEN_CONTENT, placeholderNames } from "./maskWorkspace.ts";

import type * as SecretMasker from "./SecretMasker.ts";

/** Methods that rewrite text the User edited from what they were shown. */
const EDITS = new Set(["update"]);

const SHOWN_MASKED =
  "This text shows a secret as [NAME]; saving it would replace the secret. Edit it on the tracker.";

/** Whether an edit carries one of `names` as `[NAME]` (any `[NAME]` when they are unknown). */
const placeholdersIn = (input: unknown, names: ReadonlySet<string> | undefined) => {
  const fields = input as { readonly title?: unknown; readonly body?: unknown } | null;
  return [fields?.title, fields?.body].some(
    (text) =>
      typeof text === "string" &&
      [...placeholderNames(text)].some((name) => names === undefined || names.has(name)),
  );
};

/**
 * The service, with every Effect answer and failure masked for the asking User (lists too). When
 * their values cannot be read, its text is hidden instead.
 */
export const maskingIssueReads = <S extends object>(
  masker: Option.Option<SecretMasker.SecretMasker["Service"]>,
  service: S,
): S => {
  if (Option.isNone(masker)) return service;
  const viewer = Effect.option(masker.value.forViewer);
  const wrapped: Record<string, unknown> = {};
  for (const [name, method] of Object.entries(service)) {
    wrapped[name] =
      typeof method !== "function"
        ? method
        : (input: unknown, ...rest: ReadonlyArray<unknown>) => {
            const answer = (method as (...args: ReadonlyArray<unknown>) => unknown)(input, ...rest);
            if (!Effect.isEffect(answer)) return answer;
            // @effect-diagnostics-next-line anyUnknownInErrorContext:off -- any method's own answer.
            return Effect.gen(function* () {
              const found = yield* viewer;
              const names = Option.isSome(found) ? found.value.names : undefined;
              if (EDITS.has(name) && placeholdersIn(input, names)) {
                return yield* new IssueOperationError({ operation: name, detail: SHOWN_MASKED });
              }
              const hide = <X>(value: X): X =>
                Option.isSome(found)
                  ? found.value.maskDeep(value)
                  : hideErrorText(value, HIDDEN_CONTENT);
              // @effect-diagnostics-next-line anyUnknownInErrorContext:off -- any method's own answer.
              return yield* (answer as Effect.Effect<unknown, unknown, unknown>).pipe(
                Effect.map(hide),
                Effect.mapError((error: unknown) =>
                  Option.isSome(found)
                    ? found.value.maskError(error)
                    : hideErrorText(error, HIDDEN_OUTPUT),
                ),
              );
            });
          };
  }
  return wrapped as S;
};
