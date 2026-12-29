export function messageOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const message = error.message || ("code" in error ? String(error.code) : error.name);
  return error.cause ? `${message}: ${messageOf(error.cause)}` : message;
}

export class RepeatedError {
  #last: string | null = null;

  isNew(error: unknown) {
    const message = messageOf(error);
    const isNew = message !== this.#last;
    this.#last = message;
    return isNew;
  }

  clear() {
    this.#last = null;
  }
}
