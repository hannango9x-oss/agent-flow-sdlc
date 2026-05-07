# Business Context - AF-PREPARE-1

## Workspace Core Business Knowledge

### Core Business

# CORE BUSINESS

<!-- agentflow:AF-DASH-INTAKE-1:start -->
## AF-DASH-INTAKE-1

Promoted at: 2026-05-07T17:44:48.582Z

## Implementation Brief
# Implementation Brief - AF-DASH-INTAKE-1

## Objective
Business goal: users can add requirement sources from dashboard. Acceptance criteria: add source, build context, run BA offline analysis.

## Inputs
- docs/epics/{epic}/REQUIREMENT.md
- docs/epics/{epic}/BUSINESS-CONTEXT.md
- docs/epics/{epic}/BUSINESS-RULES.md
- docs/epics/{epic}/ACCEPTANCE-CRITERIA.md

## Readiness
Offline draft generated. Run AI analysis or BA review before implementation if business impact is high.

## Business Context
# Business Context - AF-DASH-INTAKE-1

## Source Coverage

- jira_ticket: 1

## Affected Areas

- dashboard
- intake

## Business Signals

### Dashboard intake story

- Type: jira_ticket
- Confidence: 1
- Areas: dashboard, intake
- Signal: Business goal: users can add and revise requirement sources from dashboard. Acceptance criteria: add source, update revision, view diff, rebuild context, run BA offline analysis.
<!-- agentflow:AF-DASH-INTAKE-1:end -->

### Domain Model

# DOMAIN MODEL

<!-- agentflow:AF-DASH-INTAKE-1:start -->
## AF-DASH-INTAKE-1

# Domain Model - AF-DASH-INTAKE-1

## Source Inputs
- Dashboard intake story (jira_ticket, upload-20260507173750-dashboard-intake-story)

## Affected Domains
dashboard, intake

## Candidate Actors
- End user / customer
- Internal operator or support user, if referenced by source docs
- External service or integration, if referenced by source docs

## Candidate Business Objects
- Requirement source
- Epic context pack
- Acceptance criterion
- Business rule

## Lifecycle Notes
This offline draft preserves known source signals. Run AI analysis to refine actors, objects, states, and transitions.
<!-- agentflow:AF-DASH-INTAKE-1:end -->

### Business Rules

# BUSINESS RULES

<!-- agentflow:AF-DASH-INTAKE-1:start -->
## AF-DASH-INTAKE-1

# Business Rules - AF-DASH-INTAKE-1

## Confirmed Rules
- Source documents must be traceable through docs/epics/<id>/sources.json.
- Implementation should not start while open questions contain blockers.

## Candidate Rules From Requirement
- Upload ID: upload-20260507173750-dashboard-intake-story
- Type: jira_ticket
- Usage: attach_to_epic
- Areas: dashboard, intake
- Business goal: users can add requirement sources from dashboard. Acceptance criteria: add source, build context, run BA offline analysis.

## Rule Gaps
- Confirm priority, exceptions, and owner for each inferred rule.
<!-- agentflow:AF-DASH-INTAKE-1:end -->

### Glossary

# GLOSSARY

<!-- agentflow:AF-DASH-INTAKE-1:start -->
## AF-DASH-INTAKE-1

- End user / customer: Confirm meaning and ownership.
- Internal operator or support user, if referenced by source docs: Confirm meaning and ownership.
- External service or integration, if referenced by source docs: Confirm meaning and ownership.
- Requirement source: Confirm meaning and ownership.
- Epic context pack: Confirm meaning and ownership.
- Acceptance criterion: Confirm meaning and ownership.
- Business rule: Confirm meaning and ownership.
<!-- agentflow:AF-DASH-INTAKE-1:end -->

## Source Coverage

- jira_ticket: 1

## Affected Areas

- intake
- preflight

## Business Signals

### Business goal: one command prepares an epic from a Jira requirement Acceptance criteria: add source, build context, run BA offline, build traceability, write preflight report.

- Type: jira_ticket
- Confidence: 1
- Areas: intake, preflight
- Signal: Business goal: one command prepares an epic from a Jira requirement. Acceptance criteria: add source, build context, run BA offline, build traceability, write preflight report.

