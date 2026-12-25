// The experiment's cases as squares, one each, always at the same place, so that versions are compared at a glance: which a
// version was judged on, which the wave at work runs, which it was never tried on (runs-cases-waves#D37),
// which have no run yet.
import type { CaseStand, OverviewExperiment } from "@graph-bench/contracts";
import { NO_RUN, shownByCase } from "./listed-cases";
import "./case-cover.css";

/** A version's standing on every case, as the overview gives it. */
export type Stands = readonly CaseStand[];

/** Asked of a version and not judged, its replays in or not. */
export const casesUnjudged = (stands: Stands): number =>
	casesIn(stands, "replayed") + casesIn(stands, "not judged");

export const casesIn = (stands: Stands, stand: CaseStand): number =>
	stands.filter((each) => each === stand).length;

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
};
const ORDER: CaseStand[] = [
	"judged",
	"in this wave",
	"replayed",
	"not judged",
	"not tried",
];

export function CaseCover(props: {
	version: string;
	stands: Stands;
	cases: OverviewExperiment["everyCase"];
	/** Over the list of cases: larger than in a row. */
	isLarge?: boolean;
}) {
	const { version, stands, cases } = props;
	const isOpen = (at: number) => cases[at] !== undefined && !cases[at].run;
	const withRun = stands.filter((_, at) => !isOpen(at));
	const noRun = stands.length - withRun.length;
	return (
		<span
			className={props.isLarge ? "case-cover large" : "case-cover"}
			data-component="CaseCover"
			role="img"
			aria-label={[
				...ORDER.filter((stand) => withRun.includes(stand)).map(
					(stand) => `${casesIn(withRun, stand)} ${standWords(stand, version)}`,
				),
				...(noRun ? [`${noRun} with ${NO_RUN}`] : []),
			].join(", ")}
		>
			{stands.map((stand, at) => {
				const its = cases[at];
				const whose = its && [its.case, shownByCase(its)];
				return (
					<i
						key={its?.case ?? at}
						className={isOpen(at) ? "no-run" : CLASSES[stand]}
						title={[
							...(whose ?? []),
							isOpen(at) ? NO_RUN : standWords(stand, version),
						]
							.filter(Boolean)
							.join(" · ")}
					/>
				);
			})}
		</span>
	);
}
