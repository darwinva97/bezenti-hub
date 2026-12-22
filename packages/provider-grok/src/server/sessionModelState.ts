import * as Schema from "effect/Schema";
import * as EffectAcpSchema from "effect-acp/compat";

const isSessionModelState = Schema.is(EffectAcpSchema.SessionModelState);

/** Grok reports its models in the initialize response, before any session exists. */
export function sessionModelStateFromInitialize(
  initializeResult: EffectAcpSchema.InitializeResponse,
): EffectAcpSchema.SessionModelState | undefined {
  const modelState = initializeResult._meta?.modelState;
  return isSessionModelState(modelState) ? modelState : undefined;
}
