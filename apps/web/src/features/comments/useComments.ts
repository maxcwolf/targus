import {
  type Mutation,
  type QueryClient,
  type QueryKey,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  BuildCommentsResponse,
  CommentThread,
  CommentThreadResponse,
  ListCommentsResponse,
} from '@targus/core/browser';

import { isCommentsKey, listComments, queryKeys } from '../../api-client/index.ts';
import { readDraft, writeDraft } from '../../components/drafts.ts';
import {
  type ChangeContext,
  type CommentChange,
  type PendingChange,
  type SentChange,
  subjectOf,
  withPending,
} from './changes.ts';
import { storeChange } from './store-change.ts';

/** A change the API did not take, or whose answer was lost. */
export interface FailedChange {
  readonly id: number;
  readonly change: CommentChange;
  readonly error: Error;
}

/** Of every change to a comment made from a page of the build. */
const mutationKey = (buildId: string) => ['comments', buildId];

const changeOf = (mutation: Mutation): SentChange | undefined =>
  mutation.state.variables as SentChange | undefined;

const isAboutComments = ({ queryKey }: { readonly queryKey: QueryKey }): boolean =>
  isCommentsKey(queryKey);

/** Puts a thread as the API answered it wherever it is cached: builds after its own show it too. */
function showThread(
  queryClient: QueryClient,
  buildId: string,
  snapshotId: string,
  thread: CommentThread,
): void {
  queryClient.setQueriesData<ListCommentsResponse>(
    { predicate: (query) => isAboutComments(query) && query.queryKey.length === 4 },
    (list) =>
      list && { threads: list.threads.map((other) => (other.id === thread.id ? thread : other)) },
  );
  queryClient.setQueryData<ListCommentsResponse>(queryKeys.threads(buildId, snapshotId), (list) =>
    list && list.threads.every(({ id }) => id !== thread.id)
      ? { threads: [...list.threads, thread] }
      : list,
  );
}

/**
 * Gives the reviewer back a text that was not stored, before whatever they have typed since. The box of
 * an edit opens with the text it is about, so what is in one that was opened since stays as it is.
 */
function restoreDraft(change: CommentChange): void {
  if (change.kind === 'resolve') return;
  const typed = readDraft(subjectOf(change));
  if (typed === null || typed.trim() === '') writeDraft(subjectOf(change), change.body);
  else if (change.kind !== 'edit') writeDraft(subjectOf(change), `${change.body}\n\n${typed}`);
}

/** The change with what its sending has to know: what was there before, and whether it failed before. */
function toSend(queryClient: QueryClient, buildId: string, change: CommentChange): SentChange {
  const failed = queryClient
    .getMutationCache()
    .findAll({ mutationKey: mutationKey(buildId), status: 'error' })
    .map(changeOf)
    .find((other) => other && subjectOf(other) === subjectOf(change));
  const again = failed !== undefined && 'body' in failed && 'body' in change;
  if (again && failed.body === change.body) return { ...change, known: failed.known, again };
  const list = queryClient.getQueryData<ListCommentsResponse>(
    queryKeys.threads(buildId, change.snapshotId),
  );
  const known = list?.threads.flatMap(({ comments }) => comments.map(({ id }) => id));
  return { ...change, known, again: false };
}

/** Forgets the build's settled changes that `isOver` picks. */
function forget(
  queryClient: QueryClient,
  buildId: string,
  isOver: (mutation: Mutation) => boolean,
): void {
  const cache = queryClient.getMutationCache();
  const over = cache.findAll({
    mutationKey: mutationKey(buildId),
    predicate: (mutation) => mutation.state.status !== 'pending' && isOver(mutation),
  });
  for (const mutation of over) cache.remove(mutation);
}

/**
 * Makes a change: the page shows it at once (`useThreads`), and takes it back if the API refuses it.
 * The text is then a draft again, and the failure stays listed until it is dismissed or the
 * reviewer tries again, wherever in the build they are by then.
 */
export function useChangeComments(
  buildId: string,
  userId: string,
): (change: CommentChange) => void {
  const queryClient = useQueryClient();
  const { mutate } = useMutation<CommentThreadResponse, Error, SentChange>({
    mutationKey: mutationKey(buildId),
    // One after the other, so that replies are stored in the order they were written.
    scope: { id: `comments-${buildId}` },
    // Never collected: a failure stays listed. `forget` drops the rest.
    gcTime: Infinity,
    mutationFn: (change) => storeChange(change, userId),
    // What was being read from before the change would hide it again.
    onMutate: () => queryClient.cancelQueries({ predicate: isAboutComments }),
    onSuccess: ({ thread }, { snapshotId }) => {
      showThread(queryClient, buildId, snapshotId, thread);
    },
    onError: (_error, change) => {
      restoreDraft(change);
    },
    onSettled: () => {
      // Read again after the last one: before that, the answer could have what is still shown as sent.
      if (queryClient.isMutating({ mutationKey: mutationKey(buildId) }) > 1) return;
      void queryClient.invalidateQueries({ predicate: isAboutComments });
    },
  });
  return (change) => {
    const subject = subjectOf(change);
    const sent = toSend(queryClient, buildId, change);
    forget(queryClient, buildId, (mutation) => {
      const before = changeOf(mutation);
      return mutation.state.status === 'success' || (before && subjectOf(before)) === subject;
    });
    if (change.kind !== 'resolve') writeDraft(subject, null);
    mutate(sent);
  };
}

/** The changes that failed on any page of the build, oldest first, and a way to dismiss one. */
export function useFailedChanges(buildId: string): {
  readonly failures: readonly FailedChange[];
  readonly dismiss: (failure: FailedChange) => void;
} {
  const queryClient = useQueryClient();
  const failed = useMutationState({
    filters: { mutationKey: mutationKey(buildId), status: 'error' },
    select: (mutation) => {
      const { error } = mutation.state;
      const change = changeOf(mutation);
      return change && error ? { id: mutation.mutationId, change, error } : undefined;
    },
  });
  return {
    failures: failed.filter((failure) => failure !== undefined),
    dismiss: ({ id }) => {
      forget(queryClient, buildId, ({ mutationId }) => mutationId === id);
    },
  };
}

/** The threads of a snapshot, the changes under way included; undefined until they have loaded. */
export function useThreads(snapshotId: string, context: ChangeContext) {
  const buildId = context.build.id;
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.threads(buildId, snapshotId),
    queryFn: () => listComments(snapshotId),
    // Most stories have no comments, and the counts already say so.
    placeholderData: () => {
      const counts = queryClient.getQueryData<BuildCommentsResponse>(queryKeys.comments(buildId));
      const isNone = counts?.snapshots.every((count) => count.snapshotId !== snapshotId);
      return isNone === true ? { threads: [] } : undefined;
    },
  });
  const pending = useMutationState<PendingChange | undefined>({
    filters: { mutationKey: mutationKey(buildId), status: 'pending' },
    select: (mutation) => {
      const change = changeOf(mutation);
      const { submittedAt } = mutation.state;
      return change && { id: mutation.mutationId, sentAt: submittedAt, change };
    },
  }).filter((one) => one?.change.snapshotId === snapshotId) as PendingChange[];
  return {
    threads: query.data && withPending(query.data.threads, pending, context),
    error: query.error,
    retry: query.refetch,
  };
}
