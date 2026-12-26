import {
  type UseMutationResult,
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  CreateWebhookRequest,
  CreateWebhookResponse,
  GetCommentAccessResponse,
  GetNotificationsResponse,
  UpdateWebhookRequest,
  Webhook,
  WebhookResponse,
} from '@targus/core/browser';

import {
  createWebhook,
  deleteWebhook,
  getCommentAccess,
  getNotifications,
  queryKeys,
  testWebhook,
  updateWebhook,
} from '../../api-client/index.ts';

export function useNotifications(projectId: string): UseQueryResult<GetNotificationsResponse> {
  return useQuery({
    queryKey: queryKeys.notifications(projectId),
    queryFn: () => getNotifications(projectId),
  });
}

/** How long the answer is good for: each read asks GitHub. */
const commentAccessStaleMs = 60_000;

/** Whether targus may comment on pull requests. GitHub can take seconds to say. */
export function useCommentAccess(projectId: string): UseQueryResult<GetCommentAccessResponse> {
  return useQuery({
    queryKey: queryKeys.commentAccess(projectId),
    queryFn: () => getCommentAccess(projectId),
    staleTime: commentAccessStaleMs,
  });
}

/** Changes the webhooks on the page as the server just changed them. */
function useWebhookList(projectId: string) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.notifications(projectId);
  return {
    change: async (edit: (webhooks: Webhook[]) => Webhook[]) => {
      // A read that began before the change would put the old list back.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<GetNotificationsResponse>(
        queryKey,
        (known) => known && { ...known, webhooks: edit(known.webhooks) },
      );
    },
    refresh: () => {
      void queryClient.invalidateQueries({ queryKey });
    },
  };
}

/** Adds a webhook. Its `data` holds the only copy of the secret. */
export function useAddWebhook(
  projectId: string,
): UseMutationResult<CreateWebhookResponse, Error, CreateWebhookRequest> {
  const list = useWebhookList(projectId);
  return useMutation({
    mutationFn: (webhook: CreateWebhookRequest) => createWebhook(projectId, webhook),
    onSuccess: ({ webhook }) => list.change((webhooks) => [...webhooks, webhook]),
    // An answer that got lost may have left a webhook to remove.
    onError: list.refresh,
  });
}

const replaced = (webhook: Webhook) => (webhooks: Webhook[]) =>
  webhooks.map((known) => (known.id === webhook.id ? webhook : known));

/** Changes the name and the events of a webhook. */
export function useEditWebhook(
  projectId: string,
  webhookId: string,
): UseMutationResult<WebhookResponse, Error, UpdateWebhookRequest> {
  const list = useWebhookList(projectId);
  return useMutation({
    mutationFn: (changes: UpdateWebhookRequest) => updateWebhook(projectId, webhookId, changes),
    onSuccess: ({ webhook }) => list.change(replaced(webhook)),
  });
}

/** Sends a test message to the webhook with the id given. Its `lastDelivery` says how that went. */
export function useTestWebhook(
  projectId: string,
): UseMutationResult<WebhookResponse, Error, string> {
  const list = useWebhookList(projectId);
  return useMutation({
    mutationFn: (webhookId: string) => testWebhook(projectId, webhookId),
    onSuccess: ({ webhook }) => list.change(replaced(webhook)),
  });
}

/** Removes the webhook with the id given. */
export function useRemoveWebhook(projectId: string): UseMutationResult<void, Error, string> {
  const list = useWebhookList(projectId);
  return useMutation({
    mutationFn: (webhookId: string) => deleteWebhook(projectId, webhookId),
    onSuccess: (_answer, webhookId) =>
      list.change((webhooks) => webhooks.filter(({ id }) => id !== webhookId)),
    onError: list.refresh,
  });
}
