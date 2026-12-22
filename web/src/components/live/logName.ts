/**
 * What was typed as the car can save it: up to 40 letters, digits, _ or -. "Boucle d'été, 2" gives
 * "Boucle_d_ete_2".
 */
export function logName(typed: string) {
  return typed
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9-]+/g, "_")
    .slice(0, 40)
    .replace(/^_+|_+$/g, "");
}

/** A log's name for people, without its `.bin`. */
export const logTitle = (file: string) => file.replace(/\.bin$/, "");
