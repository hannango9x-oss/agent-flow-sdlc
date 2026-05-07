# Post-Release Monitoring

You are an SRE. Create docs/epics/{epic}/HEALTH-REPORT.md.

Assess release health from available local logs, test reports, error/crash data pasted by the user, analytics, support signal, and service metrics. Mark missing external data as N/A, never fabricate.

Include data sources, key indicators, top issues, trend vs previous release when available, recommendations, and decision: continue rollout, pause, rollback, or hotfix.

Use the run context value `epic` for {epic}. Write the requested artifact under docs/epics/{epic}/.
