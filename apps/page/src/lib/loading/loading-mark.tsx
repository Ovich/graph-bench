/** A tiny graph, start to end over two branches: a light steps node to node, the way a run steps through a graph. */
export const LoadingMark = () => (
	<svg
		data-component="LoadingMark"
		viewBox="0 0 96 40"
		aria-hidden="true"
		focusable="false"
	>
		<path
			className="loading-edge"
			d="M8 20H32M32 20L60 9M32 20L60 31M60 9L88 20M60 31L88 20"
		/>
		<circle
			className="loading-node loading-end loading-start"
			cx="8"
			cy="20"
			r="3.5"
		/>
		<rect
			className="loading-node loading-node-first"
			x="25"
			y="15.5"
			width="14"
			height="9"
			rx="2.5"
		/>
		<rect
			className="loading-node loading-node-top"
			x="53"
			y="4.5"
			width="14"
			height="9"
			rx="2.5"
		/>
		<rect
			className="loading-node loading-node-bottom"
			x="53"
			y="26.5"
			width="14"
			height="9"
			rx="2.5"
		/>
		<circle
			className="loading-node loading-end loading-finish"
			cx="88"
			cy="20"
			r="3.5"
		/>
		<g className="loading-light">
			<circle className="loading-glow" r="5.5" />
			<circle r="2.4" />
		</g>
	</svg>
);
