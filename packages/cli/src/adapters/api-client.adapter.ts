import { setTimeout as delay } from 'node:timers/promises';

import {
  BuildStories,
  CompleteStorybookResponse,
  CreateBuildResponse,
  CurrentProjectResponse,
  FindBaselineResponse,
  isTargusError,
  ListSnapshotsResponse,
  PublishStorybookResponse,
  SkipReviewResponse,
  SubmitResultsResponse,
  UploadFileResponse,
  UploadImageResponse,
  type CreateBuildRequest,
  type FindBaselineRequest,
  type PublishStorybookRequest,
  type SkipReviewRequest,
  type SubmitResultsRequest,
} from '@targus/core';
import { z } from 'zod';

import { formatDuration } from '../duration.ts';
import { defaultRetryPolicy, withRetry, type RetryPolicy } from '../retry.ts';
import type { TargusApi } from '../run/targus-api.ts';
import {
  ApiRequestError,
  errorDetail,
  gaveUp,
  isRetryable,
  redirectError,
  redirectOf,
  statusError,
  transportError,
} from './api-errors.ts';

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** How long one request may take, body included; a multi-MB upload on a slow runner fits. */
export const defaultRequestTimeoutMs = 60_000;

export interface TargusApiClientOptions {
  /** The API's address without a trailing slash, as `targus run` normalizes `--api-url`. */
  readonly baseUrl: string;
  readonly token: string;
  readonly fetch?: Fetch;
  /** Abort a request that has not finished, body included, within this long. */
  readonly timeoutMs?: number;
  /** Retries of idempotent requests on network errors, timeouts, 429 and 5xx. */
  readonly retry?: RetryPolicy;
  /** Waits between retries; injected so tests do not really wait. */
  readonly sleep?: (ms: number) => Promise<void>;
  /** The signal that aborts a request after `ms`; `AbortSignal.timeout` by default. */
  readonly timeoutSignal?: (ms: number) => AbortSignal;
  /** Told about each retry, so the run can print a warning. */
  readonly onRetry?: (message: string) => void;
}

interface ApiRequest {
  readonly method: string;
  readonly route: string;
  readonly body?: RequestInit['body'];
  readonly contentType?: string;
  /**
   * Safe to send twice: uploads are content-addressed, a submission is stored once and a resend
   * of it is answered as a replay (ADR 0031), and a build opened under an idempotency key is
   * opened once (ADR 0027).
   */
  readonly idempotent: boolean;
}

const modulesRoute = (buildId: string): string =>
  `/api/builds/${encodeURIComponent(buildId)}/modules`;

const storiesRoute = (buildId: string): string =>
  `/api/builds/${encodeURIComponent(buildId)}/stories`;

const bytesOf = async (response: Response): Promise<Uint8Array> =>
  new Uint8Array(await response.arrayBuffer());

/**
 * `TargusApi` over HTTP with global `fetch`. Every JSON response is checked with its core schema.
 * Every request has a timeout; idempotent ones are retried with backoff (`retry`).
 */
export class TargusApiClient implements TargusApi {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetch: Fetch;
  private readonly timeoutMs: number;
  private readonly retry: RetryPolicy;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly timeoutSignal: (ms: number) => AbortSignal;
  private readonly onRetry: (message: string) => void;

  constructor(options: TargusApiClientOptions) {
    this.baseUrl = options.baseUrl;
    this.token = options.token;
    this.fetch = options.fetch ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? defaultRequestTimeoutMs;
    this.retry = options.retry ?? defaultRetryPolicy;
    this.sleep = options.sleep ?? ((ms) => delay(ms));
    this.timeoutSignal = options.timeoutSignal ?? ((ms) => AbortSignal.timeout(ms));
    this.onRetry = options.onRetry ?? (() => undefined);
  }

  async currentProject(): Promise<CurrentProjectResponse> {
    const request = { method: 'GET', route: '/api/projects/current', idempotent: true };
    return this.send(request, (response) => parse(request, response, CurrentProjectResponse));
  }

  /**
   * Retried when the request carries an idempotency key, as `targus run`'s always does: the
   * server answers every attempt with the build the first one opened (ADR 0027). Without a key
   * each POST opens a new build, so a retry could leave a stray one behind; it is sent once.
   */
  async createBuild(request: CreateBuildRequest): Promise<CreateBuildResponse> {
    const idempotent = request.idempotencyKey !== undefined;
    const send = { method: 'POST', route: '/api/builds', idempotent };
    return this.json(send, request, CreateBuildResponse);
  }

  /** Retried: it stores nothing. */
  async findBaseline(request: FindBaselineRequest): Promise<FindBaselineResponse> {
    const send = { method: 'POST', route: '/api/builds/baseline', idempotent: true };
    return this.json(send, request, FindBaselineResponse);
  }

  async getModules(buildId: string): Promise<Uint8Array> {
    const request = { method: 'GET', route: modulesRoute(buildId), idempotent: true };
    return this.send(request, bytesOf);
  }

  async putModules(buildId: string, modules: Uint8Array): Promise<void> {
    const body = new Uint8Array(modules);
    const request = { method: 'PUT', route: modulesRoute(buildId), body, idempotent: true };
    await this.send({ ...request, contentType: 'application/gzip' }, bytesOf);
  }

  async getBuildStories(buildId: string): Promise<BuildStories> {
    const request = { method: 'GET', route: storiesRoute(buildId), idempotent: true };
    return this.send(request, (response) => parse(request, response, BuildStories));
  }

  /** Retried: it replaces what the build had. */
  async putBuildStories(buildId: string, stories: BuildStories): Promise<void> {
    const send = { method: 'PUT', route: storiesRoute(buildId), idempotent: true };
    await this.json(send, stories, UploadFileResponse);
  }

  async uploadImage(hash: string, png: Uint8Array): Promise<UploadImageResponse> {
    return this.putPng(`/api/images/${hash}`, png);
  }

  async uploadThumbnail(hash: string, png: Uint8Array): Promise<UploadImageResponse> {
    return this.putPng(`/api/images/${hash}/thumbnail`, png);
  }

  async getImage(hash: string): Promise<Uint8Array> {
    const request = { method: 'GET', route: `/api/images/${hash}`, idempotent: true };
    return this.send(request, bytesOf);
  }

  /**
   * Retried: the server stores results only while the build is open, and answers a resend of
   * the body that completed it as it answered the first (ADR 0031), so a retry after a lost
   * response ends the run normally. Each attempt sends the same serialized body.
   */
  async submitResults(
    buildId: string,
    request: SubmitResultsRequest,
  ): Promise<SubmitResultsResponse> {
    const route = `/api/builds/${encodeURIComponent(buildId)}/results`;
    return this.json({ method: 'POST', route, idempotent: true }, request, SubmitResultsResponse);
  }

  async listSnapshots(buildId: string): Promise<ListSnapshotsResponse> {
    const route = `/api/builds/${encodeURIComponent(buildId)}/snapshots`;
    const request = { method: 'GET', route, idempotent: true };
    return this.send(request, (response) => parse(request, response, ListSnapshotsResponse));
  }

  /** Retried: a second status with the same words replaces the first. */
  async skipReview(request: SkipReviewRequest): Promise<SkipReviewResponse> {
    const send = { method: 'POST', route: '/api/builds/skip', idempotent: true };
    return this.json(send, request, SkipReviewResponse);
  }

  /** Retried: the same files for the same commit and branch are the same Storybook (ADR 0052). */
  async publishStorybook(request: PublishStorybookRequest): Promise<PublishStorybookResponse> {
    const send = { method: 'POST', route: '/api/storybooks', idempotent: true };
    return this.json(send, request, PublishStorybookResponse);
  }

  async uploadFile(hash: string, bytes: Uint8Array): Promise<UploadFileResponse> {
    const request = {
      method: 'PUT',
      route: `/api/files/${hash}`,
      body: new Uint8Array(bytes),
      contentType: 'application/octet-stream',
      idempotent: true,
    };
    return this.send(request, (response) => parse(request, response, UploadFileResponse));
  }

  async completeStorybook(storybookId: string): Promise<CompleteStorybookResponse> {
    const route = `/api/storybooks/${encodeURIComponent(storybookId)}/complete`;
    const request = { method: 'POST', route, idempotent: true };
    return this.send(request, (response) => parse(request, response, CompleteStorybookResponse));
  }

  private async putPng(route: string, png: Uint8Array): Promise<UploadImageResponse> {
    const body = new Uint8Array(png);
    const request = { method: 'PUT', route, body, contentType: 'image/png', idempotent: true };
    return this.send(request, (response) => parse(request, response, UploadImageResponse));
  }

  private async json<T>(
    request: Omit<ApiRequest, 'body' | 'contentType'>,
    body: unknown,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const withBody = { ...request, body: JSON.stringify(body), contentType: 'application/json' };
    return this.send(withBody, (response) => parse(request, response, schema));
  }

  private async send<T>(request: ApiRequest, read: (response: Response) => Promise<T>) {
    if (!request.idempotent) return this.attempt(request, read, 1);
    return withRetry((attempt) => this.attempt(request, read, attempt), this.retry, {
      sleep: this.sleep,
      isRetryable,
      onRetry: (error, next, delayMs) => {
        const what = error instanceof Error ? error.message : String(error);
        const attempts = `attempt ${next} of ${this.retry.attempts}`;
        this.onRetry(`warning: ${what}; retrying in ${formatDuration(delayMs)} (${attempts})`);
      },
      onGiveUp: gaveUp,
    });
  }

  /** One try: the response read with `read` inside the timeout, failures as `ApiRequestError`. */
  private async attempt<T>(
    request: ApiRequest,
    read: (response: Response) => Promise<T>,
    attempt: number,
  ): Promise<T> {
    const { method, route, body, contentType } = request;
    const headers: Record<string, string> = { authorization: `Bearer ${this.token}` };
    if (contentType !== undefined) headers['content-type'] = contentType;
    const signal = this.timeoutSignal(this.timeoutMs);
    try {
      // `fetch` would follow a redirect without the token, and the 401 would blame the token.
      const redirect = 'manual';
      const init = {
        method,
        headers,
        signal,
        redirect,
        ...(body == null ? {} : { body }),
      } as const;
      const url = `${this.baseUrl}${route}`;
      const response = await this.fetch(url, init);
      const location = redirectOf(response, url);
      if (location !== null) throw redirectError(request, this.baseUrl, location);
      if (!response.ok) {
        throw statusError(request, response.status, await errorDetail(response), attempt);
      }
      return await read(response);
    } catch (error) {
      if (isTargusError(error)) throw error;
      const timeout = signal.aborted ? formatDuration(this.timeoutMs) : null;
      throw transportError(request, this.baseUrl, timeout, error);
    }
  }
}

async function parse<T>(
  { method, route }: Pick<ApiRequest, 'method' | 'route'>,
  response: Response,
  schema: z.ZodType<T>,
): Promise<T> {
  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch (error) {
    throw new ApiRequestError('internal', `${method} ${route} returned invalid JSON`, {
      cause: error,
    });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const detail = z.prettifyError(parsed.error);
    throw new ApiRequestError(
      'internal',
      'this CLI and the targus server do not match: upgrade the older one\n' +
        `${method} ${route} returned an unexpected body:\n${detail}`,
    );
  }
  return parsed.data;
}
