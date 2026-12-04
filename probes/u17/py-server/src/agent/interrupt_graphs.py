"""U17's graphs: a static interrupt (interrupt_before at compile time) and, to compare, a dynamic one (interrupt())."""

from __future__ import annotations

from langgraph.graph import START, StateGraph
from langgraph.types import interrupt
from typing_extensions import TypedDict


class DraftState(TypedDict, total=False):
    topic: str
    draft: str
    verdict: str


def write_draft(state: DraftState) -> dict:
    """Write the draft."""
    return {"draft": f"a draft about {state['topic']}"}


def review_draft(state: DraftState) -> dict:
    """Review it: static graph passes, dynamic graph asks the person."""
    return {"verdict": "reviewed"}


def ask_review(state: DraftState) -> dict:
    """Ask the person for the verdict."""
    return {"verdict": interrupt({"question": "Keep this draft?", "draft": state["draft"]})}


def _builder(review) -> StateGraph:
    return StateGraph(DraftState).add_node(write_draft).add_node("review", review).add_edge(START, "write_draft").add_edge("write_draft", "review")


static_interrupt = _builder(review_draft).compile(interrupt_before=["review"])
dynamic_interrupt = _builder(ask_review).compile()
