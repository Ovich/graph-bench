// The judges' answers read in: what they wrote beside their files, recorded. The machinery's alone (page-apart#D1): a read
// of the page counts what the records hold. Only the judging panel's judges count: an answer beside a file the panel was
// never handed is somebody else's, put aside under another name.
import { existsSync, renameSync } from "node:fs";
import { plural } from "../lib/plural";
import { type ComparisonRecord, forExperiment, type Records } from "../records";
import { answersIn } from "./judge-files";
import { handOutSmaller } from "./partly-read";
import { handedIn } from "./reading/judge-turns";
import { answersNameOf } from "./reading/judges-answers";

/** How many files were answered by another than the panel, until a command says so. */
const NOT_THE_PANELS = "answers_not_the_panels";

/** Beside its file still, and read no more. */
const PUT_ASIDE = ".not-the-panels";

/** The answers of files the panel was never handed, put aside; those recorded before stay. */
export function putAside(
	records: Records,
	{ n, setup }: ComparisonRecord,
): void {
	const handed = handedIn(
		forExperiment(records, records.experiments.get(setup.experiment)),
	);
	const strays = setup.files.filter(
		({ path, answers, reused }) =>
			!reused && !handed.has(path) && existsSync(answers),
	);
	if (!strays.length) return;
	const recorded = new Set(
		records.comparisons.judgements(n).map(({ from }) => from),
	);
	const others = strays.filter((file) => !recorded.has(answersNameOf(file)));
	if (!others.length) return;
	for (const { answers } of others)
		renameSync(answers, `${answers}${PUT_ASIDE}`);
	const before = Number(records.meta.get(NOT_THE_PANELS) || 0);
	records.meta.set(NOT_THE_PANELS, String(before + others.length));
}

/** What the next command says of the answers put aside since the last one; undefined, none were. */
export function takePutAsideText(
	records: Pick<Records, "meta">,
): string | undefined {
	const count = Number(records.meta.get(NOT_THE_PANELS) || 0);
	if (!count) return undefined;
	records.meta.set(NOT_THE_PANELS, "");
	return `${plural(count, "judge file")} answered by another than the judging panel: not counted, and the panel will judge ${count === 1 ? "it" : "them"}. ${ALL_BY_THE_PANEL}`;
}

/** What an agent about to judge by itself is reminded of. */
export const ALL_BY_THE_PANEL =
	"Every judgment goes through the judging panel, a process of its own that knows nothing of your conversation: launch no judge yourself. There is nothing to set up and nobody to write to: gbench try <version>, or gbench try original before any, starts it and hands it the outputs. The graph-bench skill's judging.md says the rest";

/**
 * The answers its judges wrote since the last read, recorded, those read partly handed out again smaller (T49); how many
 * were new or moved.
 */
export function judgesRead(
	records: Records,
	comparison: ComparisonRecord,
): number {
	putAside(records, comparison);
	const added = records.comparisons.judged(
		comparison.n,
		comparison.setup.files.flatMap(answersIn),
	);
	return added + handOutSmaller(records, comparison);
}
