// The app's frame finder is imported as text by the instance (`with { type: "text" }`), so that Bun embeds it in the binary.
declare const appFrameSource: string;
export default appFrameSource;
/** The app's frame that invoked a graph, `file:line`, as the unserved_graph line says it (T102); imported by its test. */
export declare function firstAppFrameOf(
	stack: string | undefined,
	hookFolder?: string,
): string | undefined;
