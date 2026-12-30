// Moves keyboard and screen reader focus to an element. On the web a ref is the DOM element; elsewhere it has no
// `focus` and this does nothing. It does not scroll: the caller decides what to bring into view. Its own module
// so a test can see where focus was sent.
export function focusElement(target: unknown): void {
  (target as { focus?: (o: object) => void } | null)?.focus?.({ preventScroll: true });
}
