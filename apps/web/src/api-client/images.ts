/** The URL of a content-addressed image, whose bytes never change. */
export function imageUrl(hash: string): string {
  return `/api/images/${encodeURIComponent(hash)}`;
}

/**
 * The URL of a small version of an image that the project uploaded, for lists of many (ADR 0068).
 * The server answers with the image itself when it has no thumbnail of it.
 */
export function thumbnailUrl(projectId: string, hash: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/images/${encodeURIComponent(hash)}/thumbnail`;
}
