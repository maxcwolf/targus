import {
  type UseMutationResult,
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type {
  CreateProjectTokenResponse,
  GetProjectResponse,
  ListProjectsResponse,
  ListProjectTokensResponse,
  UpdateProjectRequest,
} from '@targus/core/browser';

import {
  ApiRequestError,
  createProjectToken,
  deleteProject,
  getProject,
  listProjectTokens,
  queryKeys,
  revokeProjectToken,
  updateProject,
} from '../../api-client/index.ts';

/** How long what is known of the settings is good for: each read asks GitHub about the reviewer. */
const settingsStaleMs = 60_000;

export function useSettings(projectId: string): UseQueryResult<GetProjectResponse> {
  return useQuery({
    queryKey: queryKeys.projectSettings(projectId),
    queryFn: () => getProject(projectId),
    staleTime: settingsStaleMs,
  });
}

/** Saves the settings named. The project's new name then shows wherever the project is listed. */
export function useSaveSettings(
  projectId: string,
): UseMutationResult<GetProjectResponse, Error, UpdateProjectRequest> {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.projectSettings(projectId);
  return useMutation({
    mutationFn: (changes: UpdateProjectRequest) => updateProject(projectId, changes),
    onSuccess: async (saved) => {
      // A read that began before the save would put the old settings back.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, saved);
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects, exact: true });
    },
  });
}

export function useTokens(projectId: string): UseQueryResult<ListProjectTokensResponse> {
  return useQuery({
    queryKey: queryKeys.projectTokens(projectId),
    queryFn: () => listProjectTokens(projectId),
  });
}

/** Creates a token with the name given. Its `data` holds the only copy of the token. */
export function useCreateToken(
  projectId: string,
): UseMutationResult<CreateProjectTokenResponse, Error, string> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => createProjectToken(projectId, name),
    // After a failure too: an answer that got lost may have left a token to revoke.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projectTokens(projectId) });
    },
  });
}

/** Revokes a token by its id. It leaves the list at once, and comes back as a revoked one. */
export function useRevokeToken(projectId: string): UseMutationResult<void, Error, string> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tokenId: string) => revokeProjectToken(projectId, tokenId),
    onSuccess: (_answer, tokenId) => {
      queryClient.setQueryData<ListProjectTokensResponse>(
        queryKeys.projectTokens(projectId),
        (list) => list && { tokens: list.tokens.filter(({ id }) => id !== tokenId) },
      );
    },
    // After a failure too, since only its answer may have been lost.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projectTokens(projectId) });
    },
  });
}

/** A project that is not there any more is as deleted as it can be: an answer may have been lost. */
async function deleteUnlessGone(projectId: string, repo: string): Promise<void> {
  try {
    await deleteProject(projectId, repo);
  } catch (error) {
    if (!(error instanceof ApiRequestError && error.code === 'not_found')) throw error;
  }
}

/** Deletes the project, given its repository as typed, and leaves for the list of projects. */
export function useDeleteProject(projectId: string): UseMutationResult<void, Error, string> {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (repo: string) => deleteUnlessGone(projectId, repo),
    onSuccess: async () => {
      // A list that was asked for before would bring the project back.
      await queryClient.cancelQueries({ queryKey: queryKeys.projects, exact: true });
      queryClient.setQueryData<ListProjectsResponse>(
        queryKeys.projects,
        (list) => list && { ...list, projects: list.projects.filter(({ id }) => id !== projectId) },
      );
      // Not even a token nobody copied is a reason to stay: it is gone with the project.
      await navigate({ to: '/', ignoreBlocker: true });
      queryClient.removeQueries({ queryKey: queryKeys.project(projectId) });
      // "New project" offers the repository again.
      void queryClient.invalidateQueries({ queryKey: queryKeys.installations });
    },
  });
}
