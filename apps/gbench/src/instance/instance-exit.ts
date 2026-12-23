// How an instance asked to stop ends (IS-1): its version servers ended by their trees first, then what it tidies, and its
// process gone within a bound well inside the stop limit the replacing command waits, whatever a step does meanwhile.

/** How long an instance asked to stop takes at most to exit: under `INSTANCE_STOP_LIMIT_MS`, so no command forces it. */
const INSTANCE_EXIT_BOUND_MS = 20_000;

interface ExitSteps {
	/** Its version servers' trees ended, none started again: a restart loop mid-way would outlive the instance. */
	endServers(): Promise<unknown>;
	/** The rest of its stop: ports confirmed free, copies deleted, its page server closed. */
	tidy(): Promise<unknown>;
	exit(): void;
}

/** The steps in order, a failed one never keeping the instance up; `exit` called once, at the latest at `boundMs`. */
export async function exitWithinBound(
	steps: ExitSteps,
	boundMs = INSTANCE_EXIT_BOUND_MS,
): Promise<void> {
	let atBound: ReturnType<typeof setTimeout> | undefined;
	const bound = new Promise<void>((resolve) => {
		atBound = setTimeout(resolve, boundMs);
	});
	const ordered = (async () => {
		await steps.endServers().catch(() => {});
		await steps.tidy().catch(() => {});
	})();
	await Promise.race([ordered, bound]);
	clearTimeout(atBound);
	steps.exit();
}
