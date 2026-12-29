import { isFocusedElementEditable, onKeyStroke } from "@vueuse/core";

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
