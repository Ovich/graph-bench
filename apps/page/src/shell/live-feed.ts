// The one live feed the browser's tabs share. A browser allows six HTTP/1.1 connections to a site, all its tabs together,
// and `GET /api/live` holds one for as long as it is open: with a feed per tab, the fifth tab left one connection for
// every read of every tab, and the sixth none (its page never loaded). The tab holding the lock reads the feed and says
// each seq to the others; when it closes, the next one waiting takes the lock.
import type { LiveMessage } from "@graph-bench/contracts";
import { waitAfterMissed } from "./bench-connection";

const FEED = "gbench-live";

/** What the tabs say to each other: the newest seq, or a tab just opened asking for it. */
type TabMessage = LiveMessage | "newest?";

/** Reads `GET /api/live` in this tab, opened again later each time it is refused (T127, V2-25), until `signal` aborts. */
function readFeed(onSeq: (seq: number) => void, signal: AbortSignal): void {
	let live: EventSource | undefined;
	let refused = 0;
	let reopen: ReturnType<typeof setTimeout> | undefined;
	const open = () => {
		live = new EventSource("/api/live");
		live.onopen = () => {
			refused = 0;
		};
		live.onmessage = (message) =>
			onSeq((JSON.parse(message.data) as LiveMessage).seq);
		live.onerror = () => {
			live?.close();
			reopen = setTimeout(open, waitAfterMissed(refused));
			refused++;
		};
	};
	open();
	signal.addEventListener("abort", () => {
		clearTimeout(reopen);
		live?.close();
	});
}

/** Hears every seq of the bench's feed, over one connection for all the browser's tabs; returns how to stop. */
export function followLiveFeed(onSeq: (seq: number) => void): () => void {
	const stopped = new AbortController();
	const { signal } = stopped;
	// a page served to another machine over plain http has no locks: it reads a feed of its own
	if (!navigator.locks) {
		readFeed(onSeq, signal);
		return () => stopped.abort();
	}
	const tabs = new BroadcastChannel(FEED);
	let newest: number | undefined;
	let leads = false;
	const heard = (seq: number) => {
		newest = seq;
		onSeq(seq);
	};
	const say = (message: TabMessage) => tabs.postMessage(message);
	tabs.onmessage = ({ data }: MessageEvent<TabMessage>) => {
		if (data !== "newest?") heard(data.seq);
		else if (leads && newest !== undefined) say({ seq: newest });
	};
	say("newest?");
	navigator.locks
		.request(FEED, { signal }, () => {
			leads = true;
			readFeed((seq) => {
				heard(seq);
				say({ seq });
			}, signal);
			// held until this tab stops following, or closes
			return new Promise<void>((release) =>
				signal.addEventListener("abort", () => release()),
			);
		})
		// stopped while still waiting for the lock
		.catch(() => undefined);
	signal.addEventListener("abort", () => tabs.close());
	return () => stopped.abort();
}
