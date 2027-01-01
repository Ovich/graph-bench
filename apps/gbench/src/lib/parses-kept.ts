// Parses of large JSON texts kept by a key while their text stays the same, up to a bound on the texts held: the oldest
// kept go first once it is passed (P-2: no cache without a size bound).
interface ParsesKept<T, Key> {
	/** The text parsed, from memory while it is the one last parsed under `key`. */
	parsed: (key: Key, text: string) => T;
}

export function parsesKept<T, Key = number>(
	mostCharacters: number,
): ParsesKept<T, Key> {
	const kept = new Map<Key, { text: string; value: T }>();
	let characters = 0;
	return {
		parsed: (key, text) => {
			const held = kept.get(key);
			if (held?.text === text) return held.value;
			if (held) {
				kept.delete(key);
				characters -= held.text.length;
			}
			const value = JSON.parse(text) as T;
			// one text past the bound is parsed, never kept
			if (text.length > mostCharacters) return value;
			kept.set(key, { text, value });
			characters += text.length;
			for (const [oldest, { text: its }] of kept) {
				if (characters <= mostCharacters) break;
				kept.delete(oldest);
				characters -= its.length;
			}
			return value;
		},
	};
}
