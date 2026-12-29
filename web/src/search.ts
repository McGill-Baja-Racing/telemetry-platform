const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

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
