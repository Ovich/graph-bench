// The line JSON text goes wrong on: the runtime's parser says what, never where (V1-23, T22b).

/** The 1-based line of the first fault in text that is not JSON; the last line where the text ends too soon. */
export function jsonFaultLine(text: string): number {
	let at = 0;
	const skip = () => {
		while (/\s/.test(text[at] ?? "")) at++;
	};
	const take = (pattern: RegExp) => {
		const found = pattern.exec(text.slice(at));
		if (!found) throw at;
		at += found[0].length;
	};
	const STRING = /^"(?:[^"\\]|\\.)*"/;
	const items = (close: string, item: () => void) => {
		at++;
		skip();
		if (text[at] === close) {
			at++;
			return;
		}
		for (;;) {
			item();
			skip();
			if (text[at] !== ",") break;
			at++;
		}
		take(new RegExp(`^\\${close}`));
	};
	const value = (): void => {
		skip();
		if (text[at] === "{")
			items("}", () => {
				skip();
				take(STRING);
				skip();
				take(/^:/);
				value();
			});
		else if (text[at] === "[") items("]", value);
		else
			take(
				new RegExp(
					`${STRING.source}|^(?:-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?|true|false|null)`,
				),
			);
	};
	try {
		value();
		skip();
		if (at < text.length) throw at;
	} catch (fault) {
		if (typeof fault === "number") at = fault;
	}
	return text.slice(0, at).split("\n").length;
}
