// C1 checklist step 9: a simple cross-site POST (text/plain) to the instance's API is refused 415 and changes nothing;
// any method a GET route does not take is 405. The hub's 415 is its own home's (step 9 on an own-home hub: not here).
import { afterAll, expect, test } from "bun:test";
import { regressionSession, STEP_LIMIT_MS } from "./regression-session";

const session = regressionSession();
afterAll(() => session.stop(), STEP_LIMIT_MS);

test(
	"step 9: text/plain POSTs to the instance are 415, recording unchanged; a POST to / is 405",
	async () => {
		const bare = await session.gbench();
		const page = /^page (http:\/\/localhost:\d+)\/$/m.exec(bare.out)?.[1];
		expect(page).toBeDefined();
		const recording = async () =>
			(
				(await (await fetch(`${page}/api/state`)).json()) as {
					recording: unknown;
				}
			).recording;
		const before = await recording();
		for (const path of ["/api/record/on", "/api/record/off"]) {
			const refused = await fetch(`${page}${path}`, {
				method: "POST",
				headers: { "content-type": "text/plain;charset=UTF-8" },
				body: "{}",
			});
			expect([path, refused.status]).toEqual([path, 415]);
		}
		expect(await recording()).toEqual(before);
		const root = await fetch(`${page}/`, { method: "POST", body: "{}" });
		expect(root.status).toBe(405);
	},
	STEP_LIMIT_MS,
);
