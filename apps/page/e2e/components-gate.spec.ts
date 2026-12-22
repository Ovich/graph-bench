import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { showGraph } from "./example-graph";

// The components gate (one-design#D17, #D21): every name the redesigned page builds, and `PLACES` lists, is found by `[data-component="…"]` on the page, in the tool or
// the variant that shows it. The page is the instance's, on the examples: the stand-in (STUB_PORT) and `examples/js-graph`
// (JS_PORT) served here, the bench's own client pointed at the stand-in with the placeholder key. `mismatch` and
// `interrupted` come from records seeded before the instance starts (D21). The visual comparison is P3's.
const root = resolve(import.meta.dirname, "../../..");
const entry = join(root, "apps/gbench/src/main.ts");
const recordsEntry = join(root, "apps/gbench/src/records");
const experimentEntry = join(root, "apps/gbench/src/experiment");
const compareEntry = join(root, "apps/gbench/src/compare");
const gitEntry = join(root, "apps/gbench/src/lib/git");
const examples = join(root, "examples");
const STUB_PORT = Number(process.env.GB_E2E_STUB_PORT ?? 2175);
const JS_PORT = Number(process.env.GB_E2E_JS_PORT ?? 2176);
const stubUrl = `http://127.0.0.1:${STUB_PORT}`;
const jsUrl = `http://localhost:${JS_PORT}`;
const FIXTURE_GRAPH = "fixture_graph";

/** The names each place of the page shows: the frame, then each tool, each state the walk reaches. */
const PLACES = {
	shell: [
		"cell-overflow",
		"sidebar-servers",
		"instance-switcher",
		// "all-projects-link" is this home's index alone (T121): the gate runs with GBENCH_NO_HUB, so none; its link is
		// pinned in rail-capture.test.tsx
		"record-toggle",
		"experiments-nav",
		"SpendingCap",
		"server-row",
		"capture-status",
		"graph-row",
		"sources-status",
		"top-bar",
		"graph-switcher",
		"run-picker",
		"tool-tabs",
		"run-header",
		"activity-bar",
		"address-bar",
	],
	client: [
		"client-bar",
		"client-facts",
		"run-strip",
		"client-out",
		"client-row",
	],
	mismatch: ["mismatch-row"],
	state: [
		"state-bar",
		"state-facts",
		"state-channels",
		"state-channel-row",
		"state-step",
		"state-channel",
		"channel-diff",
		"channel-log",
		"inspector",
		"inspector-head",
	],
	fromClient: ["from-client"],
	calls: [
		"calls-bar",
		"calls-facts",
		"kind-chips",
		"cache-node-filter",
		"capture-off",
		"key",
		"calls-trace",
		"call-row",
		"call-view",
		"call-model",
		"call-parameters",
		"call-request",
		"call-context",
		"call-block",
		"call-reply",
		"json-viewer",
		"json-toolbar",
	],
	graph: [
		"graph-bar",
		"graph-facts",
		"graph-tool",
		"graph-canvas",
		"zoom-controls",
		"minimap",
		"graph-playback",
		"graph-timeline",
	],
	cost: ["cost-bar", "cost-facts", "cost-kinds", "call-cost"],
	cache: [
		"cache-bar",
		"cache-facts",
		"cache-chart",
		"cache-prompt-bar",
		"cache-phase-bar",
		"call-cache",
	],
	experiments: [
		"ProjectList",
		"Crumbs",
		"Panel",
		"ExperimentHead",
		"VersionList",
		"VersionMenu",
		"VersionHead",
		"ComparisonsRun",
		"CodeDiff",
		"CriterionGrid",
		"IntervalTip",
		"NodeCases",
		"CaseOrder",
		"CaseFilters",
		"CaseGrid",
		"CriterionName",
		"CasePick",
		"CasesBand",
		"CaseHead",
		"AtlasPair",
		"PairSide",
		"JudgesWords",
		"CallList",
		"ContextDiff",
		"ExperimentSetup",
		"SetupCases",
		"SetupCaseGrid",
		"SetupQuestions",
		"QuestionGrid",
		"CalibrationScreen",
		"CalibrationLabel",
	],
	noGraph: ["no-graph-yet", "start-command"],
	emptyState: ["empty-state"],
	runFailed: ["run-failed-banner"],
	interrupted: ["interrupt-pill"],
	notServed: ["not-served-banner"],
	serverDown: ["server-not-served"],
} as const;

type Place = keyof typeof PLACES;

const processes: ChildProcess[] = [];
const environmentOf = (scratch: string) => ({
	...process.env,
	HOME: scratch,
	USERPROFILE: scratch,
	GBENCH_NO_HUB: "1",
	NO_COLOR: "1",
	GBENCH_ANTHROPIC_BASE_URL: stubUrl,
	GBENCH_ANTHROPIC_API_KEY: "stub-not-a-key",
});

/** Stops what this spec started, by its PID and its tree. */
function stopStarted() {
	for (const started of processes.splice(0)) {
		if (!started.pid) continue;
		if (process.platform === "win32")
			spawnSync("taskkill", ["/PID", String(started.pid), "/T", "/F"], {
				windowsHide: true,
			});
		else
			try {
				// its own process group (detached at the start): the server npx started goes with it
				process.kill(-started.pid, "SIGKILL");
			} catch {}
	}
}

async function untilAnswers(url: string, limitMs: number) {
	const end = Date.now() + limitMs;
	while (Date.now() < end) {
		try {
			if ((await fetch(url, { signal: AbortSignal.timeout(2_000) })).ok) return;
		} catch {}
		await new Promise((done) => setTimeout(done, 1_000));
	}
	throw new Error(`${url} did not answer within ${limitMs / 1000} s`);
}

/** The records the instance starts with: our server, a graph it no longer serves with a run whose change has a state write (linked), one whose change has none (mismatch) and a run stopped at an interrupt (D21). */
function seedRecords(scratch: string) {
	const seeded = spawnSync(
		"bun",
		[
			"-e",
			`const { Records } = await import(${JSON.stringify(recordsEntry)});
const records = Records.open(process.cwd(), { ${process.env.GBENCH_HOME ? "" : `home: ${JSON.stringify(scratch)}, `}clock: () => new Date() });
records.servers.upsert({ url: ${JSON.stringify(jsUrl)}, language: "js", state: "up" });
records.graphs.upsert({ graphId: ${JSON.stringify(FIXTURE_GRAPH)}, url: ${JSON.stringify(jsUrl)}, language: "js", state: "up" });
const graph = ${JSON.stringify(FIXTURE_GRAPH)};
const base = { graphId: graph, startedBy: "graph-bench", byBench: true, worktree: "", commit: "" };
records.runs.create({ ...base, name: "mismatch", threadId: "t-mismatch", runId: "lg-mismatch", status: "success", input: { topic: "x" }, values: { report: "done" } });
records.state.addCustomEvent({ graphId: graph, name: "mismatch" }, { namespace: "writer:1", step: 1, value: { kind: "change", channel: "notes", text: "no write follows" } });
records.runs.create({ ...base, name: "linked", threadId: "t-linked", runId: "lg-linked", status: "success", input: { topic: "x" }, values: { report: "done" } });
records.state.addCustomEvent({ graphId: graph, name: "linked" }, { namespace: "", step: 1, value: { kind: "change", channel: "report", text: "report written" } });
const linked = { graphId: graph, name: "linked" };
records.tasks.add(linked, { namespace: "", node: "writer", taskId: "task-1", step: 1, startedAt: "2026-12-06T12:00:00Z" });
records.state.setTaskResult(linked, { taskId: "task-1", namespace: "", node: "writer", step: 1, result: { report: "done" } });
records.state.addCheckpoint(linked, { namespace: "", checkpointId: "c0", step: 0, source: "input", next: ["writer"], values: {}, createdAt: "2026-12-06T12:00:00Z" });
records.state.addCheckpoint(linked, { namespace: "", checkpointId: "c1", parentId: "c0", step: 1, source: "loop", next: [], values: { report: "done" }, createdAt: "2026-12-06T12:00:01Z" });
records.runs.create({ ...base, name: "waiting", threadId: "t-waiting", runId: "lg-waiting", status: "running", threadStatus: "interrupted", interrupt: { kind: "dynamic", node: "approve", payload: "Publish this draft?" } });
${seededExperiment}
records.close();`,
		],
		{ cwd: scratch, encoding: "utf8", timeout: 30_000, windowsHide: true },
	);
	expect(seeded.status, seeded.stderr).toBe(0);
}

/**
 * Experiment 1 as its file, its replays and its judges would leave it: six cases of agent_js's callModel from the recorded
 * run \`ok\`, the original and v1 four times a case, a comparison whose judges answer from files written here, each read whole (T49: a
 * partial read is not counted), the two orders split on the first pairs, a decision, and the pairs offered to label. No version server is started: the screens
 * read the records alone.
 */
const seededExperiment = `const at = new Date().toISOString();
const { judgedOf } = await import(${JSON.stringify(`${experimentEntry}/experiment-state`)});
const { offerLabels } = await import(${JSON.stringify(`${experimentEntry}/labels`)});
const { Compare } = await import(${JSON.stringify(compareEntry)});
const { readFileSync, writeFileSync } = await import("node:fs");
const { git: gitAnswer } = await import(${JSON.stringify(gitEntry)});
const git = (...words) => gitAnswer(".", "-c", "user.email=e2e@localhost", "-c", "user.name=e2e", ...words).output.trim();
const committed = (said) => {
	writeFileSync("prompt.txt", said + "\\n");
	git("add", "prompt.txt");
	git("commit", "-qm", said);
	return git("rev-parse", "HEAD");
};
git("init", "-q");
const [before, after] = ["count them one by one", "say the number"].map(committed);
const cases = ["c1", "c2", "c3", "c4", "c5", "c6"];
for (const [k, name] of cases.entries())
	records.cases.add({ name, graph: "agent_js", node: "callModel", namespace: "", sourceRun: "ok", taskId: "t-" + name, step: k + 1, input: { messages: [{ type: "human", content: "count the words in case " + name }] }, asNode: "__start__", configurable: {}, startedAt: at, calls: 1 });
records.versions.put({ name: "original", ref: "HEAD", commit: before, worktree: process.cwd(), original: true });
records.versions.put({ name: "v1", ref: "shorter", commit: after, worktree: process.cwd(), why: "a shorter answer", original: false });
const asked = [{ name: "clear", asks: "Which answers more plainly?", grader: "pairwise", nodes: ["callModel"] }, { name: "short", asks: "words 1-12", grader: "programmatic", check: "words 1-12", nodes: ["callModel"], guardrail: true }];
const read = { see: "An answer as plain, in fewer words", workOn: { graph: "agent_js", step: "callModel" }, cases: { from: "recording:1" }, better: [asked[0]], mustNotWorsen: [asked[1]], mayPayFor: [], safeToReplay: ["callModel"], disputed: [], by: { see: "person", clear: "agent" } };
records.experiments.add(read.see, { file: { path: "experiment.yaml", read }, replays: 4, cases: { tuning: cases }, versions: ["original", "v1"], original: before, rubric: { criteria: asked, at } });
for (const name of cases)
	for (const [version, said] of [["original", "There are six words in it, counted one by one."], ["v1", "Six words."]])
		for (const k of [1, 2, 3, 4]) {
			const id = "exp:1/" + name + "/" + version + "/" + k;
			records.samples.add({ id, caseName: name, version, commit: version === "v1" ? after : before, nodes: [{ node: "callModel", output: { messages: [{ type: "ai", content: said + " (" + name + ", " + k + ")" }] }, at: 0, ms: 300 }], sources: { messages: [{ type: "human", content: "count the words in case " + name }] }, calls: [{ node: "callModel", step: "callModel", model: "claude-haiku-5-5", usage: { input: 40, output: 8 }, cost: 0.00001, cache: { read: 0, write: 0 } }], cost: 0.00001, cache: { read: 0, write: 0 }, ms: 300 });
			records.experiments.hold(1, { caseName: name, version, k, sampleId: id });
		}
const experiment = records.experiments.get(1);
const drawn = Compare.drawn({ records }, judgedOf(records, experiment), { a: "original", b: "v1" });
for (const { path, answers } of drawn.setup.files) {
	const pairs = [...new Set(readFileSync(path, "utf8").match(/\\bp-[0-9a-f]{8}\\b/g))];
	writeFileSync(answers, pairs.map((pair, n) => JSON.stringify({ pair, read: "whole", why: "plainer", pick: n < 2 ? "A" : "B" })).join("\\n"));
}
Compare.readJudgesNow(records);
records.decisions.add(1, { version: "v1", kind: "not confirmed", reason: "plainer on most cases, judged once", comparison: drawn.n });
offerLabels(records, experiment);`;

test.describe.configure({ mode: "serial" });

let scratch = "";
let environment: NodeJS.ProcessEnv = {};
const gbench = (...args: string[]) => {
	const ran = spawnSync("bun", [entry, ...args], {
		cwd: scratch,
		windowsHide: true,
		env: environment,
		encoding: "utf8",
		timeout: 120_000,
	});
	return { exit: ran.status, said: ran.stdout + ran.stderr, out: ran.stdout };
};
const linkOf = () =>
	(JSON.parse(gbench("--json").out) as { data: { url: string } }).data.url;

/** What this page shows now: every `data-component` it carries. */
const namesOn = (page: Page) =>
	page.evaluate(() =>
		[...document.querySelectorAll("[data-component]")].map(
			(each) => (each as HTMLElement).dataset.component as string,
		),
	);

const found = new Map<Place, Set<string>>();
async function seen(page: Page, place: Place) {
	if (process.env.GB_E2E_DEBUG)
		console.log(place, page.url(), [...(await namesOf(page))].join(" "));
	found.set(
		place,
		new Set([...(found.get(place) ?? []), ...(await namesOf(page))]),
	);
}
const namesOf = async (page: Page) => new Set(await namesOn(page));

/** Opens an address with the address bar's field (a tool with a filter takes `/` for itself), until the address bar says it (the page may still be reading when the key is pressed). */
async function goTo(page: Page, address: string) {
	await expect(async () => {
		await page.getByTestId("address-bar").click({ timeout: 2_000 });
		await page
			.getByTestId("address-input")
			.fill(`${basename(scratch)}/${address}`, { timeout: 2_000 });
		await page.keyboard.press("Enter");
		await expect(page.getByTestId("address-bar")).toContainText(address, {
			timeout: 2_000,
		});
	}).toPass({ timeout: 30_000 });
}

test.beforeAll(async () => {
	test.setTimeout(300_000);
	scratch = realpathSync(mkdtempSync(join(tmpdir(), "gbench-e2e-gate-")));
	environment = environmentOf(scratch);
	const logs = join(scratch, "logs");
	mkdirSync(logs);
	const start = (command: string, args: string[], cwd: string, env = {}) => {
		const started = spawn(command, args, {
			cwd,
			env: { ...process.env, ...env },
			windowsHide: true,
			shell: process.platform === "win32",
			detached: process.platform !== "win32",
			stdio: "ignore",
		});
		processes.push(started);
		return started;
	};
	start(
		"node",
		[join(examples, "anthropic-stub/anthropic-stub.mjs"), String(STUB_PORT)],
		root,
	);
	if (!existsSync(join(examples, "js-graph/node_modules")))
		spawnSync("npx", ["-y", "yarn@1.22.22", "install"], {
			cwd: join(examples, "js-graph"),
			shell: process.platform === "win32",
			timeout: 180_000,
			windowsHide: true,
		});
	start(
		"npx",
		[
			"@langchain/langgraph-cli",
			"dev",
			"--no-browser",
			"--no-reload",
			"--port",
			String(JS_PORT),
		],
		join(examples, "js-graph"),
		{
			ANTHROPIC_BASE_URL: stubUrl,
			ANTHROPIC_API_KEY: "stub-not-a-key",
			LANGSMITH_TRACING: "false",
		},
	);
	await untilAnswers(`${jsUrl}/ok`, 90_000);
	seedRecords(scratch);
	const attached = gbench("attach", jsUrl);
	expect(attached.exit, attached.said).toBe(0);
	// Recording is off by default (recording#D1): the gate's runs are kept only once it is on.
	expect(gbench("record", "on", "--ok", "yes").exit).toBe(0);
	// node-replay#D17: a run priced as its graph's last one needs the project's cap; the stand-in's calls cost nothing real
	expect(gbench("budget", "1", "--ok", "the stand-in only").exit).toBe(0);
	// Runs, all in the stand-in's words: a thread of two turns, a failed run, custom events, an interrupt.
	for (const [graph, ...args] of [
		[
			"agent_js",
			"--label",
			"ok",
			"--input",
			'{"messages":[{"role":"user","content":"count the words in graph bench"}]}',
		],
		[
			"agent_js",
			"--label",
			"refused",
			"--input",
			'{"messages":[{"role":"user","content":"refuse this call"}]}',
		],
		["research_js", "--label", "research", "--input", "@example"],
		["review_js", "--label", "review", "--input", "@example"],
	] as const)
		if (process.env.GB_E2E_DEBUG)
			console.log(graph, gbench("run", graph, ...args).said.slice(0, 400));
		else gbench("run", graph, ...args);
	gbench(
		"run",
		"agent_js",
		"--thread",
		"ok",
		"--label",
		"ok2",
		"--input",
		'{"messages":[{"role":"user","content":"and in bench"}]}',
	);
	expect(gbench("lab", "research_js/research/0001", "--as", "cold").exit).toBe(
		0,
	);
	expect(gbench("resend", "cold", "--n", "1").exit).toBe(0);
});

test.afterAll(() => {
	gbench("--stop");
	stopStarted();
});

test("the shell and the tools carry every named component", async ({
	page,
}) => {
	test.setTimeout(240_000);
	await page.setViewportSize({ width: 1400, height: 900 });
	await page.goto(linkOf());
	await showGraph(page, "agent_js");
	await goTo(page, "agent_js/ok");
	// the run header's figures open the run's details
	await page.getByTestId("run-details-button").click();
	await expect(page.locator('[data-component="run-header"]')).toBeVisible();
	await seen(page, "shell");
	await page.getByTestId("run-details-button").click();
	for (const tool of ["state", "calls", "graph", "cost", "cache"] as const) {
		await page.getByTestId(`tool-tab-${tool}`).click();
		await expect(page.getByTestId(`tool-tab-${tool}`)).toHaveAttribute(
			"aria-selected",
			"true",
		);
		await page.waitForTimeout(800);
		if (tool === "graph")
			for (let zoomed = 0; zoomed < 6; zoomed++)
				await page.getByRole("button", { name: "zoom in" }).click();
		if (tool === "calls") {
			await page.locator('[data-component="call-row"]').first().click();
			await expect(page.locator('[data-component="call-view"]')).toBeVisible();
			await page.getByTestId("call-parameters-button").click();
		}
		await seen(page, "shell");
		if (tool !== "state") await seen(page, tool);
		if (tool === "state") await seen(page, "state");
	}
	// State on a thread of two turns: thread, then changes with a channel opened, then a channel's log.
	await page.setViewportSize({ width: 1920, height: 1000 });
	await goTo(page, "agent_js/ok2");
	await page.getByTestId("tool-tab-state").click();
	await page.waitForTimeout(800);
	await seen(page, "state");
	await page
		.locator('[data-component="state-channels"] [data-row]')
		.first()
		.click();
	await page.waitForTimeout(500);
	await seen(page, "state");
	await page.setViewportSize({ width: 1400, height: 900 });
	await goTo(page, "research_js/research");
	await page.getByTestId("tool-tab-client").click();
	await page.waitForTimeout(800);
	await page.locator('[data-component="client-row"]').first().click();
	await seen(page, "client");
	await goTo(page, `${FIXTURE_GRAPH}/mismatch`);
	await page.getByTestId("tool-tab-client").click();
	await page.waitForTimeout(800);
	await seen(page, "mismatch");
	await goTo(page, `${FIXTURE_GRAPH}/linked`);
	await page.getByTestId("tool-tab-client").click();
	await page.getByTestId("client-to-state").first().click();
	await expect(page.locator('[data-component="from-client"]')).toBeVisible();
	await seen(page, "fromClient");
	await seen(page, "state");
	await seen(page, "notServed");
	await goTo(page, "agent_js/refused");
	await expect(
		page.locator('[data-component="run-failed-banner"]'),
	).toBeVisible();
	await seen(page, "runFailed");
	await goTo(page, `${FIXTURE_GRAPH}/waiting`);
	await page.getByTestId("run-details-button").click();
	await expect(page.locator('[data-component="interrupt-pill"]')).toBeVisible();
	await seen(page, "interrupted");
	await showGraph(page, "nested_js");
	await expect(page.getByTestId("address-bar")).toContainText("nested_js");
	await page.getByTestId("tool-tab-state").click();
	await expect(page.locator('[data-component="empty-state"]')).toBeVisible();
	await seen(page, "emptyState");
	// The Experiments screens on experiment 1: the list, the experiment in its panels down to a pair, what it is made of,
	// the pairs to label.
	await goTo(page, "experiments");
	await expect(page.locator('[data-component="ProjectList"]')).toBeVisible();
	await seen(page, "experiments");
	await page.getByTestId("experiment-line-1").click();
	// the versions alone; a click opens one, the same click closes it
	await expect(page.getByTestId("version-v1")).toBeVisible();
	await expect(page.getByTestId("panel-version")).toHaveCount(0);
	await page.getByTestId("version-v1").click();
	await expect(page.getByTestId("panel-version")).toContainText("clear");
	await page.getByTestId("version-v1").click();
	await expect(page.getByTestId("panel-version")).toHaveCount(0);
	await page.getByTestId("version-v1").click();
	await expect(page.getByTestId("panel-version")).toContainText("clear");
	await expect(page.getByTestId("panel-case")).toHaveCount(0);
	// its code, against the original of its experiment
	await page.getByRole("button", { name: "Code · 1 file" }).click();
	await expect(page.locator('[data-component="CodeDiff"]')).toContainText(
		"-count them one by one",
	);
	await seen(page, "experiments");
	await page.getByRole("button", { name: "Code · 1 file" }).click();
	await expect(page.locator('[data-component="CodeDiff"]')).toHaveCount(0);
	// its comparisons on demand; Escape closes the list and leaves the experiment
	await page.getByTestId("comparisons-run").click();
	await expect(page.getByTestId("comparison-1")).toBeVisible();
	await seen(page, "experiments");
	await page.keyboard.press("Escape");
	await expect(page.getByTestId("comparison-1")).toBeHidden();
	// a number opens the cases behind it, and lets go of them
	const number = page
		.getByRole("button", { name: /^clear: \d+ (better|same|worse)$/ })
		.first();
	// the six cases seeded share one input: the number counts them as one conversation, and says both
	await expect(number).toHaveText("1");
	await number.click();
	await expect(page.getByTestId("cases-shown")).toHaveAttribute(
		"title",
		/1 conversation, 6 cases$/,
	);
	await expect(page.locator(".xp-case")).toHaveCount(6);
	await number.click();
	await expect(page.getByTestId("cases-shown")).toHaveAttribute(
		"title",
		/^all · /,
	);
	await page.locator(".interval-graph").first().hover();
	await expect(page.locator('[data-component="IntervalTip"]')).toBeVisible();
	await seen(page, "experiments");
	await goTo(page, "exp:1/compare:1/p1");
	await expect(page.getByTestId("panel-case")).toContainText("p1");
	await page.waitForTimeout(800);
	await seen(page, "experiments");
	// j steps to the next pair, Back to the one before, Escape out of the case
	await page.locator("body").press("j");
	await expect(page.getByTestId("address-bar")).not.toContainText("/p1");
	// the step is an entry of the browser's a moment after it is shown: Back before that would leave the pair's place
	await expect(page).not.toHaveURL(/p1$/);
	await page.goBack();
	await expect(page.getByTestId("address-bar")).toContainText("/p1");
	await page.keyboard.press("Escape");
	await expect(page.getByTestId("panel-case")).toBeHidden();
	await expect(page.getByTestId("address-bar")).toContainText("compare:1");
	await goTo(page, "exp:1/setup");
	// the setup reads its experiment first ("Reading exp:1…")
	await expect(page.getByTestId("experiment-setup")).toBeVisible();
	await page.waitForTimeout(800);
	await seen(page, "experiments");
	await goTo(page, "exp:1/calibration");
	await expect(
		page.locator('[data-component="CalibrationScreen"]'),
	).toBeVisible();
	await page.waitForTimeout(800);
	await seen(page, "experiments");
});

test("the no-graph-yet state shows the start command the bench read", async ({
	page,
}) => {
	// Nothing attached and nothing done yet: the instance's own Activity says what it did, so it is stood in for as well.
	await page.route("**/api/activity*", (route) => route.fulfill({ json: [] }));
	// with an experiment, and no run, the page would open on that
	await page.route("**/api/experiments", (route) =>
		route.fulfill({ json: { experiments: [] } }),
	);
	await page.route("**/api/state", async (route) => {
		const real = await (await route.fetch()).json();
		await route.fulfill({
			json: {
				...real,
				servers: [],
				langgraphConfig: {
					configFile: "langgraph.json",
					language: "js",
					graphs: ["agent_js"],
					startCommand: "npx @langchain/langgraph-cli dev",
				},
			},
		});
	});
	await page.goto(linkOf());
	await expect(page.locator('[data-component="start-command"]')).toBeVisible();
	await seen(page, "noGraph");
	await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a server that stops is said in its menu row as bare gbench says it, no banner over the screen (T50, T126)", async ({
	page,
}) => {
	await page.goto(linkOf());
	await showGraph(page, "agent_js");
	stopStarted();
	// T126: the row says what bare gbench says of the server, never words of its own: its graphs not served now, calmly
	// in the row (a plain line, no error look), no banner over the screen
	const notServed = page.locator('[data-component="server-not-served"]');
	await expect(notServed).toContainText(/not served now: .*agent_js/, {
		timeout: 30_000,
	});
	await expect(notServed).not.toHaveClass(/warn|err/);
	await expect(page.locator('[data-component="server-restart"]')).toHaveCount(
		0,
	);
	await expect(page.getByTestId("graph-state-banner")).toHaveCount(0);
	await seen(page, "serverDown");
});

test("every name of the page was found in its place", () => {
	const wanted = Object.values(PLACES).flat();
	expect(new Set(wanted).size).toBe(wanted.length);
	const missing = (Object.keys(PLACES) as Place[]).flatMap((place) =>
		PLACES[place]
			.filter((name) => !found.get(place)?.has(name))
			.map((name) => `${place}: ${name}`),
	);
	expect(missing).toEqual([]);
});
