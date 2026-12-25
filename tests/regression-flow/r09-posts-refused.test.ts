// C1 checklist step 9: a simple cross-site POST (text/plain) to the instance's API is refused 415 and changes nothing;
// any method a GET route does not take is 405. The hub's 415 is its own home's (step 9 on an own-home hub: not here).
import { afterAll, expect, test } from "bun:test";
import { regressionSession, STEP_LIMIT_MS } from "./regression-session";

const session = regressionSession();
afterAll(() => session.stop(), STEP_LIMIT_MS);

test(
	"step 9: text/plain POSTs to the instance are 415, the bench still up; a POST to / is 405",
	async () => {
		const bare = await session.gbench();
		const page = /^page (http:\/\/localhost:\d+)\/$/m.exec(bare.out)?.[1];
		expect(page).toBeDefined();
		const refused = await fetch(`${page}/_instance/stop`, {
			method: "POST",
			headers: { "content-type": "text/plain;charset=UTF-8" },
			body: "{}",
		});
		expect(refused.status).toBe(415);
		expect((await fetch(`${page}/api/state`)).status).toBe(200);
		const root = await fetch(`${page}/`, { method: "POST", body: "{}" });
		expect(root.status).toBe(405);
	},
	STEP_LIMIT_MS,
);
