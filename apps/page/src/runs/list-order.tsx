// Two buttons, one pressed: the order a view lists its rows in.
import "./list-order.css";

export function ListOrder<Order extends string>(props: {
	orders: { order: Order; words: string; title: string }[];
	order: Order;
	onOrder: (order: Order) => void;
}) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: two buttons, one pressed: the list's order
		<span
			className="list-order"
			role="group"
			aria-label="the list's order"
			data-testid="list-order"
			data-component="list-order"
		>
			{props.orders.map(({ order, words, title }) => (
				<button
					type="button"
					key={order}
					aria-pressed={props.order === order}
					title={title}
					onClick={() => props.onOrder(order)}
				>
					{words}
				</button>
			))}
		</span>
	);
}
