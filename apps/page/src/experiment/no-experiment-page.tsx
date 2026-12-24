// A project with no experiment: the screen one will have, each of its places empty (runs-cases-waves#D36).
import type { CSSProperties, ReactNode } from "react";
import { NO_EXPERIMENT } from "./before-first-version";
import { useCaseChoice } from "./case-list";
import { Crumbs } from "./experiment-page";
import { NowLine } from "./now-line";
import { OriginalPanel } from "./original-panel";
import { type DrawnPanels, Panels, tracksOf } from "./panels";
import { panesAt, usePanelShares, useRoom } from "./panes";
import { VersionsPanel } from "./version-list";

const FIRST_PANES = ["versions", "version"] as const;
const nothing = () => {};

export function NoExperimentPage(props: { notice?: ReactNode }) {
	const panes = panesAt(FIRST_PANES, useRoom());
	const { shares, lineAfter } = usePanelShares(panes);
	const [original] = NO_EXPERIMENT.versions;
	const choice = useCaseChoice("original", [], []);
	const drawn: DrawnPanels = {
		versions: {
			of: "",
			draw: () => (
				<>
					<VersionsPanel
						experiment={NO_EXPERIMENT}
						shown="original"
						onPlace={nothing}
						onShown={nothing}
					/>
					{props.notice}
				</>
			),
		},
		version: {
			of: "original",
			draw: () =>
				original && (
					<OriginalPanel
						experiment={NO_EXPERIMENT}
						original={original}
						choice={choice}
						onPair={nothing}
					/>
				),
		},
		case: { of: "", draw: () => null },
	};
	return (
		<div className="xp" data-testid="overview-empty">
			<Crumbs steps={[{ name: "Experiments" }]} />
			<NowLine experiment={NO_EXPERIMENT} />
			<div
				className="xp-panels"
				style={{ "--xp-tracks": tracksOf(shares) } as CSSProperties}
			>
				<Panels {...{ open: FIRST_PANES, panes, shares, lineAfter, drawn }} />
			</div>
		</div>
	);
}
