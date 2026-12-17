import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";

// The components gate (one-design#D17, #D21): every name the redesigned page builds, and `PLACES` lists, is found by `[data-component="…"]` on the page, in the tool or
// the variant that shows it. The page is the instance's, on the examples: the stand-in (STUB_PORT) and `examples/js-graph`
// (JS_PORT) served here, the bench's own client pointed at the stand-in with the placeholder key. `mismatch` and
// `interrupted` come from records seeded before the instance starts (D21). The visual comparison is P3's.
const root = resolve(import.meta.dirname, "../../..");
const entry = join(root, "apps/gbench/src/main.ts");
const recordsEntry = join(root, "apps/gbench/src/records");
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
		"all-projects-link",
		"record-toggle",
		"experiments-nav",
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
		"experiment-head",
		"experiment-picker",
		"experiment-state",
		"experiment-mandate",
		"experiment-rubric",
		"pause-toggle",
		"experiments-bar",
		"experiments-facts",
		"experiment-comparison-row",
		"experiment-version-row",
		"experiment-idea",
		"experiment-baseline",
		"experiment-call",
		"lab-round-context",
	],
	noGraph: ["no-graph-yet", "start-command"],
	emptyState: ["empty-state"],
	runFailed: ["run-failed-banner"],
	interrupted: ["interrupt-pill"],
	notServed: ["not-served-banner"],
	serverDown: ["server-down-banner"],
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
const records = Records.open(process.cwd(), { home: ${JSON.stringify(scratch)}, clock: () => new Date() });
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
records.close();`,
		],
		{ cwd: scratch, encoding: "utf8", timeout: 30_000, windowsHide: true },
	);
	expect(seeded.status, seeded.stderr).toBe(0);
}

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

/** The pane beside the list shows a row: it is opened already, or the first row of `rows` opens it. */
async function openedPane(page: Page, rows: string) {
	await page.waitForTimeout(500);
	if (!(await page.getByTestId("inspector").isVisible()))
		await page.locator(rows).first().click();
	await expect(page.getByTestId("inspector")).toBeVisible();
}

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
	expect(gbench("record", "on").exit).toBe(0);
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
	// An experiment on research's write call, two versions, a peer and a decision (experiments US4, US5); a comparison with its
	// pairs is comparisons.spec.ts's.
	expect(gbench("lab", "research_js/research/0004", "--as", "warm").exit).toBe(
		0,
	);
	const mandate = join(scratch, "mandate.json");
	writeFileSync(
		mandate,
		JSON.stringify({
			good: [
				{ name: "facts", passes_when: "every fact kept" },
				{ name: "length", passes_when: "under 80 words", grader: "script" },
			],
			read: ["response.content[0].text"],
			budget: 0.05,
			baseline: "w",
			cases: 1,
			self_check: false,
			involve: "on [keep]",
			peers: [{ name: "editor", looks_for: "a terse editor" }],
		}),
	);
	const step = (...args: string[]) => {
		const ran = gbench(...args);
		expect(ran.exit, ran.said).toBe(0);
	};
	step(
		"experiment",
		"Can write give a shorter report that keeps every fact?",
		"--mandate",
		mandate,
		"--agreed",
		"yes, go",
	);
	step("resend", "warm", "--n", "1");
	step(
		"resend",
		"warm",
		"--set",
		"params.json:max_tokens=123",
		"--why",
		"a shorter report",
		"--n",
		"1",
	);
	step("resend", "v:warm-2/t:1", "--ask", "why so short?");
	step(
		"grade",
		"v:warm-2/t:1",
		"pass",
		"--check",
		"length",
		"--why",
		"62 words",
		"--by",
		"words",
	);
	step("human", "--answer", "look at the long reports");
	step("decide", "v1", "drop", "drops the date", "--by", "editor");
	step("decide", "v1", "go-on", "shorter, one date lost", "--on", "peer");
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
	await page.getByTestId("sidebar-graph-agent_js").click();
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
	await page.getByTestId("sidebar-graph-nested_js").click();
	await expect(page.getByTestId("address-bar")).toContainText("nested_js");
	await page.getByTestId("tool-tab-state").click();
	await expect(page.locator('[data-component="empty-state"]')).toBeVisible();
	await seen(page, "emptyState");
	// the seeded experiment has decisions and no comparison: one being judged stands in for a row to open
	await page.route(/\/api\/experiments\/[^/]+\/comparisons$/, async (route) => {
		const held = await (await route.fetch()).json();
		const version = held.versions.find(
			(each: { key: string }) => each.key !== "original",
		);
		if (held.comparisons.length === 0 && version)
			held.comparisons.push({
				n: 1,
				at: version.at,
				a: version.key,
				b: "original",
				kind: "full",
				rubric: 1,
				judges: { count: 0, of: 3 },
				failed: { a: 0, b: 0 },
				casesShared: version.cases,
				messagesLeftOut: 0,
			});
		await route.fulfill({ json: held });
	});
	await page.getByTestId("experiments-entry").click();
	await expect(page.getByTestId("baseline")).toBeVisible();
	await seen(page, "experiments");
	await openedPane(page, '[data-testid="comparison-row"]');
	// what was changed is read once the pane is open
	await expect(
		page.locator('[data-component="lab-round-context"]').first(),
	).toBeVisible();
	await seen(page, "experiments");
	// the baseline opened from its card
	await page.getByTestId("baseline").locator(".cp-v").click();
	await expect(
		page.locator('[data-component="experiment-baseline"]'),
	).toBeVisible();
	await seen(page, "experiments");
	// A lab outside any experiment: its versions and the same pane.
	await page.getByTestId("experiment-picker").click();
	await page.getByRole("button", { name: "cold", exact: true }).click();
	await expect(page.getByTestId("lab-head")).toBeVisible();
	await seen(page, "experiments");
	await openedPane(page, '[data-testid="version-row"]');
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
		route.fulfill({ json: { experiments: [], labsOutside: [] } }),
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

test("a server that stops is said by its banner", async ({ page }) => {
	await page.goto(linkOf());
	await page.getByTestId("sidebar-graph-agent_js").click();
	stopStarted();
	await expect(
		page.locator('[data-component="server-down-banner"]'),
	).toBeVisible({
		timeout: 30_000,
	});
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
