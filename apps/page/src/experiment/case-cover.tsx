// The experiment's cases as squares, one each, always at the same place, so that versions are compared at a glance: which a
// version was judged on, which the wave at work runs, which it was never tried on (runs-cases-waves#D37).
import type { CaseStand, OverviewExperiment } from "@graph-bench/contracts";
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
	/** Runs of the app being recorded, no case yet: a square more each, after them. */
	recording?: readonly { opens: string }[] | undefined;
	/** Over the list of cases: larger than in a row. */
	isLarge?: boolean;
}) {
	const { version, stands, cases = [], recording = [] } = props;
	return (
		<span
			className={props.isLarge ? "case-cover large" : "case-cover"}
			data-component="CaseCover"
			role="img"
			aria-label={[
				...ORDER.filter((stand) => stands.includes(stand)).map(
					(stand) => `${casesIn(stands, stand)} ${standWords(stand, version)}`,
				),
				...(recording.length ? [`${recording.length} being recorded`] : []),
			].join(", ")}
		>
			{stands.map((stand, at) => {
				const its = cases[at];
				const whose = its?.opens ? `“${its.opens}”` : its?.case;
				return (
					<i
						key={its?.case ?? at}
						className={CLASSES[stand]}
						title={[whose, standWords(stand, version)]
							.filter(Boolean)
							.join(" · ")}
					/>
				);
			})}
			{recording.map(({ opens }) => (
				<i
					key={`recording ${opens}`}
					className="now"
					title={`“${opens}” · being recorded`}
				/>
			))}
		</span>
	);
}
