# graph-bench

The LangGraph development tool: simple to run, on any project with LangGraph in it, with no coupling to the project.

It attaches to your running Agent Server by URL, the way LangGraph Studio does, and receives traces through LangSmith's standard variables. A coding agent drives it with the `gbench` CLI; a person watches the same work on a read-only page: the graph and its runs, every model call with its context, what the calls cost and what the cache did, and experiments on any call as plain text, without changing the workflow.

Status: being built, sprint by sprint. Not usable yet.

License: MIT.
