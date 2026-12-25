/**
 * A calculated signal's formula, such as `engine_rpm / bearing_rpm`: the car's signals by the name
 * they have in the files, numbers, + - * / ^, comparisons < <= > >= worth 1 or 0, parentheses and
 * `functions`. `if(gps_speed > 3, x)` keeps `x` only while its condition holds.
 */
export type Node =
  | { kind: "number"; value: number }
  | { kind: "signal"; name: string }
  | { kind: "negate"; arg: Node }
  | { kind: "operator"; op: Operator; left: Node; right: Node }
  | { kind: "call"; fn: FunctionName; args: Node[] };

type Operator = "<" | "<=" | ">" | ">=" | "+" | "-" | "*" | "/" | "^";

/** The fewest and most arguments of each function. `smooth` takes a signal and seconds. */
const functions = {
  abs: [1, 1],
  sqrt: [1, 1],
  min: [2, 9],
  max: [2, 9],
  derivative: [1, 1],
  smooth: [2, 2],
  if: [2, 2],
} as const;

type FunctionName = keyof typeof functions;

class FormulaError extends Error {}

/** Comparisons hold least, so that `a + b > 3` compares the sum; `^` groups from the right. */
const binding: Record<Operator, [left: number, right: number]> = {
  "<": [1, 2],
  "<=": [1, 2],
  ">": [1, 2],
  ">=": [1, 2],
  "+": [3, 4],
  "-": [3, 4],
  "*": [5, 6],
  "/": [5, 6],
  "^": [8, 7],
};
const SMOOTH_MOST_SECONDS = 600;

/** Holds less than `^`: `-x^2` is `-(x^2)`. */
const NEGATE = 7;

const TOKEN =
  /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([a-z_]\w*)|(<=|>=|[-+*/^(),<>]))/giy;

function tokenize(text: string) {
  const tokens: { kind: "number" | "name" | "symbol"; text: string }[] = [];
  const end = text.trimEnd().length;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < end) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(text);
    if (!match) throw new FormulaError(`Unexpected "${text.slice(at).trim()[0]}"`);
    const [, number, name, symbol] = match;
    if (number) tokens.push({ kind: "number", text: number });
    else if (name) tokens.push({ kind: "name", text: name });
    else tokens.push({ kind: "symbol", text: symbol });
  }
  return tokens;
}

function call(name: string, args: Node[]): Node {
  if (!Object.hasOwn(functions, name)) throw new FormulaError(`Unknown function ${name}`);
  const fn = name as FunctionName;
  const [fewest, most] = functions[fn];
  if (args.length < fewest || args.length > most) {
    const count = fewest === most ? String(fewest) : `${fewest} to ${most}`;
    throw new FormulaError(`${fn} takes ${count} ${most === 1 ? "value" : "values"}`);
  }
  const seconds = args[1]?.kind === "number" ? args[1].value : Number.NaN;
  if (fn === "smooth" && !(seconds > 0 && seconds <= SMOOTH_MOST_SECONDS)) {
    throw new FormulaError(
      `smooth takes a signal and up to ${SMOOTH_MOST_SECONDS} seconds, such as 0.1`,
    );
  }
  return { kind: "call", fn, args };
}

/** Reads a formula as typed. Throws a `FormulaError`, to be shown as it is, when it cannot. */
export function parseFormula(text: string): Node {
  const tokens = tokenize(text);
  let index = 0;

  function expect(symbol: string) {
    const token = tokens[index++];
    if (token?.text !== symbol) {
      throw new FormulaError(
        token ? `Expected "${symbol}" before "${token.text}"` : `Missing "${symbol}"`,
      );
    }
  }

  function operand(): Node {
    const token = tokens[index++];
    if (!token) throw new FormulaError("The formula ends too soon");
    if (token.kind === "number") return { kind: "number", value: Number(token.text) };
    if (token.text === "-") return { kind: "negate", arg: expression(NEGATE) };
    if (token.text === "(") {
      const inner = expression(0);
      expect(")");
      return inner;
    }
    if (token.kind !== "name") throw new FormulaError(`Unexpected "${token.text}"`);
    if (tokens[index]?.text === "(") return call(token.text, argumentList());
    return { kind: "signal", name: token.text };
  }

  function argumentList() {
    const args: Node[] = [];
    do {
      index++;
      args.push(expression(0));
    } while (tokens[index]?.text === ",");
    expect(")");
    return args;
  }

  function expression(least: number): Node {
    let left = operand();
    for (
      let token = tokens[index];
      token !== undefined && Object.hasOwn(binding, token.text);
      token = tokens[index]
    ) {
      const [holds, right] = binding[token.text as Operator];
      if (holds < least) break;
      index++;
      left = { kind: "operator", op: token.text as Operator, left, right: expression(right) };
    }
    return left;
  }

  const node = expression(0);
  if (index < tokens.length) throw new FormulaError(`Unexpected "${tokens[index].text}"`);
  return node;
}

function children(node: Node) {
  if (node.kind === "negate") return [node.arg];
  if (node.kind === "operator") return [node.left, node.right];
  return node.kind === "call" ? node.args : [];
}

/** The signals a formula reads, each once. */
export function signalsIn(node: Node): string[] {
  if (node.kind === "signal") return [node.name];
  return [...new Set(children(node).flatMap(signalsIn))];
}

/** How many operations a formula does for each sample it reads. */
export function operationsIn(node: Node): number {
  const own = node.kind === "number" || node.kind === "signal" ? 0 : 1;
  return children(node).reduce((sum, child) => sum + operationsIn(child), own);
}

/** How far around a time a formula reads samples: `smooth` averages around it. */
export function reachMs(node: Node): number {
  const window = node.kind === "call" && node.fn === "smooth" ? node.args[1] : undefined;
  const own = window?.kind === "number" ? window.value * 500 : 0;
  return own + Math.max(0, ...children(node).map(reachMs));
}

/** Whether one sample of each signal is enough: `derivative` and `smooth` read the ones around. */
export function isInstant(node: Node): boolean {
  const readsAround = node.kind === "call" && (node.fn === "derivative" || node.fn === "smooth");
  return !readsAround && children(node).every(isInstant);
}
