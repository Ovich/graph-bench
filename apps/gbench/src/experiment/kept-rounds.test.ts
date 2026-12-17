// What an experiment keeps in memory over writes is what reading it whole would say: after every write of a long mix, made
// here or by another connection, a purge, a restart, and whatever was asked in between.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Mandate } from "@graph-bench/contracts";
import { Records } from "../records";
import { Experiment } from ".";
import { heldIdeasOf, roundsOf } from "./experiment-rounds";

const MANDATE: Mandate = {
	question: "shorter?",
	good: "every fact kept",
	read: ["response.content[0].text"],
	budget: 500,
	involve: { mode: "at-end" },
	peers: [{ name: "editor", looksFor: "a terse editor" }],
} as unknown as Mandate;

/** The same draws at each run. */
function dice(seed: number) {
	let state = seed;
	const next = () => {
		state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
		return state / 2_147_483_648;
	};
	return {
		below: (n: number) => Math.floor(next() * n),
		of: <T>(from: readonly T[]): T =>
			from[Math.floor(next() * from.length)] as T,
	};
}

function project() {
	const home = mkdtempSync(join(tmpdir(), "gbench-kept-rounds-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	let ms = Date.parse("2026-12-14T10:00:00Z");
	const clock = () => {
		ms += 1_000;
		return new Date(ms);
	};
	const open = () => {
		const records = Records.open(folder, { home, clock });
		// how often every try of an experiment is read
		const counted = { whole: 0 };
		const { ofExperiment } = records.tries;
		records.tries.ofExperiment = (id, variants) => {
			if (!variants) counted.whole++;
			return ofExperiment(id, variants);
		};
		return {
			records,
			counted,
			context: { folder, clock, authHeader: undefined, records },
		};
	};
	return { open, clock };
}
type Opened = ReturnType<ReturnType<typeof project>["open"]>;

/** The kept answer beside one made with nothing kept, on the same connection. */
function same({ context, records, counted }: Opened, after: string) {
	const unkept = {
		...context,
		records: {
			...records,
			kept: <T>(_name: string, read: () => T) => read(),
			broughtForward: <T>(_name: string, whole: () => T) => whole(),
		} as Records,
	};
	counted.whole = 0;
	const list = Experiment.list(context);
	let keptReads = counted.whole;
	for (const { id } of records.experiments.list()) {
		const experiment = records.experiments.get(id);
		if (!experiment) continue;
		counted.whole = 0;
		const kept = [
			roundsOf(context, id),
			heldIdeasOf(context, experiment).groups,
			Experiment.detail(context, `exp:${id}`),
		];
		keptReads += counted.whole;
		expect(kept, after).toEqual([
			roundsOf(unkept, id),
			heldIdeasOf(unkept, experiment).groups,
			Experiment.detail(unkept, `exp:${id}`),
		]);
	}
	expect(list, after).toEqual(Experiment.list(unkept));
	return keptReads;
}

function openExperiment(records: Records): number {
	const id = records.experiments.open({
		question: "shorter?",
		mandate: MANDATE,
	});
	records.experiments.update(id, {
		state: "running",
		agreedAt: "2026-12-14T10:00:00.000Z",
	} as never);
	records.experimentEvents.add({
		experiment: id,
		kind: "agreed",
		text: "go",
		by: "agent",
	} as never);
	return id;
}

/** One write of any kind that can change what an experiment says, drawn. */
function writeOne(
	records: Records,
	experiment: number,
	roll: ReturnType<typeof dice>,
	step: number,
): string {
	const labs = records.labs.list().map((lab) => lab.name);
	const variants = labs.flatMap((lab) =>
		records.variants.ofLab(lab).map((variant) => variant.name),
	);
	const tries = variants.flatMap((variant) => records.tries.ofVariant(variant));
	const sending = tries.filter((each) => each.status === "sending");
	const kind =
		labs.length < 2
			? "lab"
			: roll.of([
					"lab",
					"variant",
					"send",
					"send",
					"send",
					"ask",
					"end",
					"end",
					"end",
					"fail",
					"mark",
					"mark",
					"verdict",
					"settle",
					"why",
					"match",
					"lab failed",
					"mandate",
					"event",
					"aside",
				] as const);
	const variant = roll.of(variants.length ? variants : ["none"]);
	switch (kind) {
		case "lab": {
			const name = `l${step}x`;
			records.labs.create({
				name,
				source: { from: "request", file: `${name}.json` },
				folder: name,
			} as never);
			records.variants.add({
				name,
				lab: name,
				snapshot: "s",
				changes: [],
			} as never);
			break;
		}
		case "variant": {
			const lab = roll.of(labs);
			records.variants.add({
				name: `${lab}-${step}`,
				lab,
				parent: lab,
				snapshot: "s",
				why: roll.of(["shorter", "plainer", undefined]),
				changes: [
					{
						file: "system.1.text.md",
						change: "edited",
						edit: `e${roll.below(3)}`,
					},
				],
			} as never);
			break;
		}
		case "send":
		case "ask": {
			const round = records.tries.lastRoundOf(variant) + 1;
			const n = records.tries.lastTryNumberOf(variant) + 1;
			for (let each = 0; each <= roll.below(3); each++)
				records.tries.add({
					variant,
					round,
					n: kind === "ask" ? round * 100 + each : n + each,
					kind: kind === "ask" ? "ask" : "try",
					status: "sending",
					sentMs: step * 1_000,
					experiment,
				} as never);
			break;
		}
		case "end":
		case "fail": {
			const { variant, round, n } =
				roll.of(sending.length ? sending : tries.slice(0, 1)) ?? {};
			if (variant === undefined || round === undefined || n === undefined)
				break;
			records.tries.update(
				{ variant, round, n },
				kind === "fail"
					? { status: "failed", error: "529 overloaded" }
					: {
							status: "answered",
							cost: 0.001 * (1 + roll.below(5)),
							endedMs: step * 1_000 + 400,
							usage: { input_tokens: 10, output_tokens: 2 + roll.below(9) },
							response: {
								content: [{ type: "text", text: roll.of(["yes", "no"]) }],
							},
						},
			);
			break;
		}
		case "mark": {
			const held = roll.of(tries) ?? { variant, n: 1 };
			records.grades.add({
				target: { kind: "try", variant: held.variant, n: held.n },
				ok: roll.below(2) === 0,
				why: "made up",
				by: roll.of(["judge", "agent", "editor"]),
				...(roll.below(2) ? { check: "dates" } : {}),
			});
			break;
		}
		case "verdict":
			records.verdicts.add({
				experiment,
				variant,
				kind: roll.of(["keep", "drop", "next", "ask"]),
				what: `found ${step}`,
				by: roll.of(["agent", { peer: "editor" }]),
				state: roll.of(["held", "waiting"]),
			} as never);
			break;
		case "settle": {
			const verdict = roll.of(records.verdicts.of(experiment));
			if (verdict)
				records.verdicts.update(
					verdict.seq,
					roll.below(2)
						? { state: "held", agreedWords: "yes" }
						: { state: "withdrawn" as never },
				);
			break;
		}
		case "why":
			records.variants.update(variant, {
				why: roll.of(["shorter", "with every date"]),
			});
			break;
		case "match":
			records.variants.update(variant, {
				match: { verdict: "differs", byTokens: roll.below(90) } as never,
			});
			break;
		case "lab failed":
			records.labs.update(roll.of(labs), { error: "400 made up" });
			break;
		case "mandate":
			records.experiments.update(experiment, {
				rubrics: [
					{
						good: "g",
						checks: [
							{
								name: "dates",
								passesWhen: "kept",
								grader: roll.of(["script", "pairwise"]),
							},
						],
						at: "2026-12-14T10:00:00.000Z",
					},
				],
			});
			break;
		case "event":
			records.experimentEvents.add({
				experiment,
				kind: roll.of(["asked", "answered", "paused", "continued"]),
				text: "?",
				by: "agent",
				round: roll.below(9),
			} as never);
			break;
		case "aside":
			records.meta.set("aside", String(step));
	}
	return `step ${step}: ${kind}`;
}

test.each([1, 2, 3, 4])(
	"what is kept over writes is what is read whole, after each of 250 writes (mix %i)",
	(seed) => {
		const { open } = project();
		const roll = dice(seed);
		let held = open();
		let experiment = openExperiment(held.records);
		same(held, "opened");
		let wholeReads = 0;
		for (let step = 1; step <= 250; step++) {
			let done = writeOne(held.records, experiment, roll, step);
			// some writes come several at once, with no look between them
			if (roll.below(4) === 0)
				done += `, ${writeOne(held.records, experiment, roll, step + 10_000)}`;
			if (step === 90) {
				// another process writes the same records
				const other = open();
				for (let each = 0; each < 5; each++)
					done = `another process, ${writeOne(other.records, experiment, roll, 20_000 + each)}`;
				other.records.close();
				same(held, done);
				continue;
			}
			if (step === 150) {
				held.records.purgeEverything();
				same(held, "purged");
				experiment = openExperiment(held.records);
				same(held, "opened again");
				continue;
			}
			if (step === 200) {
				held.records.close();
				held = open();
				same(held, "restarted");
				continue;
			}
			wholeReads += same(held, done);
		}
		// and it is kept: none of those looks read every try
		expect(wholeReads).toBe(0);
		held.records.close();
	},
);

test("a try that ends is in what is kept, and what a reader already holds does not change under it", () => {
	const { open } = project();
	const held = open();
	const { records, context } = held;
	const experiment = openExperiment(records);
	records.labs.create({
		name: "a",
		source: { from: "new" },
		folder: "a",
	} as never);
	records.variants.add({
		name: "a",
		lab: "a",
		snapshot: "s",
		changes: [],
	} as never);
	records.tries.add({
		variant: "a",
		round: 1,
		n: 1,
		kind: "try",
		status: "sending",
		sentMs: 1,
		experiment,
	} as never);
	const before = roundsOf(context, experiment);
	records.tries.update(
		{ variant: "a", round: 1, n: 1 },
		{ status: "answered", cost: 0.5 },
	);
	const after = roundsOf(context, experiment);
	expect([before[0]?.sending, before[0]?.cost]).toEqual([1, 0]);
	expect([after[0]?.sending, after[0]?.cost]).toEqual([0, 0.5]);
	// a write that touches no variant makes nothing again
	records.meta.set("aside", "1");
	expect(roundsOf(context, experiment)).toBe(after);
	records.close();
});
