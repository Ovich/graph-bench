import { dollarsText } from "@graph-bench/contracts";

// Dollars as every verb prints them (cost-cache#D18, #D34): below $1 three significant digits (`$0.0123`), from $1
// two decimals (`$12.30`), zero `$0.00`.
export const moneyText = dollarsText;
