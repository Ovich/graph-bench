"""A nested graph for graph-bench's state views, run with no model key (graph-bench-state#D25).

``intake`` -> a ``refine`` subgraph compiled with its own checkpoints (``outline`` -> ``polish``)
-> ``finish``. Its state holds a list of objects keyed by ``id`` (appended), an object rewritten
whole, a string and an enum, and always matches its declared shape.
"""

from __future__ import annotations

import operator
from typing import Annotated, Any, Dict, List, Literal

from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, Field
from typing_extensions import TypedDict

Stage = Literal["new", "refining", "done"]


class Requirement(TypedDict):
    """One requirement, keyed by its id."""

    id: str
    text: str


class Document(TypedDict):
    """The document, rewritten whole by each writer."""

    title: str
    version: int


class NestedInput(BaseModel):
    """What a nested run starts from."""

    topic: str = Field(default="graph-bench", description="What the document is about")


class NestedState(TypedDict, total=False):
    """The run's state."""

    topic: str
    stage: Stage
    requirements: Annotated[List[Requirement], operator.add]
    document: Document


def outline(state: NestedState) -> Dict[str, Any]:
    """Add two requirements and the first version of the document."""
    return {
        "requirements": [{"id": "r1", "text": f"Explain {state['topic']}"}, {"id": "r2", "text": "Keep it short"}],
        "document": {"title": f"About {state['topic']}", "version": 1},
    }


def polish(state: NestedState) -> Dict[str, Any]:
    """Add one requirement and rewrite the document."""
    return {
        "requirements": [{"id": "r3", "text": "Cite the source"}],
        "document": {"title": f"About {state['topic']}, polished", "version": state["document"]["version"] + 1},
    }


refine = (
    StateGraph(NestedState)
    .add_node("outline", outline)
    .add_node("polish", polish)
    .add_edge(START, "outline")
    .add_edge("outline", "polish")
    .add_edge("polish", END)
    .compile(checkpointer=True)
)


def intake(state: NestedState) -> Dict[str, Any]:
    """Take the topic in."""
    return {"topic": state.get("topic") or "graph-bench", "stage": "refining"}


def finish(state: NestedState) -> Dict[str, Any]:
    """Mark the document done."""
    return {"stage": "done"}


graph = (
    StateGraph(NestedState, input_schema=NestedInput)
    .add_node("intake", intake)
    .add_node("refine", refine)
    .add_node("finish", finish)
    .add_edge(START, "intake")
    .add_edge("intake", "refine")
    .add_edge("refine", "finish")
    .add_edge("finish", END)
    .compile(name="nested_py")
)
