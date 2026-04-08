import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { loadConfig, getChangesDir, getChangelogPath } from './config.js';
import type {
  Change,
  ChangeType,
  AddChangeOptions,
  ReleaseOptions,
  PreviewOptions,
  ParsedChangeFile,
  ChangenotesConfig,
} from './types.js';

/**
 * Detect prerelease tag from version string
 * e.g., "1.0.0-beta.1" → "beta", "2.0.0-rc.2" → "rc", "1.0.0" → null
 */
function detectPrerelease(version: string): string | null {
  const match = version.match(/-([a-zA-Z]+)/);
  return match ? match[1] : null;
}

// Word lists for generating human-readable file names (like Changesets)
const ADJECTIVES = [
  'brave', 'bright', 'calm', 'clever', 'cool', 'crisp', 'cuddly', 'curly',
  'damp', 'dark', 'dirty', 'dizzy', 'dry', 'dusty', 'eager', 'early',
  'empty', 'famous', 'fancy', 'fast', 'flat', 'fluffy', 'fresh', 'fuzzy',
  'gentle', 'giant', 'glad', 'golden', 'good', 'grand', 'great', 'green',
  'happy', 'heavy', 'hip', 'honest', 'hot', 'huge', 'humble', 'hungry',
  'itchy', 'jolly', 'juicy', 'kind', 'large', 'late', 'lazy', 'light',
  'little', 'lively', 'long', 'loud', 'lovely', 'lucky', 'mean', 'mighty',
  'modern', 'moody', 'nasty', 'neat', 'new', 'nice', 'odd', 'old',
  'orange', 'pink', 'plain', 'proud', 'purple', 'quick', 'quiet', 'rare',
  'red', 'rich', 'rotten', 'rough', 'round', 'sad', 'safe', 'salty',
  'sharp', 'shiny', 'short', 'shy', 'silent', 'silly', 'silver', 'slim',
  'slow', 'small', 'smart', 'smooth', 'soft', 'solid', 'sour', 'spicy',
  'stale', 'steep', 'sticky', 'strange', 'strong', 'sweet', 'swift', 'tall',
  'tame', 'tasty', 'tender', 'thick', 'thin', 'tidy', 'tiny', 'tough',
  'tricky', 'warm', 'weak', 'wet', 'wide', 'wild', 'wise', 'witty',
  'young',
];

const NOUNS = [
  'ants', 'apples', 'bags', 'balls', 'bananas', 'bats', 'beads', 'beans',
  'bears', 'bees', 'birds', 'boats', 'books', 'boxes', 'boys', 'bread',
  'bugs', 'buses', 'cakes', 'camels', 'cans', 'cars', 'cats', 'chairs',
  'chefs', 'clams', 'clouds', 'coats', 'coins', 'cooks', 'cows', 'crabs',
  'cups', 'deer', 'desks', 'dogs', 'dolls', 'doors', 'doves', 'drums',
  'ducks', 'eagles', 'ears', 'eggs', 'elves', 'fans', 'feet', 'fish',
  'flies', 'foxes', 'frogs', 'games', 'geese', 'girls', 'goats', 'grapes',
  'hands', 'hats', 'hawks', 'heads', 'hens', 'hills', 'horses', 'houses',
  'jars', 'jeans', 'jets', 'jokes', 'keys', 'kings', 'kites', 'knives',
  'lamps', 'larks', 'lemons', 'lions', 'maps', 'meals', 'melons', 'mice',
  'moles', 'moons', 'moths', 'nails', 'news', 'ninjas', 'nurses', 'nuts',
  'olives', 'onions', 'otters', 'owls', 'pandas', 'pants', 'paws', 'pears',
  'peas', 'pens', 'pets', 'pigs', 'pines', 'planes', 'plums', 'poets',
  'pots', 'queens', 'rats', 'ravens', 'rings', 'rivers', 'roads', 'rocks',
  'roses', 'rules', 'seals', 'seas', 'sheep', 'ships', 'shoes', 'slugs',
  'snails', 'snakes', 'socks', 'songs', 'spies', 'spots', 'stars', 'stews',
  'suns', 'swans', 'tables', 'taxis', 'teams', 'tigers', 'toads', 'tools',
  'towns', 'toys', 'trains', 'trees', 'turkeys', 'turtles', 'vans', 'walls',
  'waves', 'wax', 'weeks', 'whales', 'wheels', 'wings', 'wolves', 'worms',
  'yaks', 'zebras',
];

/**
 * Generate a human-readable unique ID (like changesets)
 * e.g., "brave-lions", "fuzzy-pants"
 */
function generateId(): string {
  const adjective = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  return `${adjective}-${noun}`;
}

/**
 * Generate a unique filename, adding suffix if needed
 */
function generateUniqueFilename(changesDir: string): string {
  let id = generateId();
  let filename = `${id}.md`;
  let attempts = 0;
  
  while (existsSync(resolve(changesDir, filename)) && attempts < 100) {
    // Add random suffix if collision
    const suffix = Math.random().toString(36).substring(2, 5);
    id = `${generateId()}-${suffix}`;
    filename = `${id}.md`;
    attempts++;
  }
  
  return id;
}

/**
 * Get human-readable label for change type
 */
function getTypeLabel(type: ChangeType): string {
  const labels: Record<ChangeType, string> = {
    feat: 'Features',
    fix: 'Bug Fixes',
    perf: 'Performance',
    refactor: 'Refactoring',
    docs: 'Documentation',
    style: 'Styles',
    test: 'Tests',
    chore: 'Chores',
    breaking: 'Breaking Changes',
  };
  return labels[type] || type;
}

/**
 * Parse a change file content
 */
function parseChangeFile(content: string, filepath: string): Change | null {
  try {
    // Format:
    // ---
    // type: feat
    // scope: runtime
    // breaking: false
    // issues: ["#123"]
    // timestamp: 1712567890000
    // id: xxx
    // ---
    // Summary text here
    
    const match = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!match) return null;

    const frontmatter = match[1];
    const summary = match[2].trim();

    const data: Record<string, unknown> = {};
    for (const line of frontmatter.split('\n')) {
      const colonIndex = line.indexOf(':');
      if (colonIndex === -1) continue;
      const key = line.slice(0, colonIndex).trim();
      let value: unknown = line.slice(colonIndex + 1).trim();
      
      // Parse JSON values
      if (value === 'true') value = true;
      else if (value === 'false') value = false;
      else if (typeof value === 'string' && value.startsWith('[')) {
        try {
          value = JSON.parse(value);
        } catch {
          // Keep as string
        }
      } else if (typeof value === 'string' && /^\d+$/.test(value)) {
        value = parseInt(value, 10);
      }
      
      data[key] = value;
    }

    return {
      type: data.type as ChangeType,
      summary,
      scope: data.scope as string | undefined,
      breaking: data.breaking as boolean | undefined,
      issues: data.issues as string[] | undefined,
      timestamp: data.timestamp as number,
      id: data.id as string,
    };
  } catch {
    return null;
  }
}

/**
 * Serialize a change to file content
 */
function serializeChange(change: Change): string {
  const lines = [
    '---',
    `type: ${change.type}`,
  ];

  if (change.scope) {
    lines.push(`scope: ${change.scope}`);
  }
  if (change.breaking) {
    lines.push(`breaking: ${change.breaking}`);
  }
  if (change.issues && change.issues.length > 0) {
    lines.push(`issues: ${JSON.stringify(change.issues)}`);
  }
  lines.push(`timestamp: ${change.timestamp}`);
  lines.push(`id: ${change.id}`);
  lines.push('---');
  lines.push(change.summary);

  return lines.join('\n') + '\n';
}

/**
 * Create a Changenotes instance for a project
 */
export function createChangenotes(cwd: string = process.cwd()) {
  const config = loadConfig(cwd);
  const changesDir = getChangesDir(cwd, config);
  const changelogPath = getChangelogPath(cwd, config);

  /**
   * Ensure the changes directory exists
   */
  function ensureChangesDir(): void {
    if (!existsSync(changesDir)) {
      mkdirSync(changesDir, { recursive: true });
      // Create .gitkeep to preserve empty directory
      writeFileSync(resolve(changesDir, '.gitkeep'), '');
    }
  }

  /**
   * Add a new change
   */
  function add(options: AddChangeOptions): Change {
    ensureChangesDir();

    const id = generateUniqueFilename(changesDir);
    const change: Change = {
      type: options.type,
      summary: options.summary,
      scope: options.scope,
      breaking: options.breaking,
      issues: options.issues,
      timestamp: Date.now(),
      id,
    };

    const filename = `${id}.md`;
    const filepath = resolve(changesDir, filename);
    writeFileSync(filepath, serializeChange(change));

    return change;
  }

  /**
   * List all unreleased changes
   */
  function list(): ParsedChangeFile[] {
    if (!existsSync(changesDir)) {
      return [];
    }

    const files = readdirSync(changesDir).filter(f => f.endsWith('.md'));
    const changes: ParsedChangeFile[] = [];

    for (const file of files) {
      const filepath = resolve(changesDir, file);
      const content = readFileSync(filepath, 'utf-8');
      const change = parseChangeFile(content, filepath);
      if (change) {
        changes.push({ filepath, change });
      }
    }

    // Sort by timestamp (oldest first)
    changes.sort((a, b) => a.change.timestamp - b.change.timestamp);

    return changes;
  }

  /**
   * Preview the changelog output
   */
  function preview(options: PreviewOptions = {}): string {
    const { format = 'markdown', groupByType = true } = options;
    const changes = list();

    if (changes.length === 0) {
      return format === 'json' ? '[]' : 'No unreleased changes.';
    }

    if (format === 'json') {
      return JSON.stringify(changes.map(c => c.change), null, 2);
    }

    // Markdown format
    if (groupByType) {
      const grouped = new Map<ChangeType, Change[]>();
      for (const { change } of changes) {
        const type = change.breaking ? 'breaking' : change.type;
        if (!grouped.has(type)) {
          grouped.set(type, []);
        }
        grouped.get(type)!.push(change);
      }

      const lines: string[] = [];
      // Order: breaking first, then feat, fix, etc.
      const typeOrder: ChangeType[] = ['breaking', 'feat', 'fix', 'perf', 'refactor', 'docs', 'style', 'test', 'chore'];
      
      for (const type of typeOrder) {
        const typeChanges = grouped.get(type);
        if (!typeChanges || typeChanges.length === 0) continue;

        lines.push(`### ${getTypeLabel(type)}`);
        lines.push('');
        for (const change of typeChanges) {
          let line = `- ${change.summary}`;
          if (change.scope) {
            line = `- **${change.scope}**: ${change.summary}`;
          }
          if (change.issues && change.issues.length > 0) {
            line += ` (${change.issues.join(', ')})`;
          }
          lines.push(line);
        }
        lines.push('');
      }

      return lines.join('\n').trim();
    } else {
      // Flat list
      return changes
        .map(({ change }) => {
          let line = `- ${change.summary}`;
          if (change.scope) {
            line = `- **${change.scope}**: ${change.summary}`;
          }
          return line;
        })
        .join('\n');
    }
  }

  /**
   * Release changes to CHANGELOG.md
   */
  function release(options: ReleaseOptions): { changelog: string; cleared: number } {
    const { version, date = new Date().toISOString().split('T')[0], squashPrerelease } = options;
    const clearAfter = options.clearAfter ?? true;
    const changes = list();

    // Auto-detect prerelease tag from version (e.g., "1.0.0-beta.1" → "beta")
    const prerelease = options.prerelease ?? detectPrerelease(version);

    if (changes.length === 0 && !squashPrerelease) {
      return { changelog: '', cleared: 0 };
    }

    // Generate release section from current changes
    const releaseTitle = prerelease
      ? `## [${version}] - ${date} (${prerelease})`
      : `## [${version}] - ${date}`;
    
    const releaseContent = changes.length > 0 
      ? preview({ format: 'markdown', groupByType: true })
      : '';
    
    let releaseSection = releaseContent 
      ? `${releaseTitle}\n\n${releaseContent}`
      : releaseTitle;

    // Read existing changelog
    let existingChangelog = '';
    if (existsSync(changelogPath)) {
      existingChangelog = readFileSync(changelogPath, 'utf-8');
    }

    // For stable release with squashPrerelease, merge previous prerelease entries
    let prereleaseEntriesToRemove: string[] = [];
    if (!prerelease && squashPrerelease && existingChangelog) {
      const { mergedContent, entriesToRemove } = squashPrereleaseEntries(existingChangelog, releaseContent);
      if (mergedContent) {
        releaseSection = `${releaseTitle}\n\n${mergedContent}`;
      }
      prereleaseEntriesToRemove = entriesToRemove;
    }

    // Write to CHANGELOG.md
    let newChangelog: string;
    if (existingChangelog) {
      // Remove prerelease entries if squashing
      let workingChangelog = existingChangelog;
      for (const entry of prereleaseEntriesToRemove) {
        workingChangelog = workingChangelog.replace(entry, '');
      }
      // Clean up multiple consecutive newlines
      workingChangelog = workingChangelog.replace(/\n{3,}/g, '\n\n');

      // Strategy: Find the best insertion point
      // 1. After [Unreleased] section (if exists)
      // 2. Before first version section
      // 3. At the end

      // Try to find [Unreleased] section and insert after it
      const unreleasedMatch = workingChangelog.match(/## \[Unreleased\][\s\S]*?(?=\n## \[|\n---|\n<!-- |$)/);
      if (unreleasedMatch && unreleasedMatch.index !== undefined) {
        const insertPos = unreleasedMatch.index + unreleasedMatch[0].length;
        newChangelog =
          workingChangelog.slice(0, insertPos) +
          '\n\n' +
          releaseSection +
          '\n' +
          workingChangelog.slice(insertPos);
      } else {
        // No Unreleased section, find first version
        const firstVersionMatch = workingChangelog.match(/\n## \[\d/);
        if (firstVersionMatch && firstVersionMatch.index !== undefined) {
          const insertPos = firstVersionMatch.index;
          newChangelog =
            workingChangelog.slice(0, insertPos) +
            '\n\n' +
            releaseSection +
            workingChangelog.slice(insertPos);
        } else {
          // No existing versions, append to end
          newChangelog = workingChangelog.trimEnd() + '\n\n' + releaseSection + '\n';
        }
      }
    } else {
      // Create new changelog
      newChangelog = (config.changelogHeader || '') + '\n' + releaseSection + '\n';
    }

    // Add version comparison link at the bottom
    if (config.repoUrl) {
      newChangelog = updateVersionLinks(newChangelog, version, config.repoUrl);
    }

    writeFileSync(changelogPath, newChangelog);

    // Clear change files
    const clearedCount = clearAfter ? clear() : 0;

    return { changelog: releaseSection, cleared: clearedCount };
  }

  /**
   * Update version comparison links at the bottom of changelog
   * Format: [1.0.0]: https://github.com/user/repo/compare/v0.9.0...v1.0.0
   */
  function updateVersionLinks(changelog: string, newVersion: string, repoUrl: string): string {
    // Normalize repo URL (remove trailing slash)
    const baseUrl = repoUrl.replace(/\/$/, '');
    
    // Find the links section at the bottom (lines starting with [version]:)
    const linkPattern = /^\[[\d.]+[^\]]*\]:\s*https?:\/\/.+$/gm;
    const existingLinks = changelog.match(linkPattern) || [];
    
    // Extract all versions from changelog headers
    const versionHeaderPattern = /## \[([^\]]+)\]/g;
    const versions: string[] = [];
    let match;
    while ((match = versionHeaderPattern.exec(changelog)) !== null) {
      if (match[1] !== 'Unreleased') {
        versions.push(match[1]);
      }
    }
    
    if (versions.length === 0) {
      return changelog;
    }
    
    // Generate links for all versions
    const links: string[] = [];
    
    // Add Unreleased link if there's an [Unreleased] section
    if (changelog.includes('## [Unreleased]')) {
      links.push(`[Unreleased]: ${baseUrl}/compare/v${versions[0]}...HEAD`);
    }
    
    // Add links for each version (compare with previous)
    for (let i = 0; i < versions.length; i++) {
      const current = versions[i];
      const previous = versions[i + 1];
      
      if (previous) {
        links.push(`[${current}]: ${baseUrl}/compare/v${previous}...v${current}`);
      } else {
        // First version - link to the tag itself
        links.push(`[${current}]: ${baseUrl}/releases/tag/v${current}`);
      }
    }
    
    // Remove existing links section
    let cleanedChangelog = changelog;
    if (existingLinks.length > 0 && existingLinks[0]) {
      // Find where links section starts and remove it
      const firstLinkIndex = changelog.indexOf(existingLinks[0]);
      if (firstLinkIndex !== -1) {
        cleanedChangelog = changelog.slice(0, firstLinkIndex).trimEnd();
      }
    }
    
    // Append new links section
    return cleanedChangelog + '\n\n' + links.join('\n') + '\n';
  }

  /**
   * Find and merge prerelease entries since last stable version
   */
  function squashPrereleaseEntries(changelog: string, currentContent: string): { 
    mergedContent: string; 
    entriesToRemove: string[];
  } {
    // Match prerelease entries: ## [x.y.z-beta.n] - date (tag) or ## [x.y.z-rc.n] - date (tag)
    // Stop when we hit a stable version (no prerelease tag in the title)
    const prereleasePattern = /## \[[^\]]+\] - \d{4}-\d{2}-\d{2} \([^)]+\)\n\n[\s\S]*?(?=\n## \[|$)/g;
    const stablePattern = /## \[\d[^\]]*\] - \d{4}-\d{2}-\d{2}\n/;
    
    const entriesToRemove: string[] = [];
    const allChanges: Map<ChangeType, Set<string>> = new Map();
    
    // Parse current content first
    if (currentContent) {
      parseMarkdownIntoChanges(currentContent, allChanges);
    }
    
    // Find prerelease entries until we hit a stable version
    let match;
    let lastIndex = 0;
    const lines = changelog.split('\n');
    
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      // Check if this is a version header
      if (line.startsWith('## [')) {
        // Check if it's a prerelease (has parenthetical tag like "(beta)")
        if (/## \[[^\]]+\] - \d{4}-\d{2}-\d{2} \([^)]+\)/.test(line)) {
          // Find the full entry (until next ## or end)
          let entryEnd = i + 1;
          while (entryEnd < lines.length && !lines[entryEnd].startsWith('## [')) {
            entryEnd++;
          }
          const entry = lines.slice(i, entryEnd).join('\n');
          entriesToRemove.push(entry);
          
          // Parse content from this entry
          const contentStart = entry.indexOf('\n\n');
          if (contentStart !== -1) {
            parseMarkdownIntoChanges(entry.slice(contentStart + 2), allChanges);
          }
          
          i = entryEnd - 1; // Skip to end of this entry
        } else if (/## \[\d/.test(line)) {
          // Hit a stable version, stop looking
          break;
        }
      }
    }
    
    if (entriesToRemove.length === 0 && !currentContent) {
      return { mergedContent: '', entriesToRemove: [] };
    }
    
    // Generate merged content
    const mergedContent = generateMarkdownFromChanges(allChanges);
    
    return { mergedContent, entriesToRemove };
  }

  /**
   * Parse markdown changelog content into a map of changes
   */
  function parseMarkdownIntoChanges(content: string, changes: Map<ChangeType, Set<string>>): void {
    const typeMap: Record<string, ChangeType> = {
      'Features': 'feat',
      'Bug Fixes': 'fix',
      'Performance': 'perf',
      'Refactoring': 'refactor',
      'Documentation': 'docs',
      'Styles': 'style',
      'Tests': 'test',
      'Chores': 'chore',
      'Breaking Changes': 'breaking',
    };
    
    let currentType: ChangeType | null = null;
    
    for (const line of content.split('\n')) {
      // Check for type header
      const headerMatch = line.match(/^### (.+)$/);
      if (headerMatch) {
        currentType = typeMap[headerMatch[1]] || null;
        if (currentType && !changes.has(currentType)) {
          changes.set(currentType, new Set());
        }
        continue;
      }
      
      // Check for list item
      if (currentType && line.startsWith('- ')) {
        changes.get(currentType)!.add(line);
      }
    }
  }

  /**
   * Generate markdown from changes map
   */
  function generateMarkdownFromChanges(changes: Map<ChangeType, Set<string>>): string {
    const lines: string[] = [];
    const typeOrder: ChangeType[] = ['breaking', 'feat', 'fix', 'perf', 'refactor', 'docs', 'style', 'test', 'chore'];
    
    for (const type of typeOrder) {
      const typeChanges = changes.get(type);
      if (!typeChanges || typeChanges.size === 0) continue;
      
      lines.push(`### ${getTypeLabel(type)}`);
      lines.push('');
      for (const change of typeChanges) {
        lines.push(change);
      }
      lines.push('');
    }
    
    return lines.join('\n').trim();
  }

  /**
   * Clear all change files
   */
  function clear(): number {
    if (!existsSync(changesDir)) {
      return 0;
    }

    const files = readdirSync(changesDir).filter(f => f.endsWith('.md'));
    for (const file of files) {
      rmSync(resolve(changesDir, file));
    }

    return files.length;
  }

  /**
   * Get configuration
   */
  function getConfig(): ChangenotesConfig {
    return config;
  }

  return {
    add,
    list,
    preview,
    release,
    clear,
    getConfig,
  };
}

export type Changenotes = ReturnType<typeof createChangenotes>;
