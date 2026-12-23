---
paths:
  - "web/src/**/*.{vue,css}"
---

# Layout

- Text never sets a column's width. A stack is `grid grid-cols-1`, and a flex or grid child whose text does not wrap gets `min-w-0` and `truncate`.
- In development, `web/src/overflow.ts` outlines in red and logs anything that spills out of its parent. Check every page you touched at phone, tablet and desktop widths before saying it is done.
- Sizes, spaces and colours come from Tailwind's scale and the tokens in `web/src/style.css`, so that every page looks the same: no value in brackets for them.
- Changing a setting or a selection moves nothing else on the page: people click again where they just clicked.
- No text that explains the page. If a control needs a sentence, name it better or make it simpler.
