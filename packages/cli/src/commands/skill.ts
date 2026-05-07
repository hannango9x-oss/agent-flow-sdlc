import * as fs from 'fs';
import * as path from 'path';
import { Command } from 'commander';
import chalk from 'chalk';
import { validateWorkspace, WORKSPACE_DIR } from '@agentflow/core';
import { resolveWorkspaceRoot } from '../workspaceRoot';
import { asArray, existingIds, requireYaml, updateYaml } from '../yamlIO';
import { getSkillTemplate, SKILL_TEMPLATES } from '../skillTemplates';

const DEFAULT_SKILL = `# New Skill

Describe this agent behavior clearly. Include inputs, expected output, and
quality rules.
`;

export function registerSkill(program: Command): void {
  const cmd = program.command('skill').description('Manage skills in workspace.yaml');

  cmd.command('add')
    .requiredOption('--id <id>', 'skill id')
    .option('--path <file>', 'existing markdown path')
    .option('--template [name]', 'create from a bundled template')
    .action((opts: { id: string; path?: string; template?: string | boolean }, actionCmd: Command) => {
      const root = resolveWorkspaceRoot(actionCmd);
      updateYaml(root, (doc) => {
      const skills = asArray(doc, 'skills');
      if (existingIds(skills).has(opts.id)) {
        console.error(chalk.red(`Skill "${opts.id}" already exists.`));
        process.exit(1);
      }

      let skillPath = opts.path;
      if (!skillPath || opts.template) {
        const dir = path.join(root, WORKSPACE_DIR, 'skills');
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, `${opts.id}.md`);
        const templateId = typeof opts.template === 'string' ? opts.template : opts.id;
        const template = getSkillTemplate(templateId);
        if (!fs.existsSync(file)) { fs.writeFileSync(file, template?.content ?? DEFAULT_SKILL, 'utf8'); }
        skillPath = `./${WORKSPACE_DIR}/skills/${opts.id}.md`;
      } else {
        const abs = path.isAbsolute(skillPath) ? skillPath : path.resolve(root, skillPath);
        if (!fs.existsSync(abs)) {
          console.error(chalk.red(`Skill file not found: ${skillPath}`));
          process.exit(1);
        }
      }

      skills.push({ id: opts.id, path: skillPath });
      validateWorkspace(doc, '.agentflow/workspace.yaml');
      });
      console.log(chalk.green(`Added skill ${opts.id}`));
    });

  cmd.command('list').option('--json', 'raw JSON').option('--templates', 'list bundled templates').action((opts: { json?: boolean; templates?: boolean }, actionCmd: Command) => {
    if (opts.templates) {
      if (opts.json) { console.log(JSON.stringify(SKILL_TEMPLATES, null, 2)); return; }
      SKILL_TEMPLATES.forEach((t) => console.log(`${t.id.padEnd(20)} ${chalk.dim(t.description)}`));
      return;
    }
    const skills = asArray(requireYaml(resolveWorkspaceRoot(actionCmd)), 'skills');
    if (opts.json) { console.log(JSON.stringify(skills, null, 2)); return; }
    skills.forEach((s) => console.log(`${String(s.id).padEnd(20)} ${chalk.dim(String(s.path ?? ''))}`));
  });

  cmd.command('show <id>').action((id: string, _opts, actionCmd: Command) => {
    const root = resolveWorkspaceRoot(actionCmd);
    const skill = asArray(requireYaml(root), 'skills').find((s) => s.id === id);
    if (!skill || typeof skill.path !== 'string') {
      console.error(chalk.red(`Skill "${id}" not found.`));
      process.exit(1);
    }
    const file = path.isAbsolute(skill.path) ? skill.path : path.resolve(root, skill.path);
    console.log(fs.readFileSync(file, 'utf8'));
  });

  cmd.command('remove <id>').action((id: string, _opts, actionCmd: Command) => {
    const root = resolveWorkspaceRoot(actionCmd);
    updateYaml(root, (doc) => {
      const skills = asArray(doc, 'skills');
      doc.skills = skills.filter((s) => s.id !== id);
    });
    console.log(chalk.green(`Removed skill ${id} from workspace.yaml`));
  });
}
