import { CreateWebhookRequest, UpdateWebhookRequest } from '@targus/core';
import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { sessionAuth } from '../middleware/auth.ts';
import { jsonBody } from '../middleware/json-body.ts';

/**
 * `/api/projects/:id/notifications` and `/webhooks`: where the project's messages go, behind the
 * session. As with the other settings, members of the org read and whoever can push changes.
 */
export const notificationsRoute = new Hono<AppEnv>()
  .get('/:id/notifications', sessionAuth, async (c) =>
    c.json(await c.var.services.getNotifications(c.var.reviewer, c.req.param('id'))),
  )
  .get('/:id/notifications/comment-access', sessionAuth, async (c) =>
    c.json(await c.var.services.getCommentAccess(c.var.reviewer, c.req.param('id'))),
  )
  .post('/:id/webhooks', sessionAuth, async (c) => {
    const request = await jsonBody(c, CreateWebhookRequest);
    const { services, reviewer } = c.var;
    return c.json(await services.createWebhook(reviewer, c.req.param('id'), request), 201);
  })
  .patch('/:id/webhooks/:webhookId', sessionAuth, async (c) => {
    const changes = await jsonBody(c, UpdateWebhookRequest);
    const { id, webhookId } = c.req.param();
    return c.json(await c.var.services.updateWebhook(c.var.reviewer, id, webhookId, changes));
  })
  .delete('/:id/webhooks/:webhookId', sessionAuth, async (c) => {
    const { id, webhookId } = c.req.param();
    await c.var.services.deleteWebhook(c.var.reviewer, id, webhookId);
    return c.body(null, 204);
  })
  .post('/:id/webhooks/:webhookId/test', sessionAuth, async (c) => {
    const { id, webhookId } = c.req.param();
    return c.json(await c.var.services.testWebhook(c.var.reviewer, id, webhookId));
  });
