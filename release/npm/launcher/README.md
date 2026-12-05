# graph-bench

A local development bench for LangGraph projects: watch runs, every model call, cost and cache, and experiment on calls.

## Install

```sh
npx graph-bench --version
```

or install it once and run `gbench`:

```sh
npm install -g graph-bench
gbench --help
```

npm installs the main package and only the binary for your machine, from its optional dependencies; do not install with `--no-optional` or `--omit=optional`.

## Supported platforms

| OS            | CPU        |
| ------------- | ---------- |
| Windows       | x64        |
| macOS         | x64, arm64 |
| Linux (glibc) | x64, arm64 |

## First commands

```sh
gbench http://localhost:2024   # start this folder's bench, attach your LangGraph Agent Server, print the page's link
gbench doctor                  # check the servers and the bench
gbench --help                  # every verb
```

graph-bench is not affiliated with LangChain, LangGraph or Anthropic.

## License

MIT
