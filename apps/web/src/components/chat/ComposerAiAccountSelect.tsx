import { aiAccountPickerLabel } from "@t3tools/client-runtime/ai-account-picker";
import type { AiAccountId, AiAccountPickerAccount } from "@t3tools/contracts";
import { memo } from "react";

import { Select, SelectItem, SelectPopup, SelectTrigger } from "../ui/select";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

/**
 * Spec 4 ticket 08: the composer's AI account, among those allowed to the User in the Thread's
 * Space that the selected provider can use with the selected model, first by priority. Mid-Thread
 * the change goes to the Hub at once (`thread.setAiAccount`); on a draft it goes with the send.
 */
export const ComposerAiAccountSelect = memo(function ComposerAiAccountSelect(props: {
  readonly accounts: ReadonlyArray<AiAccountPickerAccount>;
  readonly value: AiAccountId | null;
  readonly disabled?: boolean;
  /** The account is not chosen here: shown, not changed, with where it is set. */
  readonly lock?: { readonly reason: string; readonly label: string };
  readonly size: "xs" | "sm";
  readonly onChange: (accountId: AiAccountId) => void;
}) {
  const selected = props.accounts.find((account) => account.id === props.value) ?? null;
  const select = (
    <div className="max-w-40 min-w-0 shrink" data-composer-ai-account>
      <Select
        value={selected?.id ?? null}
        disabled={
          props.disabled === true || props.lock !== undefined || props.accounts.length === 0
        }
        onValueChange={(value) => {
          if (value !== null && value !== props.value) props.onChange(value as AiAccountId);
        }}
      >
        <SelectTrigger size={props.size} aria-label="AI account">
          <span className="truncate">{selected?.name ?? props.lock?.label ?? "AI account"}</span>
        </SelectTrigger>
        <SelectPopup side="top" alignItemWithTrigger={false}>
          {props.accounts.map((account) => (
            <SelectItem key={account.id} value={account.id}>
              {aiAccountPickerLabel(account)}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </div>
  );
  if (props.lock === undefined) return select;
  return (
    <Tooltip>
      <TooltipTrigger render={select} />
      <TooltipPopup>{props.lock.reason}</TooltipPopup>
    </Tooltip>
  );
});
