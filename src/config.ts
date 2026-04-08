import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ChangenotesConfig, ChangeType } from './types.js';

const DEFAULT_TYPES: ChangeType[] = [
  'feat',
  'fix',
  'perf',
  'refactor',
  'docs',
  'style',
  'test',
  'chore',
  'breaking',
];

const DEFAULT_CONFIG: ChangenotesConfig = {
  changeDir: '.changes',
  changelogFile: 'CHANGELOG.md',
  types: DEFAULT_TYPES,
  changelogHeader: `# Changelog

All notable changes to this project will be documented in this file.
`,
};

/**
 * Load configuration from .changenotesrc.json or package.json
 */
export function loadConfig(cwd: string = process.cwd()): ChangenotesConfig {
  let config = { ...DEFAULT_CONFIG };
  
  // Try to get repoUrl from package.json repository
  const pkgPath = resolve(cwd, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const content = readFileSync(pkgPath, 'utf-8');
      const pkg = JSON.parse(content);
      
      // Auto-detect repoUrl from package.json repository
      if (pkg.repository?.url) {
        config.repoUrl = pkg.repository.url
          .replace(/^git\+/, '')
          .replace(/\.git$/, '');
      }
      
      // Merge changenotes config from package.json
      if (pkg.changenotes) {
        config = { ...config, ...pkg.changenotes };
      }
    } catch {
      // Ignore parse errors
    }
  }

  // Try .changenotesrc.json (higher priority)
  const rcPath = resolve(cwd, '.changenotesrc.json');
  if (existsSync(rcPath)) {
    try {
      const content = readFileSync(rcPath, 'utf-8');
      const userConfig = JSON.parse(content);
      config = { ...config, ...userConfig };
    } catch {
      // Ignore parse errors
    }
  }

  return config;
}

/**
 * Get the full path to the changes directory
 */
export function getChangesDir(cwd: string, config: ChangenotesConfig): string {
  return resolve(cwd, config.changeDir);
}

/**
 * Get the full path to the changelog file
 */
export function getChangelogPath(cwd: string, config: ChangenotesConfig): string {
  return resolve(cwd, config.changelogFile);
}
