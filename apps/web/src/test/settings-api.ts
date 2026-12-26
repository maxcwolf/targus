import {
  CreateProjectTokenRequest,
  defaultMaxDiffPixels,
  DeleteProjectRequest,
  type ProjectSettings,
  type ProjectToken,
  UpdateProjectRequest,
} from '@targus/core/browser';
import { http, type HttpHandler, HttpResponse } from 'msw';

import { project, reviewer } from './fixtures.ts';
import { apiError, server } from './msw.ts';
import { notificationHandlers, type NotificationsState } from './notifications-api.ts';

/** What the stub API answers about `project`'s settings, and what it was asked to change. */
export interface SettingsState extends NotificationsState {
  settings: ProjectSettings;
  readOnlyReason: string | null;
  tokens: ProjectToken[];
  deleted: boolean;
}

const createdAt = '2026-11-01T10:00:00Z';

/** A token as the API lists it: live, made by the reviewer, never used. */
export function projectToken(token: Partial<ProjectToken> & { id: string }): ProjectToken {
  const { login } = reviewer;
  const defaults = { name: token.id, hint: 'a1B2', createdBy: login, createdAt };
  return { ...defaults, lastUsedAt: null, revokedAt: null, ...token };
}

/** The value of the token the stub API makes. */
export const createdToken = 'tgs_test_fedcba9876543210fedcba9876543210';

const one = `*/api/projects/${project.id}`;

function projectHandlers(state: SettingsState): HttpHandler[] {
  const answer = () =>
    HttpResponse.json({
      project: state.settings,
      defaultMaxDiffPixels,
      readOnlyReason: state.readOnlyReason,
    });
  return [
    http.get('*/api/projects', () => {
      const { id, orgId, githubOrg, repo, name, defaultBranch } = state.settings;
      const listed = { id, orgId, githubOrg, repo, name, defaultBranch };
      return HttpResponse.json({ projects: state.deleted ? [] : [listed] });
    }),
    http.get(one, () => (state.deleted ? apiError(404, 'not_found', 'no project') : answer())),
    http.patch(one, async ({ request }) => {
      const { name, defaultBranch, maxDiffPixels, prComments } = UpdateProjectRequest.parse(
        await request.json(),
      );
      state.calls.push([
        'PATCH',
        prComments === undefined ? { name, defaultBranch, maxDiffPixels } : { prComments },
      ]);
      state.settings = {
        ...state.settings,
        ...(name === undefined ? {} : { name }),
        ...(defaultBranch === undefined ? {} : { defaultBranch }),
        ...(maxDiffPixels === undefined ? {} : { maxDiffPixels }),
        ...(prComments === undefined ? {} : { prComments }),
      };
      return answer();
    }),
    http.delete(one, async ({ request }) => {
      state.calls.push(['DELETE', DeleteProjectRequest.parse(await request.json())]);
      state.deleted = true;
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}

function tokenHandlers(state: SettingsState): HttpHandler[] {
  return [
    http.get(`${one}/tokens`, () => HttpResponse.json({ tokens: state.tokens })),
    http.post(`${one}/tokens`, async ({ request }) => {
      const { name } = CreateProjectTokenRequest.parse(await request.json());
      state.calls.push(['POST token', name]);
      const made = projectToken({ id: `token-${name}`, name, hint: createdToken.slice(-4) });
      state.tokens = [made, ...state.tokens];
      return HttpResponse.json({ projectToken: made, token: createdToken }, { status: 201 });
    }),
    http.delete(`${one}/tokens/:tokenId`, ({ params }) => {
      state.calls.push(['DELETE token', params.tokenId]);
      state.tokens = state.tokens.map((token) =>
        token.id === params.tokenId ? { ...token, revokedAt: '2026-11-04T10:00:00Z' } : token,
      );
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}

/** Adds the settings routes to the stub API, for the length of one test. */
export function stubSettingsApi(changes: Partial<SettingsState> = {}): SettingsState {
  const state: SettingsState = {
    settings: { ...project, maxDiffPixels: null, prComments: false, createdAt },
    readOnlyReason: null,
    tokens: [projectToken({ id: 'token-1', name: 'GitHub Actions' })],
    deleted: false,
    webhooks: [],
    commentAccess: { status: 'ready', settingsUrl: null },
    failTestsWith: [],
    calls: [],
    ...changes,
  };
  server.use(...projectHandlers(state), ...tokenHandlers(state), ...notificationHandlers(state));
  return state;
}
