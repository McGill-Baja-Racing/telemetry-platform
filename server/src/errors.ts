/** An error in one line, with its causes. */
export function messageOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const message = error.message || ("code" in error ? String(error.code) : error.name);
  return error.cause ? `${message}: ${messageOf(error.cause)}` : message;
}

/** Tells an error from the same one repeating round after round, such as a master that is too old. */
export class RepeatedError {
  #last: string | null = null;

  isNew(error: unknown) {
    const message = messageOf(error);
    const isNew = message !== this.#last;
    this.#last = message;
    return isNew;
  }

  /** After a round without one: the same error is then new again. */
  clear() {
    this.#last = null;
  }
}
