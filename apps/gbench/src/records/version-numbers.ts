// Each experiment numbers its own versions from v1 (T16; T51: the original is `original`, the first tried v1): a version's
// kept name stays the project's (`v16`, a commit tried in two experiments keeps one), and each experiment shows and reads
// the n-th version it tried as `v<n>`, at its verbs' edges and in what the page reads of it. Addresses stay unique through
// `exp:<n>/`.
import type { ExperimentRecord, Records } from ".";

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
