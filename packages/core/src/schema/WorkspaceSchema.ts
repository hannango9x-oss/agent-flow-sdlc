import { z } from 'zod';

const SkillSchema = z.object({
  id: z.string().min(1),
  builtin: z.boolean().optional(),
  path: z.string().optional(),
}).refine((s) => s.builtin || !!s.path, {
  message: 'Skill must declare either builtin: true or path',
});

const AgentSchema = z.preprocess((raw) => {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    if (obj.skills === undefined && typeof obj.skill === 'string') {
      const { skill, ...rest } = obj;
      return { ...rest, skills: [skill] };
    }
  }
  return raw;
}, z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  skills: z.array(z.string().min(1)).min(1),
  model: z.string().optional(),
  runner: z.enum(['openai', 'anthropic', 'groq', 'claude', 'shell', 'custom', 'test_script']).default('openai'),
  command: z.string().optional(),
  runner_path: z.string().optional(),
  env: z.record(z.string(), z.string()).default({}),
  description: z.string().optional(),
  capabilities: z.array(z.string().min(1)).optional(),
  inputs: z.string().optional(),
  outputs: z.string().optional(),
  artifact: z.string().optional(),
  depends_on: z.array(z.string().min(1)).optional(),
}).refine((a) => a.runner !== 'shell' || !!a.command, {
  message: 'Agent with runner: shell must set command',
  path: ['command'],
}).refine((a) => a.runner !== 'custom' || !!a.runner_path, {
  message: 'Agent with runner: custom must set runner_path',
  path: ['runner_path'],
}));

const SlashCommandSchema = z.union([
  z.object({ name: z.string().regex(/^\//), agent: z.string().min(1) }),
  z.object({ name: z.string().regex(/^\//), pipeline: z.string().min(1) }),
]);

const StepObjectSchema = z.object({
  agent: z.string().min(1),
  name: z.string().optional(),
  enabled: z.boolean().default(true),
  requires: z.array(z.string().min(1)).default([]),
  produces: z.array(z.string().min(1)).default([]),
  auto_review: z.boolean().default(false),
  auto_review_runner: z.string().optional(),
  human_review: z.boolean().default(false),
}).refine((s) => !s.auto_review || !!s.auto_review_runner, {
  message: 'Step with auto_review: true must set auto_review_runner',
  path: ['auto_review_runner'],
});

export const PipelineStepSchema = z.union([z.string().min(1), StepObjectSchema]);

const PipelineSchema = z.object({
  id: z.string().min(1),
  steps: z.array(PipelineStepSchema).min(1),
  on_failure: z.enum(['stop', 'continue']).default('stop'),
});

const ProviderConfigSchema = z.object({
  provider: z.enum(['openai', 'anthropic', 'groq', 'claude']),
  default_model: z.string().optional(),
  fallback_model: z.string().optional(),
  api_key_env: z.string().optional(),
  cost_per_1k_input: z.number().nonnegative().optional(),
  cost_per_1k_output: z.number().nonnegative().optional(),
});

const ModelRoutingSchema = z.record(z.string(), z.object({
  provider: z.enum(['openai', 'anthropic', 'groq', 'claude']).optional(),
  model: z.string().optional(),
  fallback_model: z.string().optional(),
})).default({});

const StateSchema = z.object({
  entity: z.string().min(1).default('epic'),
  root: z.string().min(1).default('docs/epics'),
  status_file: z.string().min(1).default('state.json'),
  schema: z.record(z.string(), z.unknown()).optional(),
});

const FileTreeViewSchema = z.object({
  type: z.literal('file-tree'),
  label: z.string().optional(),
  glob: z.string().min(1),
  group_by: z.enum(['parent_dir', 'flat']).default('flat'),
});

const StateTreeViewSchema = z.object({
  type: z.literal('state-tree'),
  state: z.string().min(1),
  label: z.string().optional(),
});

const SimpleViewSchema = z.object({
  type: z.enum(['agents-list', 'skills-list', 'run-history', 'pipelines-list']),
  label: z.string().optional(),
});

const SidebarSchema = z.object({
  views: z.array(z.discriminatedUnion('type', [FileTreeViewSchema, StateTreeViewSchema, SimpleViewSchema])).default([]),
});

export const WorkspaceSchema = z.object({
  version: z.string().min(1),
  name: z.string().min(1),
  skills: z.array(SkillSchema).default([]),
  agents: z.array(AgentSchema).default([]),
  environment: z.record(z.string(), z.string()).default({}),
  slash_commands: z.array(SlashCommandSchema).default([]),
  providers: z.record(z.string(), ProviderConfigSchema).default({}),
  model_routing: ModelRoutingSchema,
  pipelines: z.array(PipelineSchema).default([]),
  state: StateSchema.optional(),
  sidebar: SidebarSchema.optional(),
});

export type WorkspaceConfig = z.infer<typeof WorkspaceSchema>;
export type SkillConfig = z.infer<typeof SkillSchema>;
export type AgentConfig = z.infer<typeof AgentSchema>;
export type PipelineConfig = z.infer<typeof PipelineSchema>;
export type PipelineStepConfig = z.infer<typeof PipelineStepSchema>;
export type SlashCommandConfig = z.infer<typeof SlashCommandSchema>;
export type StateConfig = z.infer<typeof StateSchema>;
export type SidebarConfig = z.infer<typeof SidebarSchema>;

export interface NormalizedStep {
  agent: string;
  name?: string;
  enabled: boolean;
  requires: string[];
  produces: string[];
  auto_review: boolean;
  auto_review_runner?: string;
  human_review: boolean;
}

export class WorkspaceValidationError extends Error {
  constructor(
    message: string,
    public readonly issues: z.core.$ZodIssue[],
    public readonly path: string,
  ) {
    super(`[workspace ${path}] ${message}`);
    this.name = 'WorkspaceValidationError';
  }
}

export function normalizeStep(step: PipelineStepConfig): NormalizedStep {
  if (typeof step === 'string') {
    return {
      agent: step,
      enabled: true,
      requires: [],
      produces: [],
      auto_review: false,
      human_review: false,
    };
  }
  return {
    agent: step.agent,
    name: step.name,
    enabled: step.enabled ?? true,
    requires: step.requires ?? [],
    produces: step.produces ?? [],
    auto_review: step.auto_review ?? false,
    auto_review_runner: step.auto_review_runner,
    human_review: step.human_review ?? false,
  };
}

export function validateWorkspace(raw: unknown, path: string): WorkspaceConfig {
  const result = WorkspaceSchema.safeParse(raw);
  if (!result.success) {
    const summary = result.error.issues
      .slice(0, 8)
      .map((i) => `- ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new WorkspaceValidationError(`Invalid workspace.yaml:\n${summary}`, result.error.issues, path);
  }
  return result.data;
}
