// PD42's output rules: `next:` lines runnable as printed in sh and PowerShell; `--json` prints one envelope.
export const EXIT = {
	done: 0,
	failed: 1,
	refused: 2,
	serverUnreachable: 5,
} as const;

export interface Outcome {
	kind: string;
	address: string;
	text: string;
	data: unknown;
	next: string[];
	exitCode: number;
}

export function printOutcome(outcome: Outcome, asJson: boolean): never {
	if (asJson) {
		const envelope = {
			kind: outcome.kind,
			address: outcome.address,
			data: outcome.data,
			truncated: false,
			next: outcome.next,
		};
		console.log(JSON.stringify(envelope, null, 2));
	} else {
		console.log(outcome.text);
		for (const line of outcome.next) console.log(`next: ${line}`);
	}
	process.exit(outcome.exitCode);
}
