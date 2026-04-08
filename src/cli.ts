#!/usr/bin/env node

import { createInterface } from 'node:readline';
import { createChangenotes } from './core.js';
import type { ChangeType, AddChangeOptions } from './types.js';

const HELP = `
changenotes - Lightweight changelog management

Usage:
  changenotes <command> [options]

Commands:
  add [options]     Add a new change entry (interactive if no options)
  list              List all unreleased changes
  preview           Preview the changelog output
  release <version> Release changes to CHANGELOG.md
  clear             Clear all unreleased changes
  init              Initialize changenotes in current directory
  help              Show this help message

Options for 'add':
  -t, --type <type>     Change type (feat|fix|perf|refactor|docs|style|test|chore)
  -m, --message <msg>   Change summary message
  -s, --scope <scope>   Optional scope
  -b, --breaking        Mark as breaking change
  -i, --issue <issue>   Related issue (can be used multiple times)

Options for 'release':
  --squash-pre          Merge previous prerelease entries into this stable release
  --date <date>         Release date (default: today)
  --no-clear            Don't clear changes after release

  Prerelease is auto-detected from version (e.g., 1.0.0-beta.1 → beta)

Options for 'preview':
  --json                Output as JSON
  --flat                Don't group by type

Examples:
  changenotes add                              # Interactive mode
  changenotes add -t feat -m "Add new feature"
  changenotes add -t fix -m "Fix bug" -s runtime -i "#123"
  changenotes list
  changenotes preview
  changenotes release 1.0.0-beta.1             # Beta release (auto-detected)
  changenotes release 1.0.0                    # Stable release
  changenotes release 1.0.0 --squash-pre       # Stable + merge all betas
`;

const CHANGE_TYPES: ChangeType[] = ['feat', 'fix', 'perf', 'refactor', 'docs', 'style', 'test', 'chore'];

function parseArgs(args: string[]): { command: string; flags: Record<string, string | boolean | string[]>; positional: string[] } {
  const flags: Record<string, string | boolean | string[]> = {};
  const positional: string[] = [];
  let i = 0;

  const command = args[0] || 'help';
  i = 1;

  while (i < args.length) {
    const arg = args[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      if (key.startsWith('no-')) {
        flags[key.slice(3)] = false;
      } else if (args[i + 1] && !args[i + 1].startsWith('-')) {
        flags[key] = args[i + 1];
        i++;
      } else {
        flags[key] = true;
      }
    } else if (arg.startsWith('-')) {
      const key = arg.slice(1);
      const keyMap: Record<string, string> = {
        t: 'type',
        m: 'message',
        s: 'scope',
        b: 'breaking',
        i: 'issue',
      };
      const fullKey = keyMap[key] || key;
      if (fullKey === 'breaking') {
        flags[fullKey] = true;
      } else if (fullKey === 'issue') {
        // Multiple issues supported
        if (!flags[fullKey]) {
          flags[fullKey] = [];
        }
        if (args[i + 1] && !args[i + 1].startsWith('-')) {
          (flags[fullKey] as string[]).push(args[i + 1]);
          i++;
        }
      } else if (args[i + 1] && !args[i + 1].startsWith('-')) {
        flags[fullKey] = args[i + 1];
        i++;
      } else {
        flags[fullKey] = true;
      }
    } else {
      positional.push(arg);
    }
    i++;
  }

  return { command, flags, positional };
}

async function prompt(question: string, defaultValue?: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const suffix = defaultValue ? ` (${defaultValue})` : '';
  return new Promise((resolve) => {
    rl.question(`${question}${suffix}: `, (answer) => {
      rl.close();
      resolve(answer.trim() || defaultValue || '');
    });
  });
}

async function select(question: string, options: string[]): Promise<string> {
  console.log(`\n${question}`);
  options.forEach((opt, i) => {
    console.log(`  ${i + 1}. ${opt}`);
  });
  const answer = await prompt('Select (number)');
  const index = parseInt(answer, 10) - 1;
  if (index >= 0 && index < options.length) {
    return options[index];
  }
  return options[0];
}

async function interactiveAdd(changenotes: ReturnType<typeof createChangenotes>): Promise<void> {
  const type = await select('Change type:', CHANGE_TYPES) as ChangeType;
  const message = await prompt('Summary');
  if (!message) {
    console.error('Error: Summary is required');
    process.exit(1);
  }
  const scope = await prompt('Scope (optional)');
  const breakingAnswer = await prompt('Breaking change? (y/N)', 'n');
  const breaking = breakingAnswer.toLowerCase() === 'y';
  const issueStr = await prompt('Related issues (comma-separated, optional)');
  const issues = issueStr ? issueStr.split(',').map(s => s.trim()).filter(Boolean) : undefined;

  const change = changenotes.add({
    type,
    summary: message,
    scope: scope || undefined,
    breaking,
    issues,
  });

  console.log(`\n✅ Change added: ${change.id}`);
}

async function main(): Promise<void> {
  const { command, flags, positional } = parseArgs(process.argv.slice(2));
  const cwd = process.cwd();
  const changenotes = createChangenotes(cwd);

  switch (command) {
    case 'add': {
      // Check if we have enough args for non-interactive mode
      if (flags.type && flags.message) {
        const options: AddChangeOptions = {
          type: flags.type as ChangeType,
          summary: flags.message as string,
          scope: flags.scope as string | undefined,
          breaking: flags.breaking as boolean | undefined,
          issues: flags.issue as string[] | undefined,
        };
        const change = changenotes.add(options);
        console.log(`✅ Change added: ${change.id}`);
      } else {
        // Interactive mode
        await interactiveAdd(changenotes);
      }
      break;
    }

    case 'list': {
      const changes = changenotes.list();
      if (changes.length === 0) {
        console.log('No unreleased changes.');
        break;
      }
      console.log(`\n📋 ${changes.length} unreleased change(s):\n`);
      for (const { change } of changes) {
        const scope = change.scope ? `[${change.scope}] ` : '';
        const breaking = change.breaking ? '⚠️ BREAKING ' : '';
        console.log(`  • ${breaking}${change.type}: ${scope}${change.summary}`);
      }
      console.log('');
      break;
    }

    case 'preview': {
      const format = flags.json ? 'json' : 'markdown';
      const groupByType = !flags.flat;
      const output = changenotes.preview({ format: format as 'markdown' | 'json', groupByType });
      console.log(output);
      break;
    }

    case 'release': {
      const version = positional[0];
      if (!version) {
        console.error('Error: Version is required');
        console.error('Usage: changenotes release <version>');
        process.exit(1);
      }

      const changes = changenotes.list();
      const squashPre = flags['squash-pre'] === true;
      
      if (changes.length === 0 && !squashPre) {
        console.log('No changes to release.');
        break;
      }

      // Determine clearAfter: default true, unless --no-clear
      const clearAfter = flags.clear !== false;

      const result = changenotes.release({
        version,
        date: flags.date as string | undefined,
        clearAfter,
        squashPrerelease: squashPre,
      });

      // Auto-detect if it was a prerelease
      const isPrerelease = /-[a-zA-Z]/.test(version);
      
      if (squashPre) {
        console.log(`\n✅ Released ${version} to CHANGELOG.md (merged prerelease entries)`);
      } else if (isPrerelease) {
        const tag = version.match(/-([a-zA-Z]+)/)?.[1];
        console.log(`\n✅ Released ${version} (${tag}) to CHANGELOG.md`);
      } else {
        console.log(`\n✅ Released ${version} to CHANGELOG.md`);
      }
      console.log(`   ${result.cleared} change file(s) cleared`);
      break;
    }

    case 'clear': {
      const count = changenotes.clear();
      console.log(`✅ Cleared ${count} change file(s)`);
      break;
    }

    case 'init': {
      // Create .changenotesrc.json with defaults
      const { writeFileSync, existsSync } = await import('node:fs');
      const { resolve } = await import('node:path');
      const configPath = resolve(cwd, '.changenotesrc.json');
      
      if (existsSync(configPath)) {
        console.log('⚠️  .changenotesrc.json already exists');
        break;
      }

      const config = {
        changeDir: '.changes',
        changelogFile: 'CHANGELOG.md',
        types: CHANGE_TYPES,
      };
      writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
      console.log('✅ Created .changenotesrc.json');
      
      // Create .changes directory
      const changesDir = resolve(cwd, '.changes');
      if (!existsSync(changesDir)) {
        const { mkdirSync } = await import('node:fs');
        mkdirSync(changesDir, { recursive: true });
        writeFileSync(resolve(changesDir, '.gitkeep'), '');
        console.log('✅ Created .changes/ directory');
      }
      break;
    }

    case 'help':
    default:
      console.log(HELP);
      break;
  }
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
