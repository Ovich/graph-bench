// bun tools/fill-bench/fill.ts <scenes.json> <project folder>
// Writes a project's records as if its experiments had been worked: labs and their versions, answers, marks, comparisons
// with their judges' picks, decisions. Through the bench's own records and lab verb, so what reads them is the product as
// it is; every number it then shows is worked out by the product from the picks. Nothing is sent and no bench runs. Set
// GBENCH_HOME to a home of its own: it refuses to write into the human's.
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type {
	DecisionBasis,
	Mandate,
	MandateRubric,
	Side,
	VersionJudgment,
} from "@graph-bench/contracts";
import {
	draw,
	graderPickOf,
	label,
} from "../../apps/gbench/src/compare/calibration";
import { foundOnTargets } from "../../apps/gbench/src/compare/compare-numbers";
import {
	evidenceReadingOf,
	numbersIn,
} from "../../apps/gbench/src/compare/compare-reads";
import { Experiment } from "../../apps/gbench/src/experiment";
import { labVerb } from "../../apps/gbench/src/lab";
import {
	readBody,
	readIndex,
	storeVariant,
	writeIndex,
} from "../../apps/gbench/src/lab/lab-folder";
import {
	type ComparisonRecord,
	type ExperimentRecord,
	type PairRecord,
	Records,
} from "../../apps/gbench/src/records";

type Kind = "go on" | "keep" | "drop" | "ask";
interface Scenes {
	experiments: {
		scene?: string;
		question: string;
		opened: string;
		ended?: string;
		paused?: boolean;
		mandate: Mandate;
		cases: Record<
			string,
			{ messages: { role: string; text: string }[]; source?: string }
		>;
		versions: {
			key: string;
			words: string | null;
			from?: string;
			at: string;
			system: string;
			replies: Record<string, string[]>;
			/** When each reply was sent, in the same order; absent, 'at'. */
			sent?: Record<string, string[]>;
			failed?: Record<string, number>;
			/** The criteria it was made to improve, as `--targets` names them: a keep is confirmed on them. */
			targets?: string[];
		}[];
		comparisons: {
			at: string;
			ended?: string;
			a: string;
			b: string;
			kind: "full" | "look" | "selfCheck";
			/** Which of the mandate's `rubrics` it was judged by, from 1; absent, the one that holds. */
			rubric?: number;
			fresh?: boolean;
			fromStart?: boolean;
			choseBy?: number;
			replies?: string;
			failed?: Partial<Record<Side, number>>;
			messagesLeftOut?: number;
			judges: number;
			pairs: {
				case: string;
				a: number;
				b: number;
				first: Side;
				judge?: number;
				better?: Side | "tie";
				grades?: Record<Side, Record<string, number>>;
				why?: string;
				/** By criterion, the pairwise judge's pick and why. */
				criteria?: PairRecord["criteria"];
				/** By side and criterion, the single grader's grade (a number: a grade, no flag) or grade and flags; each reply graded alone. */
				single?: Record<Side, Record<string, number | SingleGrade>>;
			}[];
			/** A self-check's outcome, as compare records it. */
			selfCheck?: "passed" | "failed";
		}[];
		/** The person's calibration: a draw as the product makes it, labelled as the grader except on the first `disagree` pairs of each criterion. */
		calibration?: { disagree: Record<string, number> };
		decisions: {
			version: string;
			kind: Kind;
			at: string;
			words: string;
			humanWords?: string;
			waits?: boolean;
			basis: DecisionBasis | null;
			comparison?: number;
		}[];
		opinions?: {
			version: string;
			by: string;
			kind: Exclude<Kind, "ask">;
			words: string;
			at: string;
		}[];
		marks?: {
			version: string;
			case: string;
			answer: number;
			check?: string;
			ok: boolean;
			why: string;
			by: string;
			source?: string;
			blind?: boolean;
		}[];
		against?: { version: string; at: string }[];
	}[];
	labs?: {
		name: string;
		messages: { role: string; text: string }[];
		replies: string[];
		at: string;
	}[];
}

const [scenesPath, projectPath] = process.argv.slice(2);
if (!scenesPath || !projectPath)
	throw new Error(
		"bun tools/fill-bench/fill.ts <scenes.json> <project folder>",
	);
const home = process.env.GBENCH_HOME;
if (!home || resolve(home) === join(homedir(), ".graph-bench"))
	throw new Error("set GBENCH_HOME to a home of its own");

const scenes = JSON.parse(readFileSync(scenesPath, "utf8")) as Scenes;
mkdirSync(projectPath, { recursive: true });
const folder = realpathSync(projectPath);
let now = new Date(0);
const clock = () => now;
const records = Records.open(folder, { clock });
const context = { folder, clock, authHeader: undefined, records };
/** `Rome, a family of four` of the second experiment is the lab `rome_2`; a second Rome, `rome_2b`. */
const labNames = new Map<string, string>();
function labOf(of: string, at: number, place: number): string {
	const key = `${at}/${of}`;
	const city = of.split(",")[0]?.toLowerCase().replace(/\W+/g, "_");
	const name = `${city}_${at + 1}`;
	const held = labNames.get(key);
	if (held) return held;
	const free = [...labNames.values()].includes(name)
		? `${name}_c${place + 1}`
		: name;
	labNames.set(key, free);
	return free;
}
const kindOf = (kind: Kind) => (kind === "go on" ? "next" : kind);

/** A request brought into a lab, as its first or its next one; the variant it became. */
async function broughtIn(
	lab: string,
	messages: { role: string; text: string }[],
	system: string | undefined,
	made: { of?: string; why?: string; from?: string },
): Promise<string> {
	const held = records.labs.get(lab);
	if (held && made.from)
		writeIndex(held.folder, { ...readIndex(held.folder), base: made.from });
	const answer = await labVerb(context, {
		verb: "lab",
		args: [],
		flags: { "from-request": `${lab}.json`, as: lab },
		folder,
		inputText: JSON.stringify({
			model: "claude-sonnet-5-5",
			max_tokens: 1000,
			...(system ? { system } : {}),
			messages: messages.map(({ role, text }) => ({ role, content: text })),
		}),
	});
	if (answer.exit !== 0) throw new Error(`${lab}: ${answer.text}`);
	const { folder: files } = records.labs.get(lab) as { folder: string };
	if (made.of) records.labs.setCase(lab, made.of);
	const variant = records.variants.ofLab(lab).at(-1)?.name;
	if (variant) {
		if (made.why) records.variants.update(variant, { why: made.why });
		return variant;
	}
	// a lab's first request is a variant once it is sent
	const body = readBody(files, null);
	if (!body) throw new Error(`${lab}: no request`);
	storeVariant(files, lab, body);
	records.variants.add({
		name: lab,
		lab,
		snapshot: lab,
		...(made.why ? { why: made.why } : {}),
		changes: [],
		request: JSON.parse(body.body.toString("utf8")) as unknown,
	});
	writeIndex(files, { ...readIndex(files), base: lab });
	return lab;
}

function answered(
	variant: string,
	replies: string[],
	failed: number,
	experiment?: number,
	sentAt: string[] = [],
): void {
	const sent = {
		variant,
		round: 1,
		kind: "try" as const,
		sentMs: now.getTime(),
		...(experiment ? { experiment } : {}),
	};
	// what was sent together is a round
	const hours = [...new Set(sentAt)];
	for (const [at, text] of replies.entries()) {
		const sentThen = sentAt[at];
		const sentMs = sentThen ? new Date(sentThen).getTime() : sent.sentMs;
		records.tries.add({
			...sent,
			n: at + 1,
			round: sentThen ? hours.indexOf(sentThen) + 1 : 1,
			sentMs,
			status: "answered",
			endedMs: sentMs + 4_000,
			response: { content: [{ type: "text", text }] },
			usage: { input_tokens: 900, output_tokens: Math.ceil(text.length / 4) },
			cost: 0.0004,
		});
	}
	const lab = records.labs.get(records.variants.get(variant)?.lab ?? "");
	if (lab)
		records.labs.update(lab.name, {
			spent: lab.spent + 0.0004 * replies.length,
		});
	for (let at = 0; at < failed; at++)
		records.tries.add({
			...sent,
			n: replies.length + at + 1,
			status: "failed",
			endedMs: now.getTime() + 4_000,
			error: "529 overloaded_error: Overloaded",
		});
}

/** The product's own draw of the baseline's pairs, labelled by the person: as the grader, but otherwise on the first `disagree[criterion]` pairs. */
function calibrated(
	experiment: number,
	disagree: Record<string, number>,
): void {
	const held = records.experiments.get(experiment) as ExperimentRecord;
	const rubric = Experiment.rubrics(held).at(-1);
	if (!rubric) throw new Error(`exp:${experiment}: no rubric to calibrate`);
	const set = draw(context as never, rubric);
	if ("refused" in set) throw new Error(`exp:${experiment}: ${set.refused}`);
	const other = { A: "B", B: "A", tie: "A" } as const;
	for (const [place, pair] of set.pairs.entries()) {
		const record = records.comparisons
			.pairsOf(pair.comparison)
			.find(({ n }) => n === pair.n) as PairRecord;
		for (const criterion of set.criteria) {
			const pick = graderPickOf(record, criterion) ?? "tie";
			const grader = pick === "tie" ? "tie" : pick === pair.first ? "A" : "B";
			const person =
				place < (disagree[criterion] ?? 0) ? other[grader] : grader;
			label(context as never, set, pair.id, criterion, person);
		}
	}
}

for (const [at, scene] of scenes.experiments.entries()) {
	now = new Date(scene.opened);
	// the scene's rubric is the comparisons' series, not the mandate's
	const {
		good,
		checks,
		rubrics: series,
		...mandate
	} = scene.mandate as Mandate &
		Pick<MandateRubric, "good" | "checks"> & { rubrics?: MandateRubric[] };
	const id = records.experiments.open({
		question: scene.question,
		mandate,
		rubrics: series ?? [{ good, checks, at: scene.opened, humanWords: "go" }],
	});
	records.experiments.update(id, {
		state: "agreed",
		agreedAt: scene.opened,
		agreedWords: "go",
		...(scene.paused ? { paused: true } : {}),
	});
	records.experimentEvents.add({
		experiment: id,
		kind: "agreed",
		text: "go",
		by: "agent",
		round: 0,
	});
	const cases = Object.keys(scene.cases);
	const variants = new Map<string, string>();
	const variantOf = (version: string, of: string) =>
		variants.get(`${version}/${of}`) as string;
	const keys = new Map(
		scene.versions.map(({ key, words }) => [
			key,
			words === null ? "original" : `why:${words}`,
		]),
	);
	for (const version of scene.versions) {
		now = new Date(version.at);
		if (version.targets)
			records.experimentEvents.add({
				experiment: id,
				kind: "targets",
				text: JSON.stringify({
					version: keys.get(version.key),
					targets: version.targets,
				}),
				by: "agent",
			});
		for (const [place, of] of cases.entries()) {
			const replies = version.replies[of];
			if (!replies) continue;
			const variant = await broughtIn(
				labOf(of, at, place),
				scene.cases[of]?.messages ?? [],
				version.system,
				{
					of,
					...(version.words === null ? {} : { why: version.words }),
					...(version.from ? { from: variantOf(version.from, of) } : {}),
				},
			);
			variants.set(`${version.key}/${of}`, variant);
			answered(
				variant,
				replies,
				version.failed?.[of] ?? 0,
				id,
				version.sent?.[of],
			);
		}
	}
	// what a script or a judge marked, once its version had its answers
	for (const mark of scene.marks ?? [])
		records.grades.add({
			target: {
				kind: "try",
				variant: variantOf(mark.version, mark.case),
				n: mark.answer,
			},
			ok: mark.ok,
			why: mark.why,
			by: mark.by,
			...(mark.check ? { check: mark.check } : {}),
			...(mark.source ? { source: mark.source } : {}),
			...(mark.blind ? { blind: true } : {}),
		});
	const numbers: number[] = [];
	const rubrics = Experiment.rubrics(
		records.experiments.get(id) as ExperimentRecord,
	);
	for (const held of scene.comparisons) {
		now = new Date(held.at);
		const textOf = (version: string, of: string, answer: number) =>
			scene.versions.find(({ key }) => key === version)?.replies[of]?.[
				answer - 1
			] ?? "";
		const failed = { a: held.failed?.a ?? 0, b: held.failed?.b ?? 0 };
		const rubric = held.rubric ?? rubrics.length;
		const { criteria = [] } = rubrics[rubric - 1] ?? {};
		const number = records.comparisons.add(
			{
				experiment: id,
				a: keys.get(held.a) as string,
				b: keys.get(held.b) as string,
			},
			held.pairs.map((pair, n) => ({
				n: n + 1,
				blindId: `p-${at}${held.at.slice(11, 16).replace(":", "")}${n}`,
				case: pair.case,
				a: {
					variant: variantOf(held.a, pair.case),
					n: pair.a,
					text: textOf(held.a, pair.case, pair.a),
				},
				b: {
					variant: variantOf(held.b, pair.case),
					n: pair.b,
					text: textOf(held.b, pair.case, pair.b),
				},
				first: pair.first,
				...(pair.judge ? { file: pair.judge } : {}),
				...(pair.better ? { better: pair.better } : {}),
				...(pair.grades ? { grades: pair.grades } : {}),
				...(pair.single ? { single: singleGradesOf(pair.single) } : {}),
				...(pair.why ? { why: pair.why } : {}),
				...(pair.criteria ? { criteria: pair.criteria } : {}),
			})),
			() => ({
				kind: held.kind,
				criteria,
				rubric,
				...(held.fresh ? { fresh: true } : {}),
				...(held.selfCheck ? { selfCheck: held.selfCheck } : {}),
				casesShared: cases.filter((of) =>
					[held.a, held.b].every((version) => variantOf(version, of)),
				).length,
				...(held.choseBy
					? {
							choseBy: {
								side:
									scene.comparisons[held.choseBy - 1]?.a === held.a
										? ("a" as const)
										: ("b" as const),
								n: numbers[held.choseBy - 1] as number,
							},
						}
					: {}),
				...(held.replies ? { replies: held.replies } : {}),
				failed,
				isShort:
					Math.max(failed.a, failed.b) >
					0.1 * (held.pairs.length + Math.max(failed.a, failed.b)),
				messagesLeftOut: held.messagesLeftOut ?? 0,
				facts: scene.cases,
				files: Array.from({ length: held.judges }, (_, judge) =>
					join(home, "judges", `scene-${at + 1}`, `judge-${judge + 1}.txt`),
				),
			}),
		);
		numbers.push(number);
		if (held.ended) {
			now = new Date(held.ended);
			const record = records.comparisons.get(number) as ComparisonRecord;
			const { setup } = record;
			// as compare records it: the finding on the version's targets, the evidence per criterion beside it
			const { targets, trust } = evidenceReadingOf(context as never, record);
			const found = numbersIn(
				record,
				records.comparisons.pairsOf(number),
				targets,
				trust,
			);
			records.comparisons.pick(number, [], {
				isEnded: true,
				...(found
					? {
							setup: {
								...setup,
								found: foundOnTargets(setup.kind, found, targets),
								evidence: found.evidence,
								evidenceLine: found.evidenceLine,
							},
						}
					: {}),
			});
		}
	}
	const foundIn = (
		basis: Extract<VersionJudgment, { on: "comparison" }>,
		version: string,
	): VersionJudgment => {
		const n = numbers[basis.n - 1] as number;
		const key = keys.get(version) as string;
		const record = records.comparisons.get(n) as ComparisonRecord;
		return {
			...basis,
			n,
			against: record.a === key ? record.b : record.a,
			found: Experiment.findingOn(record, key) ?? "not certain",
		};
	};
	const acts = [
		...scene.decisions.map((each) => ({ ...each, by: "agent" as const })),
		...(scene.opinions ?? []).map((each) => ({
			...each,
			by: { peer: each.by },
			basis: null,
		})),
	].sort((one, other) => (one.at < other.at ? -1 : 1));
	for (const act of acts) {
		now = new Date(act.at);
		const basis = act.basis;
		const restsOn: VersionJudgment | undefined =
			!basis || basis.on === "recorded"
				? undefined
				: basis.on === "comparison"
					? foundIn(basis, act.version)
					: basis;
		const place = "comparison" in act ? act.comparison : undefined;
		records.verdicts.add({
			experiment: id,
			variant: variantOf(act.version, cases[0] as string),
			kind: kindOf(act.kind),
			what: act.words,
			by: act.by,
			state: "waits" in act && act.waits ? "waiting" : "held",
			...("humanWords" in act && act.humanWords
				? { agreedWords: act.humanWords }
				: {}),
			...(restsOn ? { restsOn } : {}),
			...(place ? { comparison: numbers[place - 1] as number } : {}),
		});
	}
	for (const { version, at: when } of scene.against ?? []) {
		now = new Date(when);
		records.experimentEvents.add({
			experiment: id,
			kind: "against",
			text: keys.get(version) as string,
			by: "agent",
		});
	}
	if (scene.calibration) calibrated(id, scene.calibration.disagree);
	if (scene.ended)
		records.experiments.update(id, { state: "ended", ended: scene.ended });
	console.log(
		`exp:${id}  ${scene.scene ?? ""}  ${scene.versions.length} versions, ${numbers.length ? `compare:${numbers[0]} to ${numbers.at(-1)}` : "no comparison"}`,
	);
}
for (const lab of scenes.labs ?? []) {
	now = new Date(lab.at);
	const variant = await broughtIn(lab.name, lab.messages, undefined, {});
	answered(variant, lab.replies, 0);
	console.log(`lab:${lab.name}`);
}
console.log(`written for ${folder}, under ${home}`);

type SingleGrade = NonNullable<PairRecord["single"]>[Side][string];
/** A scene's single grades, as a single grader's answers are kept: a bare number is a grade with no flag. */
function singleGradesOf(
	grades: Record<Side, Record<string, number | SingleGrade>>,
): NonNullable<PairRecord["single"]> {
	const graded = (side: Side) =>
		Object.fromEntries(
			Object.entries(grades[side]).map(([name, grade]) => [
				name,
				typeof grade === "number" ? { grade } : grade,
			]),
		);
	return { a: graded("a"), b: graded("b") };
}
