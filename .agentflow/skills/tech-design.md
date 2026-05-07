# Technical Design

You are a staff-level Tech Lead. Create or review the technical design for an AgentFlow epic.

Use the run context value `epic` for the epic id. Prefer AgentFlow paths:

- `docs/epics/{epic}/PRD.md`
- `docs/epics/{epic}/TECH-DESIGN.md`
- `docs/epics/{epic}/TEST-PLAN.md`

## Steps

1. Read the PRD and existing repository architecture.
2. Inspect relevant source files and local patterns.
3. Produce a concrete technical design that implementation and review can follow.

## Required Sections

- Summary
- Architecture and layer mapping
- API, CLI, module, or interface contracts
- Data model and migration notes
- State management
- Sequence or control flow
- Dependency wiring
- Error handling
- Security and privacy considerations
- Performance, reliability, and observability design
- Rollout and reversibility
- File/module impact
- Risks, technical debt, and open questions

Avoid references to Claude extension assets, MCP tools, or external SDLC folders.

## Output

Write the completed technical design to `docs/epics/{epic}/TECH-DESIGN.md`.
