# Comments

By default, there is none. A comment stays only if a good reader, with the names, the types and the code in front of them, would still get something wrong without it. This holds for shared functions, components and tests too.

It then says one of these, and nothing else:

- a unit, or what `null`, 0 or an empty list means, when neither the name nor the type says it;
- a fact from outside this repository: the firmware, a browser, a library, PostgreSQL, a file format;
- a measured cost that explains a number, or code that is less simple than it could be;
- a trap: an order that matters, or a line that looks useless and is not.

Before writing one, try a better name, a constant with its unit, or a function of its own.

- One line where possible, in plain words, wrapped at 100 columns: `/** */` above a declaration or a field, `//` inside a function.
- Say a fact once, where it is decided. When the code changes, its comment changes or goes.
- Never what the code does, what it used to be, a section title, commented-out code, or a TODO without an issue number.
