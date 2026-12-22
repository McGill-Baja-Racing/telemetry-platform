import { nodeLabel, signalLabel } from "../../signals.ts";
import type { Tone } from "../ui/types.ts";

/** A line of the car's health report, such as "critical: engine_node_5: engine_rpm: no readings". */
export function problemOf(line: string): { tone: Tone; title: string; effect?: string } {
  const [level, node, ...rest] = line.split(": ");
  if (rest.length === 0) return { tone: "warn", title: line };
  return {
    tone: level === "critical" ? "crit" : "warn",
    title: nodeLabel(node),
    // Signals are the only words with an underscore.
    effect: rest
      .join(": ")
      .replace(/\w+_\w+/g, signalLabel)
      .replace(/^./, (first) => first.toUpperCase()),
  };
}
