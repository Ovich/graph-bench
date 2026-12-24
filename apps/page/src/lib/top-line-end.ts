// What every screen's top line has at its right end (runs-cases-waves#D21): the frame gives it, each screen draws it in
// its own line, knowing nothing of what it is.
import { createContext, type ReactNode, useContext } from "react";

const TopLineEnd = createContext<ReactNode>(null);

export const TopLineEndGiven = TopLineEnd.Provider;
export const useTopLineEnd = (): ReactNode => useContext(TopLineEnd);
