import { isFocusedElementEditable, onKeyStroke } from "@vueuse/core";

/**
 * Calls `press` when the letter is typed on the page itself, as a shortcut: not in a field or a
 * dialog, nor in a menu or a list, where letters jump to an entry. While `when` is false there is
 * nothing to do, and the key is left to others.
 */
export function onLetter(letter: string, press: () => void, when: () => boolean = () => true) {
  onKeyStroke([letter, letter.toUpperCase()], (event) => {
    if (event.defaultPrevented || event.repeat) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const widget = (event.target as Element).closest?.("[role=dialog],[role=menu],[role=listbox]");
    if (isFocusedElementEditable() || widget || !when()) return;
    // Or it would be typed into the field that opens.
    event.preventDefault();
    press();
  });
}
