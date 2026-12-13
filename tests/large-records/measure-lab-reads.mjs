// Counts what the page asks of the instance on the large records, in a headless browser (redesign#D9, 3.4):
// opening the experiment reads each lab once; one new try then reads one lab, plus the opened idea's, and no
// variant context whose rounds did not change.
// node tests/large-records/measure-lab-reads.mjs --url <page url> --folder <project folder> --home <scratch home>
// (the instance serving that folder under that home is running; this only reads it and files one new try).
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";

const { values } = parseArgs({
	options: {
		url: { type: "string" },
		folder: { type: "string" },
		home: { type: "string" },
	},
});
if (!values.url || !values.folder || !values.home) {
	console.error(
		"usage: --url <page url> --folder <folder> --home <scratch home>",
	);
	process.exit(2);
}
const records = resolve(import.meta.dirname, "../../apps/gbench/src/records");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let asked = [];
const failed = [];
page.on("response", (response) => {
	if (response.status() >= 400)
		failed.push(`${response.status()} ${new URL(response.url()).pathname}`);
});
page.on("pageerror", (error) =>
	failed.push(`page error: ${String(error).slice(0, 120)}`),
);
page.on("request", (request) => {
	const { pathname } = new URL(request.url());
	if (
		request.method() === "GET" &&
		/^\/api\/(labs|experiments)\//.test(pathname)
	)
		asked.push(pathname);
});
const tally = () => {
	const counts = new Map();
	for (const path of asked) counts.set(path, (counts.get(path) ?? 0) + 1);
	const labs = [...counts].filter(([path]) =>
		/^\/api\/labs\/[^/]+$/.test(path),
	);
	const contexts = [...counts].filter(([path]) => path.endsWith("/context"));
	return {
		labs,
		contexts,
		experiment:
			counts.get("/api/experiments/exp%3A1") ??
			counts.get("/api/experiments/exp:1") ??
			0,
	};
};
const settle = (ms) => new Promise((done) => setTimeout(done, ms));

await page.goto(values.url);
await page.getByTestId("experiments-entry").click();
await page.getByTestId("idea-row").first().waitFor({ timeout: 60_000 });
await settle(4000);
const opening = tally();
console.log(
	`opening: ${opening.labs.length} labs read, ${opening.labs.filter(([, n]) => n > 1).length} of them more than once; ${opening.contexts.length} contexts; experiment read ${opening.experiment} times`,
);
console.log(
	"  labs read more than once:",
	JSON.stringify(opening.labs.filter(([, n]) => n > 1)),
);
console.log("  contexts:", JSON.stringify(opening.contexts));
const openedIdea = await page
	.getByTestId("opened-idea")
	.getAttribute("data-testid")
	.catch(() => null);
asked = [];
// one new try in lab l0, filed as the agent would: a row in the records and an Activity row for the page to follow
const filed = spawnSync(
	"bun",
	[
		"-e",
		`const { Records } = await import(${JSON.stringify(records)});
const records = Records.open(${JSON.stringify(values.folder)}, { home: ${JSON.stringify(values.home)}, clock: () => new Date() });
records.tries.add({ variant: "l0", round: 1, n: 7, kind: "try", status: "answered", cost: 0.001, sentMs: Date.now(), response: { content: [{ type: "text", text: "late" }] }, usage: { input_tokens: 10, output_tokens: 107 }, experiment: 1 });
records.activity.add({ kind: "event", act: false, text: "one new try" });
records.close();`,
	],
	{ encoding: "utf8", timeout: 30_000, windowsHide: true },
);
if (filed.status !== 0) throw new Error(filed.stderr);
await settle(5000);
const after = tally();
console.log(
	`one new try (opened idea shown: ${openedIdea !== null}): labs read ${JSON.stringify(after.labs)}; contexts ${JSON.stringify(after.contexts)}; experiment read ${after.experiment} times`,
);
console.log(
	`failed requests and page errors: ${failed.length ? failed.join("; ") : "none"}`,
);
await browser.close();
