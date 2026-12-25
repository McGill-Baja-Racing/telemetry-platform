# Comments

A top-level function, composable, class or component that other files use has a short `/** */` doc. Code inside a function has no comment. `pnpm check` refuses a shared one without a doc.

**The doc** lets someone use it without opening it: an editor shows it on hover, and an LLM reads it instead of the body.

- One to three sentences: what it gives, then only what the signature hides, such as units, what `null` means, what it throws, its cost on a long run.
- No `@param` or `@returns`. An example when the result is not obvious, such as "1:23.4".
- A file that holds a whole mechanism, such as the import or the exchange, starts with what comes in, what comes out, and why it is built this way.

**Inside a function**, give the next lines a better name or their own function instead of a comment. One stays only where a good reader would otherwise break the code: a measured cost, a fact of the firmware, a quirk of a library or a browser.

Say a fact once, where it is decided. No commented-out code, no TODO without an issue number, nothing about what the code used to be. Wrap at 100 columns.
