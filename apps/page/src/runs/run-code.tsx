import type { RunCode } from "@graph-bench/contracts";

/** The branch and commit a run ran, its checkout on hover. */
export function CodeOf({ code }: { code?: RunCode }) {
	const [, branch, commit = ""] =
		/^(.*?)(@?[0-9a-f]{7}\+?)?$/.exec(code?.at ?? "") ?? [];
	return (
		<span className="rrcode" title={code && `${code.at} · ${code.checkout}`}>
			<span>{branch}</span>
			{commit}
		</span>
	);
}
