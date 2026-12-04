// A lab's place on the page (call-labs#D15, D35 (8)): `lab:<name>` in the address bar, `v:<variant>` once a round is open.
// The page's attention carries it as a graph id, `lab:<name>`, as the bench's acts name it.

const LAB_PREFIX = "lab:";
const VARIANT_PREFIX = "v:";

/** `lab:<name>`. */
export const labAddressOf = (name: string): string => `${LAB_PREFIX}${name}`;

/** `v:<variant>`. */
export const variantAddressOf = (variant: string): string =>
	`${VARIANT_PREFIX}${variant}`;

/** The lab a page address names, `lab:` itself the Experiments screen with no lab picked; undefined for a graph. */
export function labNameOf(address: string | undefined): string | undefined {
	if (!address?.startsWith(LAB_PREFIX)) return undefined;
	return address.slice(LAB_PREFIX.length);
}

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
