// The store hook as versions' tests give it: no file loaded (the stand-in server is Bun's), its `NODE_OPTIONS` the env
// file's, its loaders found as the real hook finds them, with a marker added, so a test reads what the server was started with.

import { withLoadersFrom } from "../../capture/node-options";
import type { VersionHook } from "..";

export const STAND_IN_HOOK: VersionHook = {
	nodeFile: "stand-in/capture.mjs",
	nodeOptionsFor: (envText, loadersFrom) =>
		[
			withLoadersFrom(
				/^NODE_OPTIONS=(.*)$/m.exec(envText ?? "")?.[1] ?? "",
				loadersFrom,
			),
			"--import stand-in",
		]
			.filter(Boolean)
			.join(" "),
	refusalIn: () => undefined,
};
