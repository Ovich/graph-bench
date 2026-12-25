// What the hook keeps of a value is imported as text by the instance (`with { type: "text" }`), so that Bun embeds it.
declare const keptValuesSource: string;
export default keptValuesSource;
/** A value as data, each dropped path told, and its kind (T137); imported by its test. */
export declare function dataOf(
	value: unknown,
	path: string,
	dropped: string[],
	around?: object[],
	kinds?: Record<string, "function" | "class instance" | "symbol" | "other">,
): unknown;
/** What a run was given, holds or gave back, its secrets out; imported by its test. */
export declare function valuesOf(
	values: unknown,
	path?: string,
	dropped?: string[],
	kinds?: undefined,
	leftOut?: string[],
): unknown;
