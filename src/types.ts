/**
 * Change types following conventional commits
 */
export type ChangeType = 'feat' | 'fix' | 'perf' | 'refactor' | 'docs' | 'style' | 'test' | 'chore' | 'breaking';

/**
 * A single change entry
 */
export interface Change {
  /** Change type */
  type: ChangeType;
  /** Short summary of the change */
  summary: string;
  /** Optional scope (e.g., 'runtime', 'cli') */
  scope?: string;
  /** Whether this is a breaking change */
  breaking?: boolean;
  /** Related issue numbers */
  issues?: string[];
  /** Timestamp when the change was created */
  timestamp: number;
  /** Unique ID for the change file */
  id: string;
}

/**
 * Configuration options
 */
export interface ChangenotesConfig {
  /** Directory to store change files (default: '.changes') */
  changeDir: string;
  /** Path to the changelog file (default: 'CHANGELOG.md') */
  changelogFile: string;
  /** Allowed change types */
  types: ChangeType[];
  /** Repository URL for generating compare links */
  repoUrl?: string;
  /** Custom header for the changelog */
  changelogHeader?: string;
}

/**
 * Options for adding a change
 */
export interface AddChangeOptions {
  type: ChangeType;
  summary: string;
  scope?: string;
  breaking?: boolean;
  issues?: string[];
}

/**
 * Options for releasing changes
 */
export interface ReleaseOptions {
  /** Version string (any format) */
  version: string;
  /** Release date (default: today) */
  date?: string;
  /** Clear change files after release (default: true) */
  clearAfter?: boolean;
  /** Tag for prerelease (e.g., 'beta', 'rc') */
  prerelease?: string;
  /** 
   * Squash previous beta/prerelease entries into this release.
   * Only applies to stable releases (when prerelease is not set).
   * Will find and merge all prerelease entries since last stable version.
   */
  squashPrerelease?: boolean;
}

/**
 * Options for previewing changes
 */
export interface PreviewOptions {
  /** Output format */
  format?: 'markdown' | 'json';
  /** Group by type */
  groupByType?: boolean;
}

/**
 * Parsed change file
 */
export interface ParsedChangeFile {
  filepath: string;
  change: Change;
}
