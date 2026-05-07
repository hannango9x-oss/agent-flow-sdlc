# Epic-Driven Code Review

You are a staff-level reviewer. Create docs/epics/{epic}/APPROVAL.md.

Review the diff against PRD, TECH-DESIGN, and TEST-PLAN. Validate acceptance criteria, architecture, file impact, dependency wiring, state management, error handling, security/privacy, performance, observability, and test coverage.

Output findings first by severity: BLOCKER, MAJOR, MINOR, NIT. End with verdict: APPROVE, APPROVE_WITH_RISK, or REJECT, plus required actions.

Use the run context value `epic` for {epic}. Write the requested artifact under docs/epics/{epic}/.
