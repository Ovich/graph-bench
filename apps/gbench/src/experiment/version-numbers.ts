// Each experiment numbers its own versions from v1 (T16; T51: the original is `original`, the first tried v1): a version's
// kept name stays the project's (`v16`, a commit tried in two experiments keeps one), and each experiment shows and reads
// the n-th version it tried as `v<n>`, at its verbs' edges and in what the page reads of it. Addresses stay unique through
// `exp:<n>/`.
import type { VerbHandler } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";

interface VersionNumbers {
	/** The text with each kept name of the experiment's versions as it shows it. */
	shown(text: string): string;
	/** A typed version, or an address beginning with one (`v2/r3`, `exp:2/v2/r3`), as it is kept. */
	kept(typed: string): string;
}

const AS_IS: VersionNumbers = { shown: (text) => text, kept: (typed) => typed };
const TYPED = /^((?:exp:\d+\/)?)(v\d+)(?=\/|$)/;

/** The numbering of one experiment; none, the names as they are. */
export function versionNumbersOf(
	records: Records,
	experiment: ExperimentRecord | undefined,
): VersionNumbers {
	const tried = (experiment?.setup.versions ?? []).filter(
		(name) => !records.versions.get(name)?.original,
	);
	const shownOf = new Map(tried.map((kept, at) => [kept, `v${at + 1}`]));
	if (![...shownOf].some(([kept, shown]) => kept !== shown)) return AS_IS;
	const keptOf = new Map([...shownOf].map(([kept, shown]) => [shown, kept]));
	const names = new RegExp(`\\b(${tried.join("|")})\\b`, "g");
	return {
		shown: (text) => text.replace(names, (kept) => shownOf.get(kept) ?? kept),
		kept: (typed) =>
			typed.replace(
				TYPED,
				(_whole, at: string, shown: string) =>
					`${at}${keptOf.get(shown) ?? shown}`,
			),
	};
}

/** The experiment a verb's words are read in: the one an `exp:<n>` or a `compare:<n>` names, else the running one, else the newest. */
export function experimentOfWords(
	records: Records,
	words: readonly string[],
): ExperimentRecord | undefined {
	for (const word of words) {
		const [, kind, n] =
			/^(?:gbench:\/\/[^/]+\/)?(exp|compare):(\d+)/.exec(word) ?? [];
		const named =
			kind === "exp"
				? Number(n)
				: kind && records.comparisons.get(Number(n))?.setup.experiment;
		if (named) return records.experiments.get(named);
	}
	return records.experiments.running() ?? records.experiments.list()[0];
}

/** A verb of the experiment, its words read and its answer and said lines written in the experiment's own numbering. */
export const inOwnNumbers =
	(handler: VerbHandler<Records>): VerbHandler<Records> =>
	async (context, request) => {
		const { records, say } = context;
		// read again each time: a version tried joins the experiment, a start makes one
		const numbers = () =>
			versionNumbersOf(records, experimentOfWords(records, request.args));
		const { kept } = numbers();
		// V5-8: every word a version can be typed in: the words, the word as typed (start, try and finish get a path
		// resolved from it, `main.ts`), each flag's value (`--against v1`)
		const flags = Object.fromEntries(
			Object.entries(request.flags).map(([name, value]) => [
				name,
				typeof value === "string" ? kept(value) : value,
			]),
		);
		const answer = await handler(
			say ? { ...context, say: (line) => say(numbers().shown(line)) } : context,
			{
				...request,
				args: request.args.map(kept),
				...(request.typed === undefined ? {} : { typed: kept(request.typed) }),
				flags,
			},
		);
		const { shown } = numbers();
		return {
			...answer,
			text: shown(answer.text),
			next: answer.next.map(shown),
			data: JSON.parse(shown(JSON.stringify(answer.data ?? null))),
		};
	};
