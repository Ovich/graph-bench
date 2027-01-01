// `GET /api/live` (SSE): the one feed that tells an open page to ask again, now and at every change (see-graph#D25, GUI-13).
import type { LiveMessage } from "@graph-bench/contracts";
import { ExperimentReading } from "../experiment/reading";
import { FeedbackReading } from "../feedback/reading";
import type { RecordsReader } from "../records/reader";
import type { AskedOf } from "./answered-here";
import { isLocked, type PageAnswers } from "./answers";
import { countingOpen } from "./open-pages";

/** How often the feed looks at the records for a change (see-graph#D25). */
const LOOKS_EVERY_MS = 250;

/** Moves with every write, and with what the machinery alone knows as it says it. */
const markNow = (records: RecordsReader): string =>
	[
		ExperimentReading.markOf(records),
		records.commands.mark(),
		records.now.mark(),
		FeedbackReading.mark(),
	].join(" ");

/**
 * calls#D23 (T6): the seq moves on every records write, a call row's included, which adds no Activity row; the page reads
 * it as "something changed", never as an Activity seq (it reads Activity from its own last row).
 */
function feedOf(records: RecordsReader, leaves: AbortSignal): Response {
	const encoder = new TextEncoder();
	let looking: ReturnType<typeof setInterval> | undefined;
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			let changes = 0;
			const tell = () => {
				const message: LiveMessage = { seq: records.seq() + changes };
				controller.enqueue(
					encoder.encode(`data: ${JSON.stringify(message)}\n\n`),
				);
			};
			let told = markNow(records);
			tell();
			looking = setInterval(() => {
				try {
					const mark = markNow(records);
					if (mark === told) return;
					changes++;
					tell();
					told = mark;
				} catch (error) {
					// held by another program: looked at again at the next tick
					if (!isLocked(error)) throw error;
				}
			}, LOOKS_EVERY_MS);
			leaves.addEventListener("abort", () => {
				clearInterval(looking);
				controller.close();
			});
		},
		cancel() {
			clearInterval(looking);
		},
	});
	return new Response(stream, {
		headers: {
			"content-type": "text/event-stream",
			"cache-control": "no-cache",
		},
	});
}

export const liveRoutes = (
	{ records, forPage }: PageAnswers,
	{ onPagesOpen }: Pick<AskedOf, "onPagesOpen">,
) => ({
	// graph-bench-connect#D8: every open feed is one page keeping the instance alive
	"/api/live": {
		GET: countingOpen(
			forPage(({ signal }) => feedOf(records, signal)),
			onPagesOpen,
		),
	},
});
