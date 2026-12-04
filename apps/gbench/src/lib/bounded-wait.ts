/** Polls `isDone` until it holds, or throws past `limitMs` naming what was waited on (AGENTS rule 5). */
export async function waitUntil(
	isDone: () => Promise<boolean>,
	limitMs: number,
	waitedOn: string,
	pauseMs = 100,
): Promise<void> {
	const deadline = performance.now() + limitMs;
	while (performance.now() < deadline) {
		if (await isDone()) return;
		await Bun.sleep(pauseMs);
	}
	throw new Error(`gave up waiting for ${waitedOn} after ${limitMs} ms`);
}
