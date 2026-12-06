"""steps: plan -> do x3 (a parallel fan-out) -> review (a subgraph handed the findings list, giving one item back) -> write."""

from __future__ import annotations

import operator
from typing import Annotated, Any, Dict, List

from langchain_anthropic import ChatAnthropic
from langchain_core.runnables import RunnableConfig
from langgraph.graph import END, START, StateGraph
from langgraph.types import Send
from typing_extensions import TypedDict

from .fixtures import load

FIXTURE = load("steps")


class Steps(TypedDict, total=False):
    """The run's channels; ``fail`` makes the task named in the fixture raise."""

    goal: str
    fail: bool
    tasks: List[str]
    findings: Annotated[List[str], operator.add]
    summary: str


class Review(TypedDict):
    """The subgraph's state: the findings it is handed, and the list it hands back."""

    items: List[str]


def plan(state: Steps) -> Dict[str, Any]:
    """Split the goal into the fixture's tasks."""
    return {"tasks": FIXTURE["tasks"]}


def do(task: Dict[str, Any]) -> Dict[str, Any]:
    """Do one task; with ``fail`` the failing task raises."""
    if task["fail"] and task["task"] == FIXTURE["failing_task"]:
        raise RuntimeError(f"cannot {task['task']}: the second note has no date")
    return {"findings": [f"done: {task['task']}"]}


review_graph = (
    StateGraph(Review)
    .add_node("check", lambda s: {"items": [*s["items"], f"reviewed {len(s['items'])} findings"]})
    .add_edge(START, "check")
    .add_edge("check", END)
    .compile(name="review")
)


async def review(state: Steps) -> Dict[str, Any]:
    """Hand the findings to the subgraph; keep only the one item it appended."""
    handed = await review_graph.ainvoke({"items": state["findings"]})
    return {"findings": [handed["items"][-1]]}


async def write(state: Steps, config: RunnableConfig) -> Dict[str, Any]:
    """One unstreamed model call with extended thinking and an effort: the summary."""
    model = ChatAnthropic(model="claude-haiku-5-5", max_tokens=2048, thinking={"type": "enabled", "budget_tokens": 1024}, disable_streaming=True, model_kwargs={"output_config": {"effort": "low"}})
    answer = await model.ainvoke(f"{state['goal']}: " + "; ".join(state["findings"]), config)
    return {"summary": answer.text}


graph = (
    StateGraph(Steps)
    .add_node(plan)
    .add_node(do)
    .add_node(review)
    .add_node(write)
    .add_edge(START, "plan")
    .add_conditional_edges("plan", lambda s: [Send("do", {"task": t, "fail": s.get("fail", False)}) for t in s["tasks"]], ["do"])
    .add_edge("do", "review")
    .add_edge("review", "write")
    .add_edge("write", END)
    .compile(name="dev_steps_py")
)
