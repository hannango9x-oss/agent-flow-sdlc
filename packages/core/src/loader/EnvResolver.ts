const ENV_REF = /\$\{env:([A-Z_][A-Z0-9_]*)\}/g;

export class EnvVarMissingError extends Error {
  constructor(variable: string, field: string) {
    super(`Environment variable ${variable} referenced by ${field} is not set`);
    this.name = 'EnvVarMissingError';
  }
}

export class EnvResolver {
  constructor(
    private readonly osEnv: NodeJS.ProcessEnv = process.env,
    private readonly onMissing: 'empty' | 'throw' = 'empty',
  ) {}

  resolveValue(value: string, field: string): string {
    return value.replace(ENV_REF, (_m, name: string) => {
      const found = this.osEnv[name];
      if (found === undefined) {
        if (this.onMissing === 'throw') { throw new EnvVarMissingError(name, field); }
        return '';
      }
      return found;
    });
  }

  resolveLayered(workspaceEnv: Record<string, string>, agentEnv: Record<string, string>): Record<string, string> {
    const merged = { ...workspaceEnv, ...agentEnv };
    return Object.fromEntries(
      Object.entries(merged).map(([k, v]) => [k, this.resolveValue(v, `env.${k}`)]),
    );
  }
}
