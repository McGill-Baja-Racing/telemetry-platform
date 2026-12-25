/** `list` with `item` in it, at the end, when `on`, or without it. */
export function withItem<T>(list: T[], item: T, on: boolean) {
  const others = list.filter((other) => other !== item);
  return on ? [...others, item] : others;
}
