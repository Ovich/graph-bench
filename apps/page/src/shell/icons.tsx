// The frame's icons, the views prototype's own set: one stroke, 16 px.
import type { ReactNode } from "react";
import type { PageTool } from "./page-tools";

function Icon(props: { children: ReactNode }) {
	return (
		<svg
			className="ic"
			viewBox="0 0 16 16"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.4"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			{props.children}
		</svg>
	);
}

/** The Runs page: runs one after another in time. */
export const RunsIcon = () => (
	<Icon>
		<path d="M2.5 4h6M4.5 8h9M7.5 12h6" />
	</Icon>
);

export const TOOL_ICONS: Record<PageTool, ReactNode> = {
	client: (
		<Icon>
			<path d="M2 8h12M5 5 2 8l3 3M11 5l3 3-3 3" />
		</Icon>
	),
	state: (
		<Icon>
			<path d="M8 2 2 5l6 3 6-3-6-3Z" />
			<path d="m2 8 6 3 6-3" />
			<path d="m2 11 6 3 6-3" />
		</Icon>
	),
	calls: (
		<Icon>
			<path d="M2.5 5.5h9M9 3l2.5 2.5L9 8M13.5 10.5h-9M7 8l-2.5 2.5L7 13" />
		</Icon>
	),
	graph: (
		<Icon>
			<circle cx="4" cy="4" r="1.75" />
			<circle cx="12" cy="4" r="1.75" />
			<circle cx="8" cy="12" r="1.75" />
			<path d="M5 5.6 7.1 10.4M11 5.6 8.9 10.4" />
		</Icon>
	),
	cost: (
		<Icon>
			<circle cx="8" cy="8" r="5.75" />
			<path d="M8 4.75v6.5M9.9 6.1H7.3a1.15 1.15 0 0 0 0 2.3h1.4a1.15 1.15 0 0 1 0 2.3H6.1" />
		</Icon>
	),
	cache: (
		<Icon>
			<ellipse cx="8" cy="4.25" rx="5" ry="1.9" />
			<path d="M3 4.25v7.5c0 1.05 2.24 1.9 5 1.9s5-.85 5-1.9v-7.5M3 8c0 1.05 2.24 1.9 5 1.9s5-.85 5-1.9" />
		</Icon>
	),
	store: (
		<Icon>
			<rect x="2.25" y="2.75" width="11.5" height="3.5" rx="1" />
			<path d="M3.25 6.25v6a1 1 0 0 0 1 1h7.5a1 1 0 0 0 1-1v-6M6.5 9h3" />
		</Icon>
	),
};

export const ExperimentsIcon = () => (
	<Icon>
		<path d="M6 2h4M6.75 2v4.4L3.2 12.6A1 1 0 0 0 4.07 14.1h7.86a1 1 0 0 0 .87-1.5L9.25 6.4V2M4.7 10.25h6.6" />
	</Icon>
);

/** The call labs: a scratch pad, a page with a pencil. */
export const CallLabsIcon = () => (
	<Icon>
		<path d="M9.5 2.5h-6v11h9V8" />
		<path d="m8 9.5 5.25-5.25a1.06 1.06 0 0 0-1.5-1.5L6.5 8 6 10Z" />
	</Icon>
);

/** What agents say of graph-bench: a page that speaks. */
export const FeedbackIcon = () => (
	<Icon>
		<path d="M13.5 3h-11v8h3v2.5L8.5 11h5Z" />
		<path d="M5 5.75h6M5 8.25h4" />
	</Icon>
);

export const ProjectsIcon = () => (
	<Icon>
		<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
		<rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
		<rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
		<rect x="9" y="9" width="4.5" height="4.5" rx="1" />
	</Icon>
);
