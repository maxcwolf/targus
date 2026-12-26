import { e2eConfig } from './config.ts';
import { startGitHubStub, stopGitHubStub } from './support/github-stub.ts';

/**
 * Start the GitHub stub the Worker talks to (see playwright.config.ts). Playwright keeps this
 * process alive for the whole run; the returned function stops the stub afterwards.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  // The specs that connect a project to an installation make it `e2e/<name>`.
  const server = await startGitHubStub(e2eConfig.githubStubPort, 'e2e');
  return () => stopGitHubStub(server);
}
