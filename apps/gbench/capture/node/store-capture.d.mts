// The hook is imported as text by the instance (`with { type: "text" }`), so that Bun embeds it in the binary.
declare const hookSource: string;
export default hookSource;
/** The hook's `store.seed` resolver, imported as a module by its twin's test (src/cases/seed-placeholders.test.ts). */
export declare function seedNamespaceOf(
	declared: readonly string[],
	invocation: { input: unknown; configurable?: unknown },
): { namespace: string[] } | { missing: string };
/** The app's frame that invoked a graph, `file:line`, as the unserved_graph line says it (T102); imported by its test. */
export declare function firstAppFrameOf(
	stack: string | undefined,
	hookFolder?: string,
): string | undefined;
/** The dataVersion of the checkout a folder is in, as the hook stamps it (T97b); imported by its test. */
export declare function checkoutDataVersionOf(
	folder: string,
): string | undefined;
/** The configurable an invoke line records, imported by its test (T94b). */
export declare function configurableOf(
	configurable: Record<string, unknown> | undefined,
	dropped: string[],
): Record<string, unknown>;
