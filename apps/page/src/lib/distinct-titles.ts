// Titles cut to a width, no two of them alike: where several would be cut to the same words, what they share is what
// goes, and the words that tell each one apart stay.

/** Where two titles part, moved back to the start of the word; a lab's name has `-`, `_` and `/` between its words. */
function partsAt(title: string, other: string): number {
	let at = 0;
	while (at < title.length && title[at] === other[at]) at++;
	const word = Math.max(
		...[" ", "-", "_", "/"].map((mark) => title.lastIndexOf(mark, at)),
	);
	return at >= title.length ? title.length : word + 1;
}

/** `chars`: how many fit. A title that fits is left whole. */
export function distinctTitles(titles: string[], chars: number): string[] {
	const room = Math.max(12, chars);
	const cut = (title: string) =>
		title.length <= room ? title : `${title.slice(0, room - 1).trimEnd()}…`;
	return titles.map((title, index) => {
		if (title.length <= room) return title;
		const alike = titles.filter(
			(other, at) =>
				at !== index && other !== title && cut(other) === cut(title),
		);
		if (alike.length === 0) return cut(title);
		// the latest parting tells it from every other
		const from = Math.max(...alike.map((other) => partsAt(title, other)));
		const tail = title.slice(from);
		const tailRoom = Math.min(tail.length, Math.max(8, Math.ceil(room * 0.62)));
		const head = title.slice(0, Math.max(3, room - tailRoom - 3)).trimEnd();
		return `${head}…${title.includes(" ") ? " " : ""}${tail.length > tailRoom ? `${tail.slice(0, tailRoom - 1).trimEnd()}…` : tail}`;
	});
}
