// The hook is imported as text by the instance (`with { type: "text" }`), so that Bun embeds it in the binary.
declare const hookSource: string;
export default hookSource;
/** The hook's `store.seed` resolver, imported as a module by its twin's test (src/capture/seed-placeholders.test.ts). */
export declare function seedNamespaceOf(
	declared: readonly string[],
	invocation: { input: unknown; configurable?: unknown },
): { namespace: string[] } | { missing: string };
/** The dataVersion of the checkout a folder is in, as the hook stamps it (T97b); imported by its test. */
export declare function checkoutDataVersionOf(
	folder: string,
): string | undefined;
/** The configurable an invoke line records, imported by its test (T94b); each secret-shaped path told to `leftOut` (T113). */
export declare function configurableOf(
	configurable: Record<string, unknown> | undefined,
	dropped: string[],
	leftOut?: string[],
): Record<string, unknown>;
/** The invoke's own recursion limit (T139), imported by its test; none when it gave none. */
export declare function recursionLimitOf(
	options: { recursionLimit?: unknown; recursion_limit?: unknown } | undefined,
): number | undefined;
/** A declared prefix's items, at most 2,000, one past read to say the cut (T113); imported by its test. */
export declare function itemsUnder(
	store: {
		search(
			namespace: string[],
			options: { limit: number; offset: number },
		): Promise<unknown[]>;
	},
	namespace: string[],
): Promise<{ items: unknown[]; cut: boolean }>;
