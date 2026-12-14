// A lab's place as the person reads and types it (call-labs#D15, D35 (8)): `lab:<name>` in the address bar, `v:<variant>`
// once a round is open. The only place the page writes or reads these text forms; the page carries a lab as its own field.
import type { LabRound } from "@graph-bench/contracts";

const LAB_PREFIX = "lab:";
const VARIANT_PREFIX = "v:";
const COMPARISON_PREFIX = "compare:";

/** `lab:<name>`. */
export const labAddressOf = (name: string): string => `${LAB_PREFIX}${name}`;

/** `v:<variant>`. */
const variantAddressOf = (variant: string): string =>
	`${VARIANT_PREFIX}${variant}`;

/** A comparison, and the pair of it that is read. */
interface ComparisonRef {
	n: number;
	pair?: number;
}

/** `compare:<n>`, or `compare:<n>/<pair>`. */
const comparisonAddressOf = ({ n, pair }: ComparisonRef): string =>
	`${COMPARISON_PREFIX}${n}${pair === undefined ? "" : `/${pair}`}`;

/** What `/` reads as a comparison; undefined for any other address. */
export function comparisonOfTyped(typed: string): ComparisonRef | undefined {
	const found = typed.match(/(?:^|\/)compare:(\d+)(?:\/(\d+))?$/);
	return (
		(found?.[1] && {
			n: Number(found[1]),
			...(found[2] ? { pair: Number(found[2]) } : {}),
		}) ||
		undefined
	);
}

/** The Experiments screen's address: the opened comparison's, or the opened round's `v:<variant>`, else the experiment's `exp:<n>` (experiments#D22), else `lab:<name>`. */
export const labScreenAddressOf = (place: {
	lab: string;
	experiment?: string;
	round?: Pick<LabRound, "variant">;
	comparison?: ComparisonRef;
}): string => {
	if (place.comparison) return comparisonAddressOf(place.comparison);
	if (place.round) return variantAddressOf(place.round.variant);
	return place.experiment ?? labAddressOf(place.lab);
};

/** What `/` reads as a lab (D35 (8)): `lab:<name>`, or `v:<variant>`, whose lab is its name without `-<n>` (D12). */
export function labOfTyped(typed: string): string | undefined {
	const bare = typed.trim().replace(/^gbench:\/\/[^/]*\//, "");
	if (bare.startsWith(LAB_PREFIX)) return bare.slice(LAB_PREFIX.length);
	if (bare.startsWith(VARIANT_PREFIX))
		return bare
			.slice(VARIANT_PREFIX.length)
			.split("/")[0]
			?.replace(/-\d+$/, "");
	return undefined;
}
