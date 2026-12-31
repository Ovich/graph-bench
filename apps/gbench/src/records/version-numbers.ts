// Each experiment numbers its own versions from v1 (T16; T51: the original is `original`, the first tried v1): a version's
// kept name stays the project's (`v16`, a commit tried in two experiments keeps one), and each experiment shows and reads
// the n-th version it tried as `v<n>`, at its verbs' edges and in what the page reads of it. Addresses stay unique through
// `exp:<n>/`. A version it only looked at (`try --only`, never tried in full) takes no number: it is shown and read by its
// short commit (C3-1), until a full try gives it the next v<n>; so is one tried in full nowhere, a look under way or one
// whose server never answered, held by no experiment yet (V7-2).
import type { ExperimentRecord } from "./experiments-records";
import type { RecordsReader } from "./reader";
import type { VersionRecord } from "./versions-records";

interface VersionNumbers {
	/** The text with each kept name of the experiment's versions as it shows it. */
	shown(text: string): string;
	/** A typed version, or an address beginning with one (`v2/r3`, `exp:2/v2/r3`, `8016cab/r1`), as it is kept; one with a
	 * number is read by its commit too, as it was while only looked at. */
	kept(typed: string): string;
	/** The name the next version tried takes. */
	next: string;
}

/** `v2`, `exp:2/v2/r3`, `8016cab/r1`, and a page's address of one, `gbench://shop/exp:2/v2` (V6-5). */
const TYPED =
	/^((?:gbench:\/\/[^/]+\/)?(?:exp:\d+\/)?)(v\d+|[0-9a-f]{7,40})(?=\/|$)/;
const SHORT_COMMIT = 7;
/** `C:\\…`, `C:/…`, or `/…` at the start or after a space or a quote: up to the next space or quote. */
const ABSOLUTE_PATH = /((?:\b[A-Za-z]:[\\/]|(?<=^|[\s"'(])\/)[^\s"']*)/;

/** Every version that has a number in an experiment, in order: one stopped (`try --stop`) keeps its own. */
export const numberedIn = ({
	setup,
}: Pick<ExperimentRecord, "setup">): string[] => [
	...new Set([...(setup.numbered ?? []), ...setup.versions]),
];

/** The experiment as if those stopped were still in it: what they came to is read in it, never counted. */
export function withStopped(record: ExperimentRecord): ExperimentRecord {
	const { stopped, ...setup } = record.setup;
	return stopped
		? {
				...record,
				setup: {
					...setup,
					versions: numberedIn(record),
					asked: { ...setup.asked, ...stopped },
				},
			}
		: record;
}

/** The versions tried in full nowhere: an experiment that says one's name shows it by its commit. */
export const versionsUntried = (
	records: RecordsReader,
	experiments: readonly ExperimentRecord[],
): VersionRecord[] => {
	const tried = new Set(experiments.flatMap(numberedIn));
	return records.versions.list().filter(({ name }) => !tried.has(name));
};

/** The numbering of one experiment; none, the names as they are. */
export function versionNumbersOf(
	records: RecordsReader,
	experiment: ExperimentRecord | undefined,
): VersionNumbers {
	const isOriginal = (name: string) =>
		records.versions.get(name)?.original === true;
	const tried = experiment
		? numberedIn(experiment).filter((name) => !isOriginal(name))
		: [];
	const triedSomewhere = new Set(
		records.experiments.list().flatMap(numberedIn),
	);
	const lookedAt = experiment
		? [
				...new Set([
					...records.experiments.heldVersions(experiment.n),
					...records.versions
						.list()
						.map(({ name }) => name)
						.filter((name) => !triedSomewhere.has(name)),
				]),
			].filter((name) => !tried.includes(name) && !isOriginal(name))
		: [];
	const byCommit = (names: readonly string[]) =>
		names.flatMap((kept): [string, string][] => {
			const commit = records.versions.get(kept)?.commit;
			return commit ? [[kept, commit.slice(0, SHORT_COMMIT)]] : [];
		});
	const shownOf = new Map([
		...tried.map((kept, at): [string, string] => [kept, `v${at + 1}`]),
		...byCommit(lookedAt),
	]);
	const next = `v${tried.length + 1}`;
	const isAsKept = [...shownOf].every(([kept, shown]) => kept === shown);
	const keptOf = new Map(
		[...byCommit(tried), ...shownOf].map(([kept, shown]) => [shown, kept]),
	);
	const names = new RegExp(`\\b(${[...shownOf.keys()].join("|")})\\b`, "g");
	/** A name typed, or a commit by as much of it as was typed. */
	const keptAs = (typed: string): string | undefined => {
		const kept = keptOf.get(typed);
		if (kept || typed.length <= SHORT_COMMIT) return kept;
		const its = keptOf.get(typed.slice(0, SHORT_COMMIT));
		return its && records.versions.get(its)?.commit.startsWith(typed)
			? its
			: undefined;
	};
	return {
		next,
		// a path names a file as it is on disk, kept names and all (`…\logs\v13.log`): left as it is
		shown: (text) =>
			isAsKept
				? text
				: text
						.split(ABSOLUTE_PATH)
						.map((part, at) =>
							at % 2
								? part
								: part.replace(names, (kept) => shownOf.get(kept) ?? kept),
						)
						.join(""),
		kept: (typed) =>
			typed.replace(
				TYPED,
				(_whole, at: string, shown: string) => `${at}${keptAs(shown) ?? shown}`,
			),
	};
}
