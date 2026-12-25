/** The hook's text, embedded in the binary. */
declare const source: string;
export default source;
export declare function stepsOf(
	write: (line: object) => number,
	langgraph: string | undefined,
	failed: (error: unknown) => void,
): { follow(loop: object): void; ended(): void };
