import { Hono } from 'hono';

import type { AppEnv } from './app-env.ts';
import { systemObservability, type AppDeps } from './composition.ts';
import { errorHandler, notFoundHandler } from './errors.ts';
import { refuseNul } from './middleware/refuse-nul.ts';
import { requestLogger, type Observability } from './middleware/request-log.ts';
import { requestServices } from './middleware/request-services.ts';
import { securityHeaders } from './middleware/security-headers.ts';
import { adminRoute } from './routes/admin.ts';
import { authRoute } from './routes/auth.ts';
import { buildModulesRoute } from './routes/build-modules.ts';
import { buildStoriesRoute } from './routes/build-stories.ts';
import { buildsRoute } from './routes/builds.ts';
import { buildCommentsRoute, commentsRoute, snapshotCommentsRoute } from './routes/comments.ts';
import { filesRoute } from './routes/files.ts';
import { healthRoute } from './routes/health.ts';
import { imagesRoute } from './routes/images.ts';
import { installationsRoute } from './routes/installations.ts';
import { meRoute } from './routes/me.ts';
import { notificationsRoute } from './routes/notifications.ts';
import { projectSettingsRoute } from './routes/project-settings.ts';
import { projectsRoute } from './routes/projects.ts';
import { projectQuarantineRoute, snapshotQuarantineRoute } from './routes/quarantine.ts';
import { snapshotsRoute } from './routes/snapshots.ts';
import { storybookFilesRoute } from './routes/storybook-files.ts';
import { projectStorybookRoute, storybooksRoute } from './routes/storybooks.ts';

/**
 * The API, built from plain dependencies (ADR 0023): no host type reaches it, so any entry that
 * can build `AppDeps` can serve it. `deps` live as long as the app (once per isolate on the
 * Worker); only the request log, and the services bound to it, are made per request. `observe`
 * supplies request ids, time and the log sink; tests pass fakes and a logger that keeps lines.
 */
export function createApp(
  deps: AppDeps,
  observe: Observability = systemObservability,
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.onError(errorHandler);
  app.notFound(notFoundHandler);
  app.use(requestLogger(observe));
  app.use(securityHeaders);
  app.use('/api/*', refuseNul);
  app.use('/api/*', requestServices(deps, observe));
  app.route('/api/health', healthRoute);
  app.route('/api/admin', adminRoute);
  app.route('/api/auth', authRoute);
  app.route('/api/me', meRoute);
  app.route('/api/projects', projectsRoute);
  app.route('/api/projects', projectSettingsRoute);
  app.route('/api/projects', projectStorybookRoute);
  app.route('/api/projects', notificationsRoute);
  app.route('/api/projects', projectQuarantineRoute);
  app.route('/api/builds', buildsRoute);
  app.route('/api/builds', buildStoriesRoute);
  app.route('/api/builds', buildModulesRoute);
  app.route('/api/builds', buildCommentsRoute);
  app.route('/api/snapshots', snapshotsRoute);
  app.route('/api/snapshots', snapshotCommentsRoute);
  app.route('/api/snapshots', snapshotQuarantineRoute);
  app.route('/api/comments', commentsRoute);
  app.route('/api/images', imagesRoute);
  app.route('/api/installations', installationsRoute);
  app.route('/api/files', filesRoute);
  app.route('/api/storybooks', storybooksRoute);
  app.route('/api/storybook-files', storybookFilesRoute);
  return app;
}
