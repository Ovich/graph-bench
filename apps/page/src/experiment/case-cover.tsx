// The experiment's cases as squares, one each, always at the same place, so that versions are compared at a glance: which a
// version was judged on, which the wave at work runs, which it was never tried on (runs-cases-waves#D37),
// which have no run yet.
import type {
	CaseStand,
	OverviewExperiment,
	OverviewVersion,
} from "@graph-bench/contracts";
import type { CSSProperties } from "react";
import { countOf } from "../lib/amount-words";
import { NO_RUN, shownByCase } from "./listed-cases";
import "./case-cover.css";

/** A version's standing on every case, as the overview gives it. */
export type Stands = readonly CaseStand[];

/** Asked of a version and not judged, its replays in or not. */
export const casesUnjudged = (stands: Stands): number =>
	casesIn(stands, "replayed") + casesIn(stands, "not judged");

export const casesIn = (stands: Stands, stand: CaseStand): number =>
	stands.filter((each) => each === stand).length;

/** `10 replayed`, `4 judged`: how far a version is on the cases asked of it, each replayed, then judged; none while none of
 * them is in work. Of how many, the squares show. */
export function inWorkWords(
	stands: Stands,
): { replayed: string; judged: string; isReplaying: boolean } | undefined {
	const running = casesIn(stands, "in this wave");
	const waiting = casesIn(stands, "replayed");
	if (!running && !waiting) return undefined;
	const judged = casesIn(stands, "judged");
	return {
		replayed: `${judged + waiting} replayed`,
		judged: `${judged} judged`,
		isReplaying: running > 0,
	};
}

const nameOf = (version: string) =>
	version === "original" ? "the original" : version;

/** `not tried by v1`: a stand as it is said of a version; one of the wave at work with replays to come runs. */
export function standWords(stand: CaseStand, version: string): string {
	if (stand === "not tried") return `not tried by ${nameOf(version)}`;
	if (stand === "replayed") return "replayed, not judged";
	return stand === "in this wave" ? "running" : stand;
}

const CLASSES: Record<CaseStand, string> = {
	judged: "done",
	"in this wave": "now",
	replayed: "replayed",
	"not judged": "left",
	"not tried": "open",
	"in another comparison": "done elsewhere",
};
const ORDER: CaseStand[] = [
	"judged",
	"in this wave",
	"replayed",
	"not judged",
	"not tried",
	"in another comparison",
];

/** `8 judged, 4 not tried by v2`. */
export const standsWords = (stands: Stands, version: string): string =>
	ORDER.filter((stand) => stands.includes(stand))
		.map((stand) => `${casesIn(stands, stand)} ${standWords(stand, version)}`)
		.join(", ");

export function CaseCover(props: {
	version: string;
	stands: Stands;
	cases: OverviewExperiment["everyCase"];
	/** By the same places, the replays in of those asked, while they come. */
	replaysIn?: OverviewVersion["replaysIn"];
	/** No line is at work on it: what is replayed and not judged waits, it is not being judged. */
	isAtRest?: boolean;
	/** Over the list of cases: larger than in a row. */
	isLarge?: boolean;
}) {
	const { version, stands, cases } = props;
	const isOpen = (at: number) => cases[at] !== undefined && !cases[at].run;
	const withRun = stands.filter((_, at) => !isOpen(at));
	const noRun = stands.length - withRun.length;
	return (
		<span
			className={[
				"case-cover",
				props.isLarge && "large",
				props.isAtRest && "at-rest",
			]
				.filter(Boolean)
				.join(" ")}
			data-component="CaseCover"
			role="img"
			aria-label={[
				...(withRun.length ? [standsWords(withRun, version)] : []),
				...(noRun ? [`${noRun} with ${NO_RUN}`] : []),
			].join(", ")}
		>
			{stands.map((stand, at) => {
				const its = cases[at];
				const whose = its && [its.case, shownByCase(its)];
				// one that runs fills as its replays come in
				const replays =
					stand === "in this wave" ? props.replaysIn?.[at] : undefined;
				return (
					<i
						key={its?.case ?? at}
						className={isOpen(at) ? "no-run" : CLASSES[stand]}
						style={
							replays &&
							({
								"--in": `${Math.round((100 * replays.in) / replays.of)}%`,
							} as CSSProperties)
						}
						title={[
							...(whose ?? []),
							isOpen(at) ? NO_RUN : standWords(stand, version),
							replays && `${replays.in} of ${countOf(replays.of, "replay")} in`,
						]
							.filter(Boolean)
							.join(" · ")}
					/>
				);
			})}
		</span>
	);
}
