// A key or variable a graph's server looked for and did not find, read from its error's words (V1-51): whether a line
// says so, and the variable it lacked. Shared by what a failed run says and by doctor.

/** A key or variable the graph looked for and did not find, in a JS or Python server's words. */
const MISSING_SETTING =
	/(?:api[_ -]?key|token|credential|secret|environment variable)\S*[^\n]*?\b(?:not found|missing|not set|is required|is empty|undefined)\b|\b(?:missing|no)\s+(?:\S+\s+)?(?:api[_ -]?key|credentials?|environment variable)\b|KeyError: ['"][A-Z][A-Z0-9_]*['"]/i;
/** A variable named in the error: `KeyError: 'X'`, or an upper-case name ending as a key, token or secret does. */
const NAMED_VARIABLE =
	/KeyError: ['"]([A-Z][A-Z0-9_]*)['"]|\b([A-Z][A-Z0-9]*_[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|URL))\b/;
/** A provider's key said in words, `Anthropic API key not found`: its usual variable, `ANTHROPIC_API_KEY`. */
const PROVIDER_KEY = /\b([A-Za-z]+) API key\b/;

/** Whether the line says a key or variable was not found. */
export const isMissingSetting = (line: string): boolean =>
	MISSING_SETTING.test(line);

/** The variable a missing-setting line names, or its provider's usual key; else words for it. */
export function missingVariableOf(line: string): string {
	const named = NAMED_VARIABLE.exec(line);
	if (named) return (named[1] ?? named[2]) as string;
	const provider = PROVIDER_KEY.exec(line)?.[1];
	return provider ? `${provider.toUpperCase()}_API_KEY` : "the key it lacked";
}
