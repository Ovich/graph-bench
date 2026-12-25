// A fault while one view is drawn stays in that view: the menu, the time and the other views go on.
import { Component, type ReactNode } from "react";

interface Props {
	/** Another place shown is tried anew. */
	place: string;
	children: ReactNode;
}

interface State {
	place: string;
	problem: string | undefined;
}

export class ViewBoundary extends Component<Props, State> {
	override state: State = { place: this.props.place, problem: undefined };

	static getDerivedStateFromError(error: unknown): Partial<State> {
		return { problem: error instanceof Error ? error.message : String(error) };
	}

	static getDerivedStateFromProps(props: Props, state: State): State | null {
		return props.place === state.place
			? null
			: { place: props.place, problem: undefined };
	}

	override render() {
		const { problem } = this.state;
		if (problem === undefined) return this.props.children;
		return (
			<div className="banner err" role="alert" data-testid="view-failed">
				<b>This view could not be drawn:</b> {problem}. The other views are not
				touched: open one of them, or{" "}
				<button
					type="button"
					onClick={() => this.setState({ problem: undefined })}
				>
					draw it again
				</button>
				.
			</div>
		);
	}
}
