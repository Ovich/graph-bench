"""A review flow for graph-bench to run with no model key (graph-bench-see-graph#D29).

``draft`` (sleeps ``delay_s``) -> ``approve`` (asks, through ``interrupt()``, whether to
publish) -> a ``publish`` subgraph that fans out with ``Send`` to ``post`` once per item of
``posts`` -> ``done``. The input schema is a Pydantic model with defaults, so the Agent
Server's ``/schemas`` can build an example input.
"""

from __future__ import annotations

import asyncio
import operator
from typing import Annotated, Any, Dict, List, Optional

from langgraph.graph import END, START, StateGraph
from langgraph.types import Send, interrupt
from pydantic import BaseModel, Field
from typing_extensions import TypedDict


class ReviewInput(BaseModel):
    """What a review starts from."""

    topic: str = Field(default="graph-bench", description="What the draft is about")
    posts: int = Field(default=2, ge=0, description="How many posts to publish")
    delay_s: float = Field(default=0, ge=0, description="Seconds the draft takes")


class ReviewState(TypedDict, total=False):
    """The review as it goes."""

    topic: str
    posts: int
    delay_s: float
    draft_text: str
    approved: bool
    published: Annotated[List[str], operator.add]


class PublishState(TypedDict, total=False):
    """The publish subgraph's state, shared with the review by its keys."""

    topic: str
    posts: int
    published: Annotated[List[str], operator.add]


class PostTask(TypedDict):
    """One post to publish, sent by the fan-out."""

    topic: str
    item: int


def post(task: PostTask) -> Dict[str, Any]:
    """Publish one post."""
    return {"published": [f"{task['topic']} #{task['item'] + 1}"]}


def fan_out(state: PublishState) -> List[Send]:
    """Send one ``post`` per item of ``posts``."""
    return [Send("post", {"topic": state["topic"], "item": item}) for item in range(state["posts"])]


publish = (
    StateGraph(PublishState)
    .add_node("post", post)
    .add_conditional_edges(START, fan_out, ["post"])
    .add_edge("post", END)
    .compile()
)


async def draft(state: ReviewState) -> Dict[str, Any]:
    """Write the draft, taking ``delay_s`` seconds; the input's defaults fill what was not given."""
    given = ReviewInput.model_validate({key: state[key] for key in ReviewInput.model_fields if key in state})
    await asyncio.sleep(given.delay_s)
    return {**given.model_dump(), "draft_text": f"A draft about {given.topic}"}


def approve(state: ReviewState) -> Dict[str, Any]:
    """Ask whether to publish; only ``yes`` publishes."""
    answer = interrupt({"question": "Publish this draft?", "answer_with": "yes or no"})
    return {"approved": str(answer).strip().lower() == "yes"}


def after_approval(state: ReviewState) -> str:
    """Publish when approved, else end."""
    return "publish" if state.get("approved") else "done"


def done(state: ReviewState) -> Dict[str, Any]:
    """End the review."""
    return {}


graph = (
    StateGraph(ReviewState, input_schema=ReviewInput)
    .add_node("draft", draft)
    .add_node("approve", approve)
    .add_node("publish", publish)
    .add_node("done", done)
    .add_edge(START, "draft")
    .add_edge("draft", "approve")
    .add_conditional_edges("approve", after_approval, ["publish", "done"])
    .add_edge("publish", "done")
    .add_edge("done", END)
    .compile(name="review_py")
)
