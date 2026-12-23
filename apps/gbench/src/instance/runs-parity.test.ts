// Runs, labs and cost parity (T127, V4-4, V5-m7, V3-10): a nested run, a lab's tries and sends, a run's cost, said alike by
// the CLI's show and the page's reads.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import {
	columnDecimalsOf,
	columnDollarsText,
	type LabDetail,
	labMatchLineOf,
	type RunListing,
	tryCostWordsOf,
} from "@graph-bench/contracts";
import { callCostText, costText } from "../cost";
import { labVerb } from "../lab";
import { nestedProject } from "../runs/nested-run.fixture";
import { labResponse, runsResponse } from "./read-api";
import { stopAll } from "./status-parity.fixture";
import { type InstanceContext, verbRoutes } from "./verb-routes";

afterEach(stopAll);

test("T127 parity: a nested run's origin and call count, and a lab's tries, as the CLI's show says them", async () => {
	const { records, folder } = nestedProject();
	const context: InstanceContext = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
		defaultServers: [],
		runningServers: () => Promise.resolve([]),
	};
	const shown = async (address: string) =>
		(
			await verbRoutes.show(context, {
				verb: "show",
				args: [address],
				flags: {},
				folder,
			})
		).text;
	const listed = (await runsResponse(
		records,
		new URL("http://localhost/api/runs"),
	).json()) as RunListing[];
	const nested = listed.find((run) => run.graphId === "profile_reading");
	const root = listed.find((run) => run.graphId === "intake");
	// the page's origin words end the CLI's started line: "…, nested in intake/r1"
	expect(await shown("profile_reading/r1")).toContain(
		`nested in ${nested?.nestedIn?.graphId}/${nested?.nestedIn?.name}`,
	);
	// the count the picker lists is the count the CLI's show says
	expect(await shown("intake/r1")).toContain(
		`${root?.calls} model call${root?.calls === 1 ? "" : "s"}`,
	);
	// a lab's tries: every try the CLI's show lists, the page's read serves, its failure in the same words
	records.labs.create({
		name: "pace",
		source: { from: "new" },
		folder: join(folder, "pace"),
	});
	records.variants.add({
		name: "pace",
		lab: "pace",
		snapshot: "s",
		changes: [],
	});
	for (let n = 1; n <= 5; n++)
		records.tries.add({
			variant: "pace",
			round: 1,
			n,
			kind: "try",
			status: n === 2 ? "failed" : "answered",
			cost: n === 2 ? null : 0.00001,
			sentMs: n,
			...(n === 2
				? { error: "429 rate_limit_error: slow down" }
				: { response: { content: [{ type: "text", text: `answer ${n}` }] } }),
		} as never);
	const cli = (await shown("v:pace")).split("\n");
	const lab = (await labResponse(records, "pace").json()) as LabDetail;
	const tries = lab.rounds.flatMap((round) => round.tries);
	expect(tries.map((each) => each.address)).toEqual(
		cli.flatMap((line) => /^\s+(v:pace\/t:\d+)\s/.exec(line)?.[1] ?? []),
	);
	for (const each of tries.filter((one) => one.error))
		expect(cli.some((line) => line.includes(each.error as string))).toBe(true);
}, 30_000);

test("V4-4 parity: a try billed but unanswered, its estimate said alike by show v:, show t:n and the page's read", async () => {
	const { records, folder } = nestedProject();
	const context: InstanceContext = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
		defaultServers: [],
		runningServers: () => Promise.resolve([]),
	};
	const shown = async (address: string) =>
		(
			await verbRoutes.show(context, {
				verb: "show",
				args: [address],
				flags: {},
				folder,
			})
		).text;
	records.labs.create({
		name: "held",
		source: { from: "new" },
		folder: join(folder, "held"),
	});
	records.variants.add({
		name: "held",
		lab: "held",
		snapshot: "s",
		changes: [],
	});
	records.tries.add({
		variant: "held",
		round: 1,
		n: 1,
		kind: "try",
		status: "failed",
		cost: 0.00018,
		estimated: true,
		sentMs: 1,
		error: "0 timeout_error: no answer in 60 s",
	});
	const lab = (await labResponse(records, "held").json()) as LabDetail;
	const [held] = lab.rounds.flatMap((round) => round.tries);
	expect(held?.estimated).toBe(true);
	const words = tryCostWordsOf(held as NonNullable<typeof held>);
	expect(words).toBe("about $0.00018, by estimate");
	expect(await shown("v:held")).toContain(words);
	expect(await shown("v:held/t:1")).toContain(words);
}, 30_000);

test("V5-m7 parity: a lab's match line, said alike by show lab: and the page's read, before a send and after", async () => {
	const { records, folder } = nestedProject();
	const context: InstanceContext = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
		defaultServers: [],
		runningServers: () => Promise.resolve([]),
	};
	const matchLines = async (name: string) => {
		const cli = (
			await verbRoutes.show(context, {
				verb: "show",
				args: [`lab:${name}`],
				flags: {},
				folder,
			})
		).text
			.split("\n")
			.find((line) => line.startsWith("match: "));
		const page = labMatchLineOf(
			(await labResponse(records, name).json()) as LabDetail,
		);
		return { cli, page };
	};
	const labWith = async (name: string, match?: LabDetail["match"]) => {
		await labVerb(context, {
			verb: "lab",
			args: [],
			flags: { new: name },
			folder,
		});
		if (match)
			records.variants.add({
				name,
				lab: name,
				snapshot: "s",
				changes: [],
				match,
			});
	};
	await labWith("unsent");
	await labWith("hand", {
		verdict: "nothing to compare",
		why: "a lab written new",
	});
	await labWith("short", { verdict: "differs", byTokens: 76 });
	for (const [name, words] of [
		["unsent", "match: not sent yet"],
		["hand", "match: nothing to compare: a lab written new"],
		["short", "match: differs by 76 tokens"],
	] as const) {
		const { cli, page } = await matchLines(name);
		expect(page).toStartWith(words);
		expect(cli).toBe(page);
	}
}, 30_000);

test("V3-10 parity: a run's and a call's cost said alike by show --cost and the page's columns (Calls, Cost, Cache): `< $0.0001` under a hundredth of a cent, two figures above", () => {
	for (const amount of [0.000005, 0.000014, 0.00003, 0.0001, 0.00015]) {
		const page = columnDollarsText(amount, columnDecimalsOf([amount]));
		expect(page).toBe(costText(amount));
		expect(page).toBe(
			callCostText({ cost: amount } as Parameters<typeof callCostText>[0]),
		);
	}
	expect(
		columnDollarsText(0.000014, columnDecimalsOf([0.000014, 0.00003])),
	).toBe(costText(0.000014));
});
