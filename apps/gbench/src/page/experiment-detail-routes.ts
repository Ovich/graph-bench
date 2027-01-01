// An experiment opened further (page-apart#D1): a version and its pairs, its final check, its changes, a comparison and its
// pairs, and the calibration, each in the experiment's own numbering. A label given is the machinery's: that address's POST.
import type { RecordsReader } from "../records/reader";
import type { AskedOf } from "./answered-here";
import type { PageAnswers } from "./answers";
import {
	calibrationResponse,
	comparisonDetailResponse,
	pairDetailResponse,
	replayPairResponse,
	versionDiffResponse,
	versionReplaysResponse,
} from "./experiment-detail";

type Asked = Bun.BunRequest<string>["params"];

export function experimentDetailRoutes(
	{ records, forPage, ownNumbers }: PageAnswers,
	{ handOn }: Pick<AskedOf, "handOn">,
) {
	/** Of a version named in the address, as the experiment keeps it. */
	const ofVersion = (
		answer: (
			records: RecordsReader,
			version: string,
			asked: Asked,
		) => Response | Promise<Response>,
	) =>
		forPage(({ params }: Bun.BunRequest<string>) =>
			ownNumbers(params.n, (kept, its) =>
				answer(its, kept(params.version), params),
			),
		);
	const ofComparison = (
		answer: (
			records: RecordsReader,
			asked: Asked,
		) => Response | Promise<Response>,
	) =>
		forPage(({ params }: Bun.BunRequest<string>) =>
			ownNumbers(
				records.comparisons.get(Number(params.n))?.setup.experiment,
				(_, its) => answer(its, params),
			),
		);
	return {
		// a version before any judge was asked: its replays beside the original's
		"/api/experiments/:n/versions/:version": ofVersion((its, version, { n }) =>
			versionReplaysResponse(its, n, version),
		),
		"/api/experiments/:n/versions/:version/pairs/:pair": ofVersion(
			(its, version, { n, pair }) => replayPairResponse(its, n, version, pair),
		),
		// its final check, before its judges are asked
		"/api/experiments/:n/versions/:version/confirmation": ofVersion(
			(its, version, { n }) => versionReplaysResponse(its, n, version, true),
		),
		"/api/experiments/:n/versions/:version/confirmation/pairs/:pair": ofVersion(
			(its, version, { n, pair }) =>
				replayPairResponse(its, n, version, pair, true),
		),
		"/api/experiments/:n/versions/:version/diff": ofVersion(
			(its, version, { n }) => versionDiffResponse(its, n, version),
		),
		"/api/experiments/:n/calibration": {
			GET: forPage(({ params }: Bun.BunRequest<string>) =>
				ownNumbers(params.n, (_, its) => calibrationResponse(its, params.n)),
			),
			POST: handOn,
		},
		"/api/comparisons/:n": ofComparison((its, { n }) =>
			comparisonDetailResponse(its, n),
		),
		"/api/comparisons/:n/pairs/:pair": ofComparison((its, { n, pair }) =>
			pairDetailResponse(its, n, pair),
		),
	};
}
