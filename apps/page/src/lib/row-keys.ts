// A list of rows moved through by the keyboard, as the Calls tool first did (calls#D21) and the Cache tool now does
// (cost-cache#D20): `j` and `k` move the selection, Enter acts on the selected row; keys typed into a field are not
// the page's (`isPageKey`).
import { useEffect, useRef, useState } from "react";
import { isPageKey } from "./page-key";

export function useRowKeys(rowCount: number, onEnter: (at: number) => void) {
	const [selected, setSelected] = useState<number | null>(null);
	const keyActs = useRef<Record<string, () => void>>({});
	keyActs.current = {
		j: () => setSelected((at) => Math.min((at ?? -1) + 1, rowCount - 1)),
		k: () => setSelected((at) => Math.max((at ?? rowCount) - 1, 0)),
		Enter: () => {
			if (selected !== null && selected < rowCount) onEnter(selected);
		},
	};
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (!isPageKey(event)) return;
			const act = keyActs.current[event.key];
			if (!act) return;
			event.preventDefault();
			act();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
	return { selected, select: setSelected };
}
