// The types of tools/real-key.mjs, for the TypeScript packages that import it without allowJs (verifier/).
type Environment = Record<string, string | undefined>;

export declare const REAL_KEY_VARIABLES: string[];
export declare const REAL_KEY_REMOVED_LINE: string;
export declare function withoutRealKey(
	environment: Environment,
	say?: (line: string) => void,
): Environment;
export declare function removeRealKeyFromThisProcess(
	environment?: Environment,
	say?: (line: string) => void,
): void;
