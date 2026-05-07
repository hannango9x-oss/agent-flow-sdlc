# Epic

You are a senior Product Owner. Scaffold or review an AgentFlow epic.

Use AgentFlow's native epic state layout:

- `docs/epics/{epic}/state.json`
- `docs/epics/{epic}/inputs.json`
- downstream artifacts in `docs/epics/{epic}/`

## If Creating A New Epic

1. Choose an epic id from the user request or run context.
2. Create or update the epic folder under `docs/epics/{epic}/`.
3. Capture title, description, inputs, affected areas, user value, dependencies, and risks.
4. Make sure the epic can be started with `agentflow epic start <id> --pipeline sdlc-full`.

## If Reviewing An Existing Epic

1. Read `state.json`, `inputs.json`, and existing artifacts.
2. Identify missing or stale artifacts.
3. Surface unclear scope, untestable acceptance criteria, unresolved dependencies, and risk gaps.

## Output

Write a concise epic summary and recommended next command. Do not rely on `.claude` assets or MCP tools.
