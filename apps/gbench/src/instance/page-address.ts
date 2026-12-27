// The addresses the page shows of an experiment, as `gbench show` reads them: a person hands their agent the one in the
// page's foot, and it means the same thing in both.
import { Experiment } from "../experiment";
import type { Records } from "../records";

const PROJECT = /^gbench:\/\/[^/]+\//;
const COMPARISON = /^(?:exp:\d+\/)?(compare:\d+(?:\/.*)?)$/;
const WHOLE = /^(exp:\d+)(?:\/(?:setup|calibration))?$/;
/** `exp:1/v4`, `exp:1/v4/p17`: a version's replays, before any judge; `exp:1/v4/confirmation`, those of its final check. */
const REPLAYS = /^exp:(\d+)\/([^/:]+)(\/confirmation)?(?:\/(p\d+))?$/;
/** `exp:1/original/r10`: a case by its name, which `show` reads as it is (F21). */
const CASE = /^exp:\d+\/[^/:]+\/[^/:]+$/;
/** `exp:1/r10/v4/2`: one replay. */
const REPLAY = /^exp:(\d+)\/([^/]+)\/([^/]+)\/(\d+)$/;

/** `gbench://shop/exp:1/r10/v4/2`: a replay by its kept id, as the page's foot shows it. */
const KEPT_REPLAY =
	/^((?:gbench:\/\/[^/]+\/)?exp:(\d+)\/)([^/]+)\/([^/]+)\/(\d+)$/;

/**
 * V8-3: a replay typed by its kept id, `exp:<n>/<case>/<version>/<k>`, in the order `show` reads it,
 * `exp:<n>/<version>/<case>/<k>`, before its version is read in the experiment's own numbering; any other word as typed.
 */
export function replayInShowOrder(records: Records, typed: string): string {
	const [, before = "", n, name = "", version = "", k] =
		KEPT_REPLAY.exec(typed) ?? [];
	const isCase = (word: string) =>
		n !== undefined && Experiment.casesUsed(records, Number(n)).includes(word);
	return isCase(name) && !isCase(version)
		? `${before}${version}/${name}/${k}`
		: typed;
}

/** What `show` is asked by that address; itself, where it is none of an experiment's. */
export function shownAs(records: Records, typed: string): string {
	const bare = typed.replace(PROJECT, "");
	const [, whole] = COMPARISON.exec(bare) ?? WHOLE.exec(bare) ?? [];
	if (whole) return whole;
	// `show` reads a version in one experiment: another one's is not what the address names
	const isReadIn = (n: string | undefined, version: string) =>
		Experiment.ofVersion(records, version)?.n === Number(n);
	const [, n, version = "", confirming, pair] = REPLAYS.exec(bare) ?? [];
	if (n && isReadIn(n, version)) {
		if (!pair) return version;
		const found = Experiment.replaysOf(
			records,
			Number(n),
			version,
			confirming !== undefined,
		)?.pairs.find(({ id }) => id === pair);
		return found?.b
			? `${version}/${found.case}/${found.b.split("/").at(-1)}`
			: typed;
	}
	if (CASE.test(bare)) return bare;
	const [, of, name, tried = "", k] = REPLAY.exec(bare) ?? [];
	return of && isReadIn(of, tried) ? `${tried}/${name}/${k}` : typed;
}
