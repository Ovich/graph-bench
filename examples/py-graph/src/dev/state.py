"""state: varied channels over steps: keyed objects, a long text, an object whose keys change, a scalar, an internal one."""

from __future__ import annotations

from typing import Annotated, Any, Dict, List

from langgraph.graph import END, START, StateGraph
from typing_extensions import TypedDict

from .fixtures import load

FIXTURE = load("state")
LAST_PASS = 3


def by_id(held: List[Dict[str, Any]], added: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Keep the list in order; an object with a held id replaces it, a new id is appended."""
    merged = {item["id"]: item for item in held}
    merged.update({item["id"]: item for item in added})
    return list(merged.values())


class Public(TypedDict, total=False):
    """What the run takes and gives back."""

    tasks: Annotated[List[Dict[str, Any]], by_id]
    draft: str
    profile: Dict[str, Any]
    count: int


class Whole(Public):
    """The graph's channels: the public ones and ``scratch``, which no input or output names."""

    scratch: str


def seed(state: Whole) -> Dict[str, Any]:
    """Start the channels from the fixture."""
    return {"tasks": FIXTURE["tasks"], "profile": FIXTURE["profile"], "draft": FIXTURE["draft"][0], "count": 1, "scratch": "pass 1"}


def advance(state: Whole) -> Dict[str, Any]:
    """One pass: finish a task, add its sentence, change the profile's keys, count, note the pass."""
    n = state["count"]
    done = {**state["tasks"][n - 1], "status": "done"}
    return {
        "tasks": [done],
        "draft": f"{state['draft']} {FIXTURE['draft'][n]}",
        "profile": {**state["profile"], **(FIXTURE["profile_edits"][n - 1] if n <= len(FIXTURE["profile_edits"]) else {})},
        "count": n + 1,
        "scratch": f"pass {n + 1}",
    }


def polish(state: Whole) -> Dict[str, Any]:
    """Edit one sentence of the long text, leaving the rest."""
    return {"draft": state["draft"].replace(FIXTURE["draft"][3], FIXTURE["draft_edit"])}


graph = (
    StateGraph(Whole, input_schema=Public, output_schema=Public)
    .add_node(seed)
    .add_node(advance)
    .add_node(polish)
    .add_edge(START, "seed")
    .add_edge("seed", "advance")
    .add_conditional_edges("advance", lambda s: "polish" if s["count"] > LAST_PASS else "advance", ["advance", "polish"])
    .add_edge("polish", END)
    .compile(name="dev_state_py")
)
