/** The car refuses any other name. */
export function logName(typed: string) {
  return typed
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9-]+/g, "_")
    .slice(0, 40)
    .replace(/^_+|_+$/g, "");
}

export const logTitle = (file: string) => file.replace(/\.bin$/, "");
