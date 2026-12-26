import type { NewProjectToken, Project } from './project-repository.ts';

/** A stored project token, as a list shows it. */
export interface ProjectTokenRecord {
  readonly id: string;
  readonly name: string;
  /** Null for a token made before hints were kept. */
  readonly hint: string | null;
  /** The login of the reviewer who made it; null for one made with the admin token. */
  readonly createdBy: string | null;
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
  readonly revokedAt: Date | null;
}

/** A token that authenticates, and the project it belongs to. */
export interface LiveToken {
  readonly id: string;
  readonly lastUsedAt: Date | null;
  readonly project: Project;
}

/** `project_tokens`: what CI publishes builds with. Only a token's SHA-256 is stored. */
export interface ProjectTokenRepository {
  create(projectId: string, token: NewProjectToken, at: Date): Promise<void>;
  /** The token with this hash, unless it was revoked or its project was deleted. */
  findLive(tokenHash: string): Promise<LiveToken | null>;
  /** Every token of the project, revoked ones included, newest first. */
  list(projectId: string): Promise<ProjectTokenRecord[]>;
  /**
   * Revoke one token; a token revoked before keeps its time. False when the project has no such
   * token.
   */
  revoke(projectId: string, tokenId: string, at: Date): Promise<boolean>;
  revokeAll(projectId: string, at: Date): Promise<void>;
  markUsed(tokenId: string, at: Date): Promise<void>;
}
