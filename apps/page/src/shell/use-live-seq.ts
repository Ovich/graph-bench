import type { LiveMessage } from "@graph-bench/contracts";
import { useEffect, useState } from "react";

/** The records' newest seq from `GET /api/live` (see-graph#D25); 0 until it answers. The browser reconnects by itself. */
export function useLiveSeq(): number {
	const [seq, setSeq] = useState(0);
	useEffect(() => {
		const live = new EventSource("/api/live");
		live.onmessage = (message) => {
			setSeq((JSON.parse(message.data) as LiveMessage).seq);
		};
		return () => live.close();
	}, []);
	return seq;
}
