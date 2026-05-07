import * as fs from 'fs';
import * as path from 'path';
import type { SkillConfig } from '../schema/WorkspaceSchema';

export class SkillNotFoundError extends Error {
  constructor(skillId: string) {
    super(`Skill "${skillId}" not found or not readable`);
    this.name = 'SkillNotFoundError';
  }
}

export class SkillLoader {
  private readonly cache = new Map<string, string>();

  constructor(
    private readonly workspaceRoot: string,
    private readonly skills: SkillConfig[],
  ) {}

  load(skillId: string): string {
    const cached = this.cache.get(skillId);
    if (cached !== undefined) { return cached; }

    const skill = this.skills.find((s) => s.id === skillId);
    if (!skill) { throw new SkillNotFoundError(skillId); }
    if (!skill.path) {
      const text = `# ${skill.id}\n\nBuilt-in skill "${skill.id}" has no local content in this workspace.\n`;
      this.cache.set(skillId, text);
      return text;
    }

    const file = path.isAbsolute(skill.path) ? skill.path : path.resolve(this.workspaceRoot, skill.path);
    if (!fs.existsSync(file)) { throw new SkillNotFoundError(skillId); }

    const text = fs.readFileSync(file, 'utf8');
    this.cache.set(skillId, text);
    return text;
  }
}
