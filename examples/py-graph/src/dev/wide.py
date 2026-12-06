"""wide: a graph of 25 nodes (a chain with two forks that rejoin), wide enough that its drawing overflows: zoom and minimap."""

from __future__ import annotations

import operator
from typing import Annotated, Any, Dict, List

from langgraph.graph import END, START, StateGraph
from typing_extensions import TypedDict

from .fixtures import load

STAGES: List[str] = load("wide")["stages"]
FORKS = {"sort": ["sort_a", "sort_b", "sort_c"], "check": ["check_a", "check_b", "check_c"]}


class Trail(TypedDict, total=False):
    """The stages a run passed, in the order they finished."""

    trail: Annotated[List[str], operator.add]


def stage(name: str):
    """A node that records its own name."""

    def run(state: Trail) -> Dict[str, Any]:
        return {"trail": [name]}

    run.__name__ = name
    return run


builder = StateGraph(Trail)
names = [*STAGES, *[n for branch in FORKS.values() for n in branch]]
for name in names:
    builder.add_node(name, stage(name))
builder.add_edge(START, STAGES[0])
for before, after in zip(STAGES, STAGES[1:]):
    fork = FORKS.get(before)
    for branch in fork or [after]:
        builder.add_edge(before, branch)
        if fork:
            builder.add_edge(branch, after)
builder.add_edge(STAGES[-1], END)

graph = builder.compile(name="dev_wide_py")
