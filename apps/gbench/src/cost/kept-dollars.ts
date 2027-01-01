// The dollars the page reads are worked out by a reading that writes nothing (page-apart, section 5): what of them stands
// for good is written here, by the bench, as it starts, as the prices change and as runs settle.
import { workSlices } from "../lib/work-slices";
import type { Records } from "../records";
import { keptDollarsSince, settledRunsUnkept, spendMarkOf } from "./reading";
import { repriceSamples } from "./spending-cap";

const EVERY_MS = 2_000;

/** The kept calls no price was known for, priced; the ended runs the day's spend and the last days' count, kept. */
async function keepDollars(records: Records): Promise<void> {
	repriceSamples(records);
	const pause = workSlices();
	const { prices, runs } = settledRunsUnkept(
		records,
		keptDollarsSince(records),
	);
	for (const { runId, dollars } of runs) {
		await pause();
		records.runDollars.keep(runId, dollars(), prices);
	}
}

/** Looked at every 2 s, worked out only when something the spend is read from moved. */
export function startKeepingDollars(
	records: Records,
	everyMs = EVERY_MS,
): { stop(): void } {
	let seen: string | undefined;
	let isWorking = false;
	const tick = async () => {
		if (isWorking) return;
		const mark = `${spendMarkOf(records, keptDollarsSince(records))}|${records.forgotten()}`;
		if (mark === seen) return;
		isWorking = true;
		try {
			await keepDollars(records);
			seen = mark;
		} finally {
			isWorking = false;
		}
	};
	// a tick cut by the instance's end, or by a purge's lock, is taken again by the next
	const look = () => void tick().catch(() => undefined);
	const timer = setInterval(look, everyMs);
	look();
	return { stop: () => clearInterval(timer) };
}
