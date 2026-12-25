// The store hook as versions' tests give it: no file loaded (the stand-in server is Bun's), its `NODE_OPTIONS` the env
// file's with a marker added, so a test reads what the server was started with.
import type { VersionHook } from "..";

export const STAND_IN_HOOK: VersionHook = {
	nodeFile: "stand-in/capture.mjs",
	nodeOptionsFor: (envText, _loadersFrom) =>
		[/^NODE_OPTIONS=(.*)$/m.exec(envText ?? "")?.[1], "--import stand-in"]
			.filter(Boolean)
			.join(" "),
	refusalIn: () => undefined,
};
