/** A field the person types text into: keys there are text, never the page's (v4-F10). The run picker is not one. */
export function isTextField(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLTextAreaElement ||
		(target instanceof HTMLInputElement &&
			target.type !== "range" &&
			target.type !== "checkbox")
	);
}
