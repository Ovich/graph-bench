// The hook is imported as text by the instance (`with { type: "text" }`), so that Bun embeds it in the binary.
declare const hookSource: string;
export default hookSource;
/** The hook's `store.seed` resolver, imported as a module by its twin's test (src/cases/seed-placeholders.test.ts). */
export declare function seedNamespaceOf(
	declared: readonly string[],
	invocation: { input: unknown; configurable?: unknown },
): { namespace: string[] } | { missing: string };
