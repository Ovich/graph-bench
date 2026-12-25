// `y` on a row whose list holds its value cut: the whole one is read, then copied.
import type { KeyboardEvent } from "react";
import { copyText } from "../lib/json-viewer";

export const copiesWhole =
	(read: () => Promise<unknown>) => (event: KeyboardEvent) => {
		if (event.key !== "y" || event.ctrlKey || event.metaKey || event.altKey)
			return;
		void read().then(
			(value) =>
				value !== undefined && copyText(JSON.stringify(value, null, 2)),
			() => undefined,
		);
	};
