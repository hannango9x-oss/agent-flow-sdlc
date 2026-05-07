# AgentFlow

AgentFlow là tool chạy workflow agent theo pipeline. Mục tiêu chính là biến requirement từ Jira, Confluence, docs hoặc text thành flow SDLC có kiểm soát: BA phân tích, lập plan, design, test plan, implement, review, chạy test, phân tích test và kiểm tra readiness trước release.

AgentFlow không phải VS Code extension. Project chạy bằng CLI và có dashboard web local.

## Cài Đặt Nhanh

```sh
pnpm install
pnpm build
node packages/cli/dist/index.js validate
```

Nếu muốn dùng lệnh ngắn trong repo:

```sh
pnpm agentflow validate
```

## Mở Dashboard

```sh
node packages/cli/dist/index.js dashboard --port 8787
```

Mở:

```text
http://127.0.0.1:8787
```

Dashboard có các tab chính:

- `Runs`: start/run/approve/reject/rerun/delete pipeline run.
- `Builder`: sửa skills, agents, providers, model routing, pipelines.
- `Epics`: xem trạng thái epic.
- `Intake`: upload hoặc paste requirement, build context, BA analysis.
- `Governance`: chạy business/delivery readiness gate và promote knowledge.

## Khái Niệm Chính

AgentFlow dùng file:

```text
.agentflow/workspace.yaml
```

File này khai báo:

- `skills`: prompt/chuyên môn của agent.
- `agents`: agent dùng skill nào, chạy bằng runner nào.
- `pipelines`: thứ tự các step.
- `providers`: config OpenAI, Anthropic, Groq, Claude.
- `model_routing`: route agent/task sang model phù hợp.

Run state được lưu tại:

```text
.agentflow/runs/
```

Log được lưu tại:

```text
.agentflow/logs/
```

## Flow Dễ Dùng Nhất

### 1. Tạo epic

```sh
node packages/cli/dist/index.js epic start EPIC-123 --pipeline sdlc-full --title "Checkout revamp"
```

### 2. Add requirement từ Jira/Confluence/docs

Ví dụ paste text trực tiếp:

```sh
node packages/cli/dist/index.js intake prepare "User can checkout with voucher. Given cart has valid voucher, when user applies voucher, then total price is discounted." --epic EPIC-123 --type jira_ticket
```

Ví dụ dùng file:

```sh
node packages/cli/dist/index.js intake prepare ./jira-export.md --epic EPIC-123 --type jira_ticket
```

Lệnh này sẽ tạo context ban đầu:

```text
docs/epics/EPIC-123/REQUIREMENT.md
docs/epics/EPIC-123/BUSINESS-CONTEXT.md
docs/epics/EPIC-123/OPEN-QUESTIONS.md
docs/epics/EPIC-123/CONTEXT-PACK.md
docs/epics/EPIC-123/DOMAIN-MODEL.md
docs/epics/EPIC-123/BUSINESS-RULES.md
docs/epics/EPIC-123/ACCEPTANCE-CRITERIA.md
docs/epics/EPIC-123/GAP-ANALYSIS.md
docs/epics/EPIC-123/IMPLEMENTATION-BRIEF.md
```

### 3. Check business readiness trước khi Plan

```sh
node packages/cli/dist/index.js intake gate EPIC-123 --type business --min-score 80
```

Output chính:

```text
docs/epics/EPIC-123/BUSINESS-READINESS.md
```

Business gate dùng để trả lời câu hỏi:

```text
Requirement đã đủ rõ để qua bước Plan/Design chưa?
```

Nếu thiếu business rule, acceptance criteria hoặc context quan trọng, gate sẽ fail.

### 4. Start SDLC pipeline

```sh
node packages/cli/dist/index.js run start sdlc-full --id EPIC-123-RUN --context epic=EPIC-123
```

### 5. Chạy pipeline

```sh
node packages/cli/dist/index.js run exec EPIC-123-RUN
```

Nếu step cần human review:

```sh
node packages/cli/dist/index.js run approve EPIC-123-RUN
```

Reject và rerun:

```sh
node packages/cli/dist/index.js run reject EPIC-123-RUN --reason "Missing rollback plan"
node packages/cli/dist/index.js run rerun EPIC-123-RUN --feedback "Add rollback plan"
```

## SDLC Full Pipeline

Pipeline `sdlc-full` gồm các phase:

1. BA Context Analysis
2. Plan
3. Design
4. Test Plan
5. Implement
6. Review
7. Test Script
8. Run Tests
9. Test Analysis
10. Delivery Readiness
11. Release
12. Monitor
13. Doc Sync

Các artifact quan trọng:

```text
docs/epics/<epic>/PRD.md
docs/epics/<epic>/TECH-DESIGN.md
docs/epics/<epic>/TEST-PLAN.md
docs/epics/<epic>/IMPLEMENTATION-NOTES.md
docs/epics/<epic>/APPROVAL.md
docs/epics/<epic>/TEST-SCRIPT.md
reports/<epic>/TEST-RESULT.md
reports/<epic>/TEST-ANALYSIS.md
docs/epics/<epic>/DELIVERY-READINESS.md
docs/epics/<epic>/RELEASE-NOTES.md
```

## Test Script Chạy Như Thế Nào?

Agent `run-tests` dùng runner:

```text
test_script
```

Runner này không tự click browser như human. Nó chạy test command của project.

Nó tự detect command từ:

- `package.json`
- `pnpm-lock.yaml`
- `yarn.lock`
- `pyproject.toml`
- `pytest.ini`
- `go.mod`
- `Cargo.toml`

Ví dụ nó có thể chạy:

```text
pnpm test
npm test
pytest
go test ./...
cargo test
```

Muốn chỉ định command rõ:

```sh
AGENTFLOW_TEST_COMMAND="pnpm test" node packages/cli/dist/index.js agent run run-tests --context epic=EPIC-123
```

Muốn chạy Playwright có mở browser:

```sh
AGENTFLOW_TEST_COMMAND="pnpm playwright test --headed" node packages/cli/dist/index.js agent run run-tests --context epic=EPIC-123
```

Kết quả được ghi vào:

```text
reports/EPIC-123/TEST-RESULT.md
```

## Delivery Readiness Gate

Sau khi có test result và test analysis, chạy:

```sh
node packages/cli/dist/index.js intake gate EPIC-123 --type delivery --min-score 80
```

Hoặc dùng tab `Governance` trên dashboard.

Delivery gate kiểm tra các artifact release quan trọng:

```text
docs/epics/EPIC-123/TEST-PLAN.md
docs/epics/EPIC-123/TEST-SCRIPT.md
reports/EPIC-123/TEST-RESULT.md
reports/EPIC-123/TEST-ANALYSIS.md
docs/epics/EPIC-123/APPROVAL.md
```

Nếu thiếu evidence hoặc test không pass, release sẽ bị chặn.

## Promote Core Business Knowledge

Sau khi business readiness pass, có thể promote knowledge:

```sh
node packages/cli/dist/index.js intake promote EPIC-123
```

Knowledge được lưu tại:

```text
docs/business/CORE-BUSINESS.md
docs/business/DOMAIN-MODEL.md
docs/business/BUSINESS-RULES.md
docs/business/GLOSSARY.md
docs/business/DECISIONS.md
docs/business/source-index.json
```

Lần sau khi build context, AgentFlow sẽ inject core business knowledge này vào epic mới.

Nếu cần override có chủ đích:

```sh
node packages/cli/dist/index.js intake promote EPIC-123 --force
```

## Providers Và Model

AgentFlow hỗ trợ:

- OpenAI
- Anthropic
- Groq
- Claude CLI
- Shell command
- Custom JS runner
- Test script runner

Ví dụ dùng Groq:

```sh
export GROQ_API_KEY="..."
export GROQ_MODEL="llama-3.3-70b-versatile"
```

Config provider nằm trong:

```text
.agentflow/workspace.yaml
```

Kiểm tra provider, runner, skill, config:

```sh
node packages/cli/dist/index.js doctor
```

## Template Và Preset

Xem template có sẵn:

```sh
node packages/cli/dist/index.js template list
```

Apply SDLC template:

```sh
node packages/cli/dist/index.js template apply sdlc --force
```

Lưu workspace hiện tại thành preset:

```sh
node packages/cli/dist/index.js preset save my-workflow
```

Apply lại preset:

```sh
node packages/cli/dist/index.js preset apply my-workflow
```

## Các Lệnh Hay Dùng

```sh
node packages/cli/dist/index.js validate
node packages/cli/dist/index.js doctor
node packages/cli/dist/index.js list

node packages/cli/dist/index.js epic list
node packages/cli/dist/index.js epic status EPIC-123

node packages/cli/dist/index.js intake status EPIC-123
node packages/cli/dist/index.js intake trace EPIC-123
node packages/cli/dist/index.js intake knowledge

node packages/cli/dist/index.js status
node packages/cli/dist/index.js status EPIC-123-RUN
node packages/cli/dist/index.js run open EPIC-123-RUN
node packages/cli/dist/index.js tail
node packages/cli/dist/index.js watch
```

## Khi Nào Dùng Dashboard, Khi Nào Dùng CLI?

Dùng dashboard khi:

- muốn xem run/pipeline trực quan.
- muốn approve/reject/rerun nhanh.
- muốn upload requirement và xem artifact.
- muốn chạy governance gate.

Dùng CLI khi:

- chạy automation.
- debug chi tiết.
- tích hợp CI.
- cần script repeatable.

## Ghi Chú Quan Trọng

- AgentFlow không tự hiểu business nếu không có input. Hãy đưa Jira/Confluence/PRD/business rule vào Intake trước.
- Business gate nên chạy trước Plan.
- Delivery gate nên chạy trước Release.
- `test_script` chạy test command, không phải browser UAT agent.
- Nếu cần browser UAT thật, nên thêm runner riêng như `browser_uat`.
