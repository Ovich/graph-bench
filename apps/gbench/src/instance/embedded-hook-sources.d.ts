// The Python hook is imported as text (`with { type: "text" }`), which Bun embeds in the compiled binary.
declare module "*.py" {
	const source: string;
	export default source;
}
