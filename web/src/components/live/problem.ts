import { nodeLabel, signalLabel } from "../../signals.ts";
import type { Tone } from "../ui/types.ts";

function read(line: string) {
  const [level, node, ...rest] = line.split(": ");
  if (rest.length === 0) return { tone: "warn" as const, title: line };
  return {
    tone: level === "warning" ? ("warn" as const) : ("crit" as const),
    title: nodeLabel(node),
    // Signals are the only words with an underscore.
    words: rest.join(": ").replace(/\w+_\w+/g, signalLabel),
  };
}

export function problemOf(line: string): { tone: Tone; title: string; effect?: string } {
  const { words, ...problem } = read(line);
  if (!words) return problem;
  return { ...problem, effect: words.replace(/^./, (first) => first.toUpperCase()) };
}

export function alertOf(lines: string[]) {
  const [first, ...others] = lines
    .map(read)
    .filter(({ tone }) => tone === "crit")
    .flatMap(({ title, words = "" }) => words.split("; ").map((word) => `${title}: ${word}`));
  return others.length ? `${first}, +${others.length} more` : first;
}
