// Each experiment numbers its own versions from v1 (T16; T51: the original is `original`, the first tried v1): a version's
// kept name stays the project's (`v16`, a commit tried in two experiments keeps one), and each experiment shows and reads
// the n-th version it tried as `v<n>`, at its verbs' edges and in what the page reads of it. Addresses stay unique through
// `exp:<n>/`. A version it only looked at (`try --only`, never tried in full) takes no number: it is shown and read by its
// short commit (C3-1), until a full try gives it the next v<n>.
import type { ExperimentRecord, Records } from ".";

interface VersionNumbers {
	/** The text with each kept name of the experiment's versions as it shows it. */
	shown(text: string): string;
	/** A typed version, or an address beginning with one (`v2/r3`, `exp:2/v2/r3`, `8016cab/r1`), as it is kept. */
	kept(typed: string): string;
}

const AS_IS: VersionNumbers = { shown: (text) => text, kept: (typed) => typed };
const TYPED = /^((?:exp:\d+\/)?)(v\d+|[0-9a-f]{7})(?=\/|$)/;
const SHORT_COMMIT = 7;

/** The numbering of one experiment; none, the names as they are. */
export function versionNumbersOf(
	records: Records,
	experiment: ExperimentRecord | undefined,
): VersionNumbers {
	const isTried = (name: string) =>
		experiment?.setup.versions.includes(name) === true;
	const isOriginal = (name: string) =>
		records.versions.get(name)?.original === true;
	const tried = (experiment?.setup.versions ?? []).filter(
		(name) => !isOriginal(name),
	);
	const lookedAt = experiment
		? records.experiments
				.heldVersions(experiment.n)
				.filter((name) => !isTried(name) && !isOriginal(name))
		: [];
	const shownOf = new Map([
		...tried.map((kept, at): [string, string] => [kept, `v${at + 1}`]),
		...lookedAt.flatMap((kept): [string, string][] => {
			const commit = records.versions.get(kept)?.commit;
			return commit ? [[kept, commit.slice(0, SHORT_COMMIT)]] : [];
		}),
	]);
	if (![...shownOf].some(([kept, shown]) => kept !== shown)) return AS_IS;
	const keptOf = new Map([...shownOf].map(([kept, shown]) => [shown, kept]));
	const names = new RegExp(`\\b(${[...shownOf.keys()].join("|")})\\b`, "g");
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
