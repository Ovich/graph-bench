// The body of the page's thread (a Bun `Worker`, started by `PageThread.start`): the address the person knows, at a plain
// `http://localhost:<port>/`. It serves the page and its assets at `/` and every deep path, answers what
// `answered-here.ts` lists from the records, and hands the rest on.
// 127.0.0.1 only; no token, session, Host or Origin check (index#1242 A, rule 0d: a local tool).
import pageHtml from "@graph-bench/page/src/index.html";
import { CacheReading } from "../cache/reading";
import { forAnyMethod, withOtherMethodsRefused } from "../lib/allowed-methods";
import { serveLoopback } from "../lib/loopback-serve";
import { onUncaught } from "../lib/process-fault";
import { openReader, type RecordsReader } from "../records/reader";
import { answeredHere } from "./answered-here";
import { answersFrom } from "./answers";
import { handingOnTo } from "./hand-on";
import { countingOpen } from "./open-pages";
import { STILL_HANDED_ON } from "./still-handed-on";
import type { PageThreadSays, PageThreadStart } from "./thread-messages";

declare const self: Worker;

const say = (message: PageThreadSays) => self.postMessage(message);

/** The records of the bench that started this thread, which has them open already: their schema is this build's. */
function readerOf({ recordsPath, folder }: PageThreadStart) {
	const records = openReader(
		recordsPath,
		{ checkout: folder, project: folder },
		{ isBenchUp: true },
	);
	if (!records) throw new Error(`no records at ${recordsPath}`);
	return records;
}

/** The first page's own reads go before it. */
const READ_AHEAD_AFTER_START_MS = 3_000;

/** P-2: the project's calls read a slice at a time, for the first run the page opens; one that fails is read when asked. */
const readAhead = (records: RecordsReader) =>
	setTimeout(
		() => void CacheReading.readAhead({ records }).catch(() => undefined),
		READ_AHEAD_AFTER_START_MS,
	).unref();

function servePage(bench: PageThreadStart) {
	const { port, machinery } = bench;
	const records = readerOf(bench);
	readAhead(records);

	const handOn = handingOnTo(machinery);
	const notFound = () => new Response("not found", { status: 404 });
	const stillHandedOn = Object.fromEntries(
		STILL_HANDED_ON.map((address) => [address, forAnyMethod(handOn)]),
	);
	return serveLoopback({
		port,
		// GBENCH_HOT (dev tooling): the page bundled again from source on each change, and reloaded in the open browser
		development: process.env.GBENCH_HOT ? { hmr: true } : false,
		routes: {
			// The page at `/` and at every deep path; an unknown API address stays 404.
			"/": pageHtml,
			"/*": pageHtml,
			"/api/*": forAnyMethod(notFound),
			...stillHandedOn,
			...withOtherMethodsRefused(
				answeredHere(answersFrom(records), { bench, handOn }),
			),
			// graph-bench-connect#D8: every open feed is one page keeping the instance alive
			"/api/live": {
				...forAnyMethod(handOn),
				GET: countingOpen(handOn, (open) => say({ kind: "pages", open })),
			},
			// call-lab#D7: the page's Run, the machinery's for good
			"/api/labs/:name/run": forAnyMethod(handOn),
			// a CLI from before `commandsPort`, which knows no other address
			"/_instance/*": forAnyMethod(handOn),
		},
		fetch: notFound,
	});
}

onUncaught((fault) => say({ kind: "fault", fault }));
self.onmessage = ({ data }: MessageEvent<PageThreadStart>) => {
	try {
		say({ kind: "listening", port: servePage(data).port as number });
	} catch (error) {
		const { message, code } = error as Error & { code?: string };
		say({ kind: "refused", message, ...(code ? { code } : {}) });
	}
};
