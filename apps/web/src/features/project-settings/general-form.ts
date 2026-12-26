import {
  BranchName,
  maxAllowedDiffPixels,
  type ProjectSettings,
  type UpdateProjectRequest,
} from '@targus/core/browser';

/** The general settings as text, which is what the form edits. */
export interface GeneralFields {
  readonly name: string;
  readonly defaultBranch: string;
  /** Empty for the server's default. */
  readonly maxDiffPixels: string;
}

export type FieldErrors = Partial<Record<keyof GeneralFields, string>>;

export function fieldsOf(project: ProjectSettings): GeneralFields {
  const { name, defaultBranch, maxDiffPixels } = project;
  return { name, defaultBranch, maxDiffPixels: maxDiffPixels?.toString() ?? '' };
}

/** The settings that `fields` changes, or null when it changes none. Only for fields without errors. */
export function changesIn(
  fields: GeneralFields,
  project: ProjectSettings,
): UpdateProjectRequest | null {
  const name = fields.name.trim();
  const defaultBranch = fields.defaultBranch.trim();
  const pixels = fields.maxDiffPixels.trim();
  const maxDiffPixels = pixels === '' ? null : Number(pixels);
  const changes = {
    ...(name === project.name ? {} : { name }),
    ...(defaultBranch === project.defaultBranch ? {} : { defaultBranch }),
    ...(maxDiffPixels === project.maxDiffPixels ? {} : { maxDiffPixels }),
  };
  return Object.keys(changes).length === 0 ? null : changes;
}

function isPixelLimit(text: string): boolean {
  return text === '' || (/^\d+$/.test(text) && Number(text) <= maxAllowedDiffPixels);
}

function branchError(branch: string): FieldErrors {
  if (branch.trim() === '') return { defaultBranch: 'Enter a branch.' };
  if (BranchName.safeParse(branch).success) return {};
  return { defaultBranch: 'No branch can have this name. Enter it alone, such as “main”.' };
}

/** What is wrong with each field; empty when they can be saved. */
export function errorsIn(fields: GeneralFields): FieldErrors {
  return {
    ...(fields.name.trim() === '' ? { name: 'Enter a name.' } : {}),
    ...branchError(fields.defaultBranch),
    ...(isPixelLimit(fields.maxDiffPixels.trim())
      ? {}
      : {
          maxDiffPixels: `Enter a whole number from 0 to ${maxAllowedDiffPixels}, or nothing for the default.`,
        }),
  };
}
