import { isTextField } from "./text-field";

/** A control that presses itself on Enter or Space: those keys there are its own, never the page's (V4-9). */
const isPressable = (target: EventTarget | null) =>
	target instanceof HTMLButtonElement ||
	target instanceof HTMLSelectElement ||
	target instanceof HTMLAnchorElement;

/** A key the page acts on: not typed into a field, no modifier, and not a focused control's own press (v4-F10, V4-9). */
export function isPageKey(event: KeyboardEvent): boolean {
	// A focused list (the run picker) takes every key as its own: a typed `1` there picks an option, never the Graph tool (V4-1).
	if (isTextField(event.target) || event.target instanceof HTMLSelectElement)
		return false;
	if (event.ctrlKey || event.metaKey || event.altKey) return false;
	if ((event.key === "Enter" || event.key === " ") && isPressable(event.target))
		return false;
	return true;
}

/** A control pressed by the pointer gives the focus back to the page, so the next Enter is the page's, not a second press of it (V4-9, V4-10). */
export function releaseFocusAfterPointer(event: React.MouseEvent<HTMLElement>) {
	if (event.detail > 0) event.currentTarget.blur();
}
