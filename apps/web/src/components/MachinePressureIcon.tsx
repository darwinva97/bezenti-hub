import type { EnvironmentId } from "@t3tools/contracts";
import { TriangleAlertIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import {
  type ActiveEnvironmentPressureView,
  useActiveEnvironmentPressure,
} from "../environments/primary/useHubEnvironments";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

/** Amber while a resource runs short, red once it is nearly gone. */
export function machinePressureIconClass(level: ActiveEnvironmentPressureView["level"]): string {
  return level === "critical" ? "text-destructive" : "text-warning";
}

/**
 * A small warning beside where a Thread runs, while its machine is short of memory, disk or CPU;
 * the tooltip says what and by how much. Renders nothing otherwise.
 */
export function MachinePressureIcon({
  environmentId,
  className,
}: {
  /** The Thread's Active environment; undefined is the Hub machine. */
  environmentId: EnvironmentId | null | undefined;
  className?: string;
}) {
  const pressure = useActiveEnvironmentPressure(environmentId);
  if (pressure === null) return null;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            role="img"
            aria-label={pressure.lines.join(". ")}
            data-machine-pressure={pressure.level}
            className={cn("inline-flex shrink-0 items-center", className)}
          />
        }
      >
        <TriangleAlertIcon
          aria-hidden
          className={cn("size-3", machinePressureIconClass(pressure.level))}
        />
      </TooltipTrigger>
      <TooltipPopup side="top">
        {pressure.lines.map((line) => (
          <div key={line}>{line}</div>
        ))}
      </TooltipPopup>
    </Tooltip>
  );
}
