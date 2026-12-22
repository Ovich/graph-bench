// What the hook keeps of a value is imported as text by the instance (`with { type: "text" }`), so that Bun embeds it.
declare const keptValuesSource: string;
export default keptValuesSource;
/** A value as data, each dropped path told, and its kind (T137); imported by its test. */
export declare function dataOf(
	value: unknown,
	path: string,
	dropped: string[],
	seen?: WeakSet<object>,
	kinds?: Record<string, "function" | "class instance" | "symbol" | "other">,
): unknown;
