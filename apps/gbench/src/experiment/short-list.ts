/** Names told, a long list by its first ones and how many more. */
export const NAMES_SHOWN = 20;
export const shortList = (names: readonly string[], most = NAMES_SHOWN) =>
	names.length > most
		? `${names.slice(0, most).join(", ")} and ${names.length - most} more`
		: names.join(", ");
