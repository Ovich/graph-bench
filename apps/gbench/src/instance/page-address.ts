// The addresses the page shows of an experiment, as `gbench show` reads them: a person hands their agent the one in the
// page's foot, and it means the same thing in both.
import { Experiment } from "../experiment";
import type { Records } from "../records";

const PROJECT = /^gbench:\/\/[^/]+\//;
const COMPARISON = /^(?:exp:\d+\/)?(compare:\d+(?:\/p\d+)?)$/;
const WHOLE = /^(exp:\d+)(?:\/(?:setup|calibration|wizard))?$/;
/** `exp:1/v4`, `exp:1/v4/p17`: a version's replays, before any judge. */
const REPLAYS = /^exp:(\d+)\/([^/:]+)(?:\/(p\d+))?$/;
/** `exp:1/r10/v4/2`: one replay. */
const REPLAY = /^exp:(\d+)\/([^/]+)\/([^/]+)\/(\d+)$/;

/** What `show` is asked by that address; itself, where it is none of an experiment's. */
export function shownAs(records: Records, typed: string): string {
	const bare = typed.replace(PROJECT, "");
	const [, whole] = COMPARISON.exec(bare) ?? WHOLE.exec(bare) ?? [];
	if (whole) return whole;
	// `show` reads a version in one experiment: another one's is not what the address names
	const isReadIn = (n: string | undefined, version: string) =>
		Experiment.ofVersion(records, version)?.n === Number(n);
	const [, n, version = "", pair] = REPLAYS.exec(bare) ?? [];
	if (n && isReadIn(n, version)) {
		if (!pair) return version;
		const found = Experiment.replaysOf(records, Number(n), version)?.pairs.find(
			({ id }) => id === pair,
		);
		return found
			? `${version}/${found.case}/${found.b.split("/").at(-1)}`
			: typed;
	}
	const [, of, name, tried = "", k] = REPLAY.exec(bare) ?? [];
	return of && isReadIn(of, tried) ? `${tried}/${name}/${k}` : typed;
}
