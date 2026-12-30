// The file an experiment is (the evaluations design): what the person decides and what the agent does, one line each. Read
// whole, every fault at once, each naming its line. A line may stand under `person` or `agent`, and where it stands says
// who decided it. The budget is the project's (`gbench budget`), never a line here.
import {
	ANCHORED_GRADES,
	type CaseAsked,
	type DecidedBy,
	type ExperimentCases,
	type ExperimentFile,
	type RubricCriterion,
	type StepName,
	type WorkOn,
} from "@graph-bench/contracts";
import { brokenLineOf, type FileLines, linesOf } from "./file-lines";

export interface FileFault {
	line: number;
	why: string;
}

/** What the file holds and where, with every fault in it; no file when too little of it can be read. */
interface FileRead {
	file?: ExperimentFile;
	lines: FileLines;
	faults: FileFault[];
	/** The questions named and not written yet, left out of `file`: a fault only once some were asked (runs-cases-waves#S10.3). */
	unfilled: FileFault[];
}

type Given = Record<string, unknown>;

/** Every line the file may hold. */
const LINES = [
	"see",
	"final",
	"work_on",
	"cases",
	"original",
	"at the final step",
	"how it gets there",
	"better",
	"must not worsen",
	"read",
	"references",
	"good enough",
	"safe to replay",
	"disputed",
] as const;
type Line = (typeof LINES)[number];

/** Those both may add to, each question its own. */
const SHARED: readonly Line[] = [
	"at the final step",
	"better",
	"must not worsen",
];
const QUESTION_FORM =
	"a criterion in plain words, { yes or no: … }, { grade: …, 1: …, … 5: … } or { check: … }; { which: …, read: ./readers/<name>.mjs } for a reader of its own";
/** What a comma or a colon does to a question written bare. */
const QUOTE_IT = "a criterion that holds a comma or a colon goes in quotes";
/** The kinds of question written as a map, by their key. */
const GRADERS_TYPED = ["which", "yes or no", "grade", "check"] as const;
const CASES_FORM =
	"a list, each case by its name: refund-refused: { shows: what it should show }";
const CASE_FORM =
	"{ shows: what it should show, run: <graph>/<run> }, run not needed";
/** Said of a file written before its cases were named. */
export const FROM_NO_MORE = "a run is a case only by its name now";
/** A case's name stands in addresses, `v1/refund-refused/2`, and a bare number would be a replay. */
const CASE_NAME = /^(?!\d+$)[\p{L}\p{N}_.-]+$/u;
const RUN_ADDRESS = /^[^/\s]+\/[^/\s]+$/;
const NAME = /^[\p{L}\p{N}-]+( [\p{L}\p{N}-]+)*$/u;

const isMap = (value: unknown): value is Given =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string =>
	typeof value === "string" && value.trim() !== "";

export function readExperimentFile(text: string): FileRead {
	const lines = linesOf(text);
	let given: unknown;
	try {
		given = Bun.YAML.parse(text);
	} catch (error) {
		const why = String((error as Error).message).replace(
			/^YAML Parse error: /,
			"",
		);
		return {
			lines,
			faults: [
				{ line: brokenLineOf(text), why: `not YAML: ${why}; ${QUOTE_IT}` },
			],
			unfilled: [],
		};
	}
	const reader = new FileReader(lines);
	const file = reader.read(given);
	// a drafted line left as drafted says what to write there, whatever else its line holds
	const unfilled = text.split(/\r?\n/).flatMap((each, at) =>
		[...each.matchAll(PLACEHOLDER)].map((found) => ({
			line: at + 1,
			why: `fill: ${found[1]}`,
		})),
	);
	const unfilledLines = new Set(unfilled.map(({ line }) => line));
	const ofQuestions = new Set(reader.unfilled.map(({ line }) => line));
	return {
		...(file ? { file } : {}),
		lines,
		faults: [
			...reader.faults.filter(({ line }) => !unfilledLines.has(line)),
			...unfilled.filter(({ line }) => !ofQuestions.has(line)),
		],
		unfilled: reader.unfilled,
	};
}

/** What a drafted file leaves to fill: `<fill: what to write>`. */
const PLACEHOLDER = /<fill: ([^>]+)>/g;
const placeholderStart = "<fill: ";
export const placeholderOf = (what: string) => `<fill: ${what}>`;

const isUnfilled = (value: unknown): boolean =>
	value === null ||
	(typeof value === "string" &&
		(value.trim() === "" || value.includes(placeholderStart)));

/** Nothing written of it, or a part of it still as drafted. */
const isUnfilledQuestion = (value: unknown): boolean =>
	isUnfilled(value) ||
	(isMap(value) &&
		(GRADERS_TYPED.some((kind) => kind in value && isUnfilled(value[kind])) ||
			Object.values(value).some(
				(each) => typeof each === "string" && isUnfilled(each),
			)));

/** What may stand under `at the final step`. */
const FINAL_FORM = "better, must not worsen and read";

/** Questions read through a reader where they name none of their own: a check reads the step's output itself. */
const readThrough = (
	reader: string | undefined,
	questions: readonly RubricCriterion[],
): RubricCriterion[] =>
	questions.map((each) =>
		reader && !each.reader && each.grader !== "programmatic"
			? { ...each, reader }
			: each,
	);

const guarded = (each: RubricCriterion): RubricCriterion => ({
	...each,
	guardrail: true,
});

/** Reads one file, gathering what is wrong as it goes. */
class FileReader {
	readonly faults: FileFault[] = [];
	readonly unfilled: FileFault[] = [];

	constructor(private readonly lines: FileLines) {
		for (const { keys, line } of lines.twice)
			this.faults.push({ line, why: `${keys.join(" › ")}: given twice` });
	}

	/** A fault at a key, said by its path. */
	private fault(keys: readonly string[], why: string): undefined {
		this.faults.push({
			line: this.lines.of(keys),
			why: `${keys.slice(1).join(" › ") || keys[0]}: ${why}`,
		});
	}

	read(given: unknown): ExperimentFile | undefined {
		if (!isMap(given)) {
			this.faults.push({ line: 1, why: "two parts: person: and agent:" });
			return undefined;
		}
		const held = new Map<Line, { by: DecidedBy; value: unknown }[]>();
		for (const [section, lines] of Object.entries(given)) {
			if (section !== "person" && section !== "agent") {
				this.fault([section], "only person: and agent: stand at the margin");
				continue;
			}
			// a block left to its comment, as a draft leaves the person's: nothing decided there yet
			if (lines === null) continue;
			if (!isMap(lines)) {
				this.fault([section], "holds lines, each a name and what it says");
				continue;
			}
			for (const [line, value] of Object.entries(lines)) {
				// a file written before: the budget alone says what may be paid
				if (line === "may pay for") continue;
				if (!LINES.includes(line as Line)) {
					this.fault(
						[section, line],
						line === "budget"
							? "the project's, not a line here: gbench budget"
							: `no such line; ${LINES.join(", ")}`,
					);
					continue;
				}
				const before = held.get(line as Line) ?? [];
				if (before.length && !SHARED.includes(line as Line))
					this.fault([section, line], "given under person and agent");
				held.set(line as Line, [...before, { by: section, value }]);
			}
		}
		return this.fileOf(held);
	}

	private fileOf(
		held: ReadonlyMap<Line, { by: DecidedBy; value: unknown }[]>,
	): ExperimentFile | undefined {
		const by: Record<string, DecidedBy> = {};
		/** One line read as `form` says; a fault when it is not so, or missing and needed. */
		const one = <T>(
			line: Line,
			form: string,
			read: (value: unknown) => T | undefined,
			needed = false,
		): T | undefined => {
			const [found] = held.get(line) ?? [];
			if (!found) {
				if (needed) this.fault(["person", line], `missing: ${form}`);
				return undefined;
			}
			by[line] = found.by;
			return read(found.value) ?? this.fault([found.by, line], form);
		};
		const text = (value: unknown) => (isText(value) ? value.trim() : undefined);
		const texts = (value: unknown) =>
			Array.isArray(value) && value.every((each) => isText(String(each)))
				? value.map((each) => String(each).trim())
				: undefined;
		const see = one("see", "what the person wants to see", text, true);
		const workOn = one(
			"work_on",
			"the graph to improve, <graph>, or one step of it, <graph>/<step>",
			workOnOf,
			true,
		);
		const final = one("final", "the step finally seen, <graph>/<step>", stepOf);
		if (final && workOn && !workOn.step)
			this.fault(
				[by.final ?? "agent", "final"],
				"a whole graph's final state is what is judged: no final with it",
			);
		const [casesGiven] = held.get("cases") ?? [];
		if (casesGiven) by.cases = casesGiven.by;
		const cases = casesGiven
			? this.casesOf([casesGiven.by, "cases"], casesGiven.value)
			: {};
		const questions = (path: readonly string[], map: unknown) =>
			this.questionsOf(path, map, workOn?.step ?? workOn?.graph ?? "*", by);
		const better = (held.get("better") ?? []).flatMap(({ by: who, value }) =>
			questions([who, "better"], value),
		);
		const mustNotWorsen = (held.get("must not worsen") ?? []).flatMap(
			({ by: who, value }) => questions([who, "must not worsen"], value),
		);
		const atFinal = this.atFinalStep(held, final?.step, by);
		this.eachNameOnce(better, mustNotWorsen, atFinal, by);
		const read = one("read", "the name of a reader", text);
		const optional = {
			read,
			readAtFinal: atFinal?.read,
			references: one("references", "a file of references, by case", text),
			goodEnough: one("good enough", "when to stop, in words", text),
			original: one("original", "the branch or commit measured from", text),
			howItGetsThere: one(
				"how it gets there",
				"how a change of the step reaches the final one, in words",
				text,
			),
		};
		const safeToReplay =
			one("safe to replay", "all, or [<step>, …]", (value) =>
				value === "all" ? ("all" as const) : texts(value),
			) ?? [];
		const disputed = one("disputed", "[<case>, …]", texts) ?? [];
		for (const name of disputed)
			if (cases && !(name in cases))
				this.fault(
					[by.disputed ?? "agent", "disputed"],
					`${name} is no case under cases:`,
				);
		if (!see || !workOn || !cases) return undefined;
		return {
			see,
			workOn,
			...(final ? { final } : {}),
			cases,
			better: readThrough(read, better),
			mustNotWorsen: readThrough(read, mustNotWorsen).map(guarded),
			...(atFinal
				? {
						atFinal: {
							better: readThrough(atFinal.read, atFinal.better),
							mustNotWorsen: readThrough(
								atFinal.read,
								atFinal.mustNotWorsen,
							).map(guarded),
						},
					}
				: {}),
			...Object.fromEntries(
				Object.entries(optional).filter(([, value]) => value !== undefined),
			),
			safeToReplay,
			disputed,
			by,
		};
	}

	/** A verdict names a question by its name alone: no two share one, at the final step either. */
	private eachNameOnce(
		better: readonly RubricCriterion[],
		mustNotWorsen: readonly RubricCriterion[],
		atFinal: ExperimentFile["atFinal"],
		by: Readonly<Record<string, DecidedBy>>,
	): void {
		const named = new Set(better.map(({ name }) => name));
		for (const [path, questions] of [
			[["must not worsen"], mustNotWorsen],
			[["at the final step", "better"], atFinal?.better ?? []],
			[["at the final step", "must not worsen"], atFinal?.mustNotWorsen ?? []],
		] as const)
			for (const { name } of questions)
				if (named.has(name))
					this.fault(
						[by[name] ?? "agent", ...path, name],
						"another criterion has this name",
					);
				else named.add(name);
	}

	/** What stands under `at the final step`: its questions, and the reader its judges read it through. */
	private atFinalStep(
		held: ReadonlyMap<Line, { by: DecidedBy; value: unknown }[]>,
		step: string | undefined,
		by: Record<string, DecidedBy>,
	): (NonNullable<ExperimentFile["atFinal"]> & { read?: string }) | undefined {
		const given = held.get("at the final step");
		if (!given) return undefined;
		const found: NonNullable<ReturnType<FileReader["atFinalStep"]>> = {
			better: [],
			mustNotWorsen: [],
		};
		for (const { by: who, value } of given) {
			const path = [who, "at the final step"];
			if (!step) this.fault(path, "needs final: <graph>/<step>");
			if (!isMap(value)) {
				this.fault(path, `${FINAL_FORM}, as at the step itself`);
				continue;
			}
			for (const [kind, held] of Object.entries(value)) {
				const questions = () =>
					this.questionsOf([...path, kind], held, step ?? "*", by);
				if (kind === "better") found.better.push(...questions());
				else if (kind === "must not worsen")
					found.mustNotWorsen.push(...questions());
				else if (kind !== "read") this.fault([...path, kind], FINAL_FORM);
				else if (isText(held)) found.read = held.trim();
				else this.fault([...path, kind], "the name of a reader");
			}
		}
		return found;
	}

	/** `cases:`, each by its name, in their order. */
	private casesOf(
		path: readonly string[],
		value: unknown,
	): ExperimentCases | undefined {
		if (value === null) return {};
		if (!isMap(value)) return this.fault(path, CASES_FORM);
		const { from } = value;
		if (isText(from) || Array.isArray(from))
			return this.fault([...path, "from"], `${FROM_NO_MORE}: ${CASES_FORM}`);
		return Object.fromEntries(
			Object.entries(value).flatMap(([name, given]) => {
				const asked = this.caseOf([...path, name], name, given);
				return asked ? [[name, asked]] : [];
			}),
		);
	}

	private caseOf(
		keys: readonly string[],
		name: string,
		given: unknown,
	): CaseAsked | undefined {
		if (!CASE_NAME.test(name))
			return this.fault(
				keys,
				"a name of letters, digits, - or _, not a number alone",
			);
		if (!isMap(given)) return this.fault(keys, CASE_FORM);
		const { shows, run, ...others } = given;
		const [other] = Object.keys(others);
		// `{ shows: 40 pages, two languages }`: the comma ended the text, and its rest is a key of nothing
		if (other !== undefined)
			return this.fault(
				keys,
				others[other] === null
					? `put what it shows in quotes: a comma ends it otherwise, before "${other}"`
					: `${CASE_FORM}: no ${other}`,
			);
		if (run !== undefined && !(isText(run) && RUN_ADDRESS.test(run.trim())))
			return this.fault(
				[...keys, "run"],
				"the run that fills it, <graph>/<run>",
			);
		if (shows === undefined ? run === undefined : !isText(shows))
			return this.fault(keys, `shows: what it should show; ${CASE_FORM}`);
		return {
			...(isText(shows) ? { shows: shows.trim() } : {}),
			...(isText(run) ? { run: run.trim() } : {}),
		};
	}

	/** The questions under `better` or `must not worsen`, each with who asked it. */
	private questionsOf(
		path: readonly string[],
		map: unknown,
		step: string,
		by: Record<string, DecidedBy>,
	): RubricCriterion[] {
		if (map === null) return [];
		if (!isMap(map)) {
			this.fault(path, `criteria, each a name and ${QUESTION_FORM}`);
			return [];
		}
		return Object.entries(map).flatMap(([name, value]) => {
			const keys = [...path, name];
			if (isUnfilled(name) || isUnfilledQuestion(value)) {
				this.unfilled.push(
					...[
						keys,
						...Object.keys(isMap(value) ? value : {}).map((key) => [
							...keys,
							key,
						]),
					]
						.map((each) => this.lines.of(each))
						.filter((line, at, all) => all.indexOf(line) === at)
						.map((line) => ({
							line,
							why: `${isUnfilled(name) ? "a criterion" : name}: not written yet`,
						})),
				);
				return [];
			}
			by[name] = path[0] as DecidedBy;
			if (!NAME.test(name)) {
				this.fault(keys, "a name of words, digits or -");
				return [];
			}
			const asked = this.questionOf(keys, value);
			return asked ? [{ name, nodes: [step], ...asked }] : [];
		});
	}

	/** A question, with the reader its judges alone read through where it names one. */
	private questionOf(
		keys: readonly string[],
		value: unknown,
	): Omit<RubricCriterion, "name" | "nodes"> | undefined {
		if (!isMap(value) || !("read" in value)) return this.askedOf(keys, value);
		const { read, ...question } = value;
		if (!isText(read))
			return this.fault([...keys, "read"], "the name of a reader");
		if ("check" in question)
			return this.fault(
				[...keys, "read"],
				"a check reads the step's output itself: no reader",
			);
		const asked = this.askedOf(keys, question);
		return asked && { ...asked, reader: read.trim() };
	}

	private askedOf(
		keys: readonly string[],
		value: unknown,
	): Pick<RubricCriterion, "asks" | "grader" | "scale" | "check"> | undefined {
		if (isText(value)) return { asks: value.trim(), grader: "pairwise" };
		if (!isMap(value)) return this.fault(keys, QUESTION_FORM);
		const kinds = GRADERS_TYPED.filter((kind) => kind in value);
		const [kind = ""] = kinds;
		const asks = value[kind];
		const grades = Object.keys(value).filter((key) => key !== kind);
		// `{ yes or no: answered, or left open? }`: the comma ended the question, and its rest is a key of nothing
		if (kinds.length === 1 && grades.some((key) => value[key] === null))
			return this.fault(
				keys,
				"put the criterion in quotes: a comma ends it otherwise",
			);
		if (kinds.length !== 1 || !isText(asks))
			return this.fault(keys, QUESTION_FORM);
		if (kind !== "grade")
			return grades.length
				? this.fault(keys, `${kind} takes nothing beside it`)
				: kind === "check"
					? { asks: asks.trim(), grader: "programmatic", check: asks.trim() }
					: {
							asks: asks.trim(),
							grader: kind === "yes or no" ? kind : "pairwise",
						};
		const scale = Array.from(
			{ length: ANCHORED_GRADES },
			(_, at) => value[String(at + 1)],
		);
		if (!scale.every(isText) || grades.length !== ANCHORED_GRADES)
			return this.fault(
				keys,
				`grade says what each of 1 to ${ANCHORED_GRADES} means`,
			);
		return {
			asks: asks.trim(),
			grader: "single",
			scale: scale.map((each) => each.trim()),
		};
	}
}

function stepOf(value: unknown): StepName | undefined {
	const [, graph, step] =
		/^([^/\s]+)\/([^/\s]+)$/.exec(String(value ?? "").trim()) ?? [];
	return graph && step ? { graph, step } : undefined;
}

/** `<graph>`, the whole graph; `<graph>/<step>`, one step of it. */
function workOnOf(value: unknown): WorkOn | undefined {
	const typed = String(value ?? "").trim();
	return /^[^/\s]+$/.test(typed) ? { graph: typed } : stepOf(typed);
}
