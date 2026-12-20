// A lab's place as the person reads and types it (call-labs#D15, D35 (8)): `lab:<name>` in the address bar. The only
// place the page writes or reads this text form; the page carries a lab as its own field.

const LAB_PREFIX = "lab:";
const VARIANT_PREFIX = "v:";

/** The Experiments screen's address with no lab named (node-replay#D8: empty while experiments are rebuilt). */
export const EXPERIMENTS_ADDRESS = "experiments";

/** `lab:<name>`. */
export const labAddressOf = (name: string): string => `${LAB_PREFIX}${name}`;

/** The Experiments screen's address: `lab:<name>` for the lab it was opened at, else `experiments`. */
export const labScreenAddressOf = (place: { lab: string }): string =>
	place.lab ? labAddressOf(place.lab) : EXPERIMENTS_ADDRESS;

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
