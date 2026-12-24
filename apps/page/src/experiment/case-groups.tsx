// A version's cases in the groups they are listed in: those of the wave at work, those judged, those not judged yet, then
// those never tried, a line each (runs-cases-waves#D37).
import type { CaseStand, PairRow, UntriedCase } from "@graph-bench/contracts";
import { Explained } from "../lib/explained";
import { standWords } from "./case-cover";
import { UntriedCaseRow } from "./case-grid";
import { WAVE_TIP } from "./mark-tips";
import "./case-groups.css";

type CaseRows = readonly [name: string, rows: readonly PairRow[]];

export interface CaseGroup {
	/** None of the original's: its cases are one list (runs-cases-waves#D36). */
	stand?: CaseStand;
	byCase: CaseRows[];
}

const isAnswered = ({ toReplay, onLaterRubric, readings }: PairRow) =>
	onLaterRubric ||
	(!toReplay &&
		readings.length > 0 &&
		!readings.some(({ pending }) => pending));

/** The cases as listed, group by group, each group in the order given. Those of the wave at work stay together until it ends,
 * judged or not, so that none moves (runs-cases-waves#D43). Where the version stands on another is said by it, as in its
 * squares; its pairs, read on their own, may be older. */
export function inGroups(
	byCase: readonly CaseRows[],
	pairs: readonly PairRow[],
	inRound: readonly string[] = [],
	standsByCase?: ReadonlyMap<string, CaseStand>,
): CaseGroup[] {
	const unjudged = new Set(
		pairs.filter((row) => !isAnswered(row)).map((row) => row.case),
	);
	const standOf = ([name]: CaseRows): CaseStand => {
		if (inRound.includes(name)) return "in this wave";
		const stand = standsByCase?.get(name);
		if (stand === "judged" || stand === "not judged") return stand;
		if (stand === "replayed") return "not judged";
		return unjudged.has(name) ? "not judged" : "judged";
	};
	return (["in this wave", "judged", "not judged"] as const).flatMap(
		(stand) => {
			const its = byCase.filter((each) => standOf(each) === stand);
			return its.length ? [{ stand, byCase: its }] : [];
		},
	);
}

/** The pairs in the order they are listed: the one the keys step through. */
export const listedIn = (groups: readonly CaseGroup[]): PairRow[] =>
	groups.flatMap(({ byCase }) => byCase.flatMap(([, rows]) => rows));

const capital = (words: string) =>
	`${words.charAt(0).toUpperCase()}${words.slice(1)}`;

export const GroupBand = (props: {
	stand: CaseStand;
	version: string;
	count: number;
}) => (
	<h4 className="case-band" data-component="CaseBand" data-stand={props.stand}>
		{/* a case keeps its group until its wave ends, judged or running */}
		{props.stand === "in this wave" ? (
			<Explained says={WAVE_TIP}>{capital(props.stand)}</Explained>
		) : (
			capital(standWords(props.stand, props.version))
		)}{" "}
		· {props.count}
	</h4>
);

/** What the original has on them, as it is: replayed on all, on some, on none. */
function originalWords(untried: readonly UntriedCase[]): string {
	const has = untried.filter(({ original }) => original).length;
	if (!has) return "Recorded.";
	return has === untried.length
		? "Recorded, and replayed on the original."
		: `Recorded, and ${has} of ${untried.length} replayed on the original.`;
}

export const UntriedGroup = (props: {
	version: string;
	untried: readonly UntriedCase[];
}) => {
	const { version, untried } = props;
	const isOriginal = version === "original";
	return (
		<>
			<GroupBand stand="not tried" version={version} count={untried.length} />
			<p className="case-band-told">
				{isOriginal ? "Recorded." : originalWords(untried)} Not replayed on{" "}
				{isOriginal ? "the original" : version}, not judged.
			</p>
			{untried.map(({ case: name, recorded }) => (
				<UntriedCaseRow key={name} name={name} recorded={recorded} />
			))}
		</>
	);
};
