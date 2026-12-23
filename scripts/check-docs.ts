/**
 * Fails when a function, class or component that two files or more use has no doc comment, so that
 * nobody has to open what is shared to know how to use it. Part of `pnpm check`.
 */
import { globSync, readFileSync } from "node:fs";
import { basename } from "node:path";

const SHARED_BY = 2;
/** An exported function or class, with the line above it. */
const exported =
  /(?<=^(.*)\n)export (?:async )?(?:function\*? (\w+)|class (\w+)|const (\w+) = (?:async )?(?:function|<|\(|\w+ =>|create))/gm;

const paths = globSync(["server/src/**/*.ts", "web/src/**/*.{ts,vue}"]);
const files = paths
  .filter((path) => !path.endsWith(".test.ts"))
  .map((path) => ({ path, text: readFileSync(path, "utf8") }));

/** Every name that each file imports. */
const imports = files.map(({ text }) => {
  const clauses = text.match(/^import [^;]+? from /gm) ?? [];
  return new Set(clauses.flatMap((clause) => clause.match(/\w+/g) ?? []));
});
const usersOf = (name: string) => imports.filter((names) => names.has(name)).length;

const undocumented = files.flatMap(({ path, text }) => {
  if (path.endsWith(".vue"))
    return text.includes("/**") ? [] : [{ path, name: basename(path, ".vue") }];
  return [...text.matchAll(exported)]
    .filter(([, above]) => !above.endsWith("*/"))
    .map(([, , ...names]) => ({ path, name: names.find(Boolean) ?? "" }));
});

const missing = undocumented.filter(({ name }) => usersOf(name) >= SHARED_BY);
for (const { path, name } of missing) console.error(`${path}: ${name} is shared and has no doc`);
if (missing.length > 0) process.exit(1);
