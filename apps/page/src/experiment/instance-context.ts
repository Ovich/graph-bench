// The instance's state as the Experiments screen's parts read it (node-replay T10): the project's spend against its cap
// for the mandate menu, each version's server for the wizard's cards. The frame provides it; a part mounted anywhere in
// the screen reads it without it being passed down.
import type { InstanceState } from "@graph-bench/contracts";
import { createContext, useContext } from "react";

export const ExperimentsInstance = createContext<InstanceState | null>(null);

export const useExperimentsInstance = (): InstanceState | null =>
	useContext(ExperimentsInstance);
