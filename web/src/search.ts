const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Whether `text` holds every word of `search`, in any order, accents and capitals aside. A number of
 * one or two digits stands alone: "nov 8" is not Nov 18.
 */
export function matches(text: string, search: string) {
  const whole = plain(text);
  return plain(search)
    .split(/[\s,]+/)
    .every((word) =>
      /^\d{1,2}$/.test(word)
        ? new RegExp(`(?<!\\d)${word}(?!\\d)`).test(whole)
        : whole.includes(word),
    );
}
