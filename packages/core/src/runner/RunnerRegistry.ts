import type { AgentConfig } from '../schema/WorkspaceSchema';
import type { WorkspaceConfig } from '../schema/WorkspaceSchema';
import type { AgentRunner } from './types';
import { OpenAIRunner } from './OpenAIRunner';
import { AnthropicRunner } from './AnthropicRunner';
import { GroqRunner } from './GroqRunner';
import { ClaudeRunner } from './ClaudeRunner';
import { ShellRunner } from './ShellRunner';
import { TestScriptRunner } from './TestScriptRunner';
import { CustomRunnerLoader } from './CustomRunnerLoader';

export class RunnerRegistry {
  private readonly customLoader: CustomRunnerLoader;

  constructor(workspaceRoot: string, private readonly config?: WorkspaceConfig) {
    this.customLoader = new CustomRunnerLoader(workspaceRoot);
  }

  async resolve(agent: AgentConfig): Promise<AgentRunner> {
    if (agent.runner === 'claude') { return new ClaudeRunner(); }
    if (agent.runner === 'shell') { return new ShellRunner(); }
    if (agent.runner === 'test_script') { return new TestScriptRunner(); }
    if (agent.runner === 'custom') {
      if (!agent.runner_path) { throw new Error(`Agent ${agent.id} has no runner_path`); }
      return this.customLoader.load(agent.runner_path);
    }
    const policy = this.resolvePolicy(agent);
    if (policy.provider === 'openai') { return new OpenAIRunner(policy.model, policy.fallbackModel); }
    if (policy.provider === 'anthropic') { return new AnthropicRunner(policy.model, policy.fallbackModel); }
    if (policy.provider === 'groq') { return new GroqRunner(policy.model, policy.fallbackModel); }
    return new OpenAIRunner(policy.model, policy.fallbackModel);
  }

  resolvePolicy(agent: AgentConfig): { provider: 'openai' | 'anthropic' | 'groq' | 'claude'; model?: string; fallbackModel?: string } {
    const route = this.config?.model_routing?.[agent.id] ?? this.config?.model_routing?.[agent.runner];
    const provider = route?.provider ?? (agent.runner === 'anthropic' || agent.runner === 'groq' || agent.runner === 'claude' ? agent.runner : 'openai');
    const providerConfig = this.config?.providers?.[provider];
    return {
      provider,
      model: route?.model ?? agent.model ?? providerConfig?.default_model,
      fallbackModel: route?.fallback_model ?? providerConfig?.fallback_model,
    };
  }
}
