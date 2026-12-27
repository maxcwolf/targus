import { ChannelServer } from '../adapters/channel-server.ts';
import type { Exec } from '../adapters/exec.adapter.ts';
import {
  describeSimulator,
  iosRuntimes,
  readSimulators,
  type DeviceType,
  type Simulators,
} from '../adapters/simulators.adapter.ts';
import type { ProjectConfig } from '../project-config.ts';
import {
  checkDeviceFamily,
  findDeviceType,
  launchWarning,
  planDevice,
} from '../run/device-plan.ts';
import type { AppPlatforms, PrepareDeps } from '../run/prepare-target.ts';
import { ok, problem, reasonOf, type Check, type Finding } from './check.ts';

type IosSettings = NonNullable<NonNullable<ProjectConfig['platforms']>['ios']>;

/** Xcode itself: the command line tools alone have no simulator. */
export const checkXcode =
  (exec: Exec, platform: NodeJS.Platform): Check =>
  async () => {
    if (platform !== 'darwin') {
      const what = 'an iOS capture needs a Mac with Xcode';
      return problem(what, 'run it on a Mac, or pass --platform web to check the web part only');
    }
    try {
      const { stdout } = await exec('xcodebuild', ['-version']);
      return ok(stdout.toString('utf8').split('\n')[0] ?? 'Xcode');
    } catch (error) {
      const said = reasonOf(error);
      if (/license/i.test(said)) {
        return problem('the Xcode license is not accepted', 'sudo xcodebuild -license accept');
      }
      return problem(
        'Xcode is not installed, or not the one in use',
        'install Xcode from the App Store, then: sudo xcode-select -s /Applications/Xcode.app',
      );
    }
  };

const chooseOne = "devices: ['iPhone 16']";

/** The one simulator an older config names by its UDID, which only one Mac has. */
async function checkUdid(
  udid: string,
  { refusedFrom }: AppPlatforms,
  exec: Exec,
): Promise<Finding> {
  const simulator = await describeSimulator(udid, exec);
  const instead = `name a type instead of a udid in platforms.ios: ${chooseOne}`;
  if (simulator === null) {
    return problem(`this Mac has no simulator ${udid}, which the targus config names`, instead);
  }
  const { name, runtime } = simulator;
  const refused = launchWarning(name, runtime ?? '', refusedFrom);
  return refused === null
    ? ok(`simulator ${name} (${runtime ?? udid})`)
    : problem(refused, instead);
}

/** What to do about an iOS version of the config that does not launch the app. */
function otherRuntime(all: Simulators, type: DeviceType, refusedFrom: number | null): string {
  const { runtime } = planDevice(all, type, { baseline: null, refusedFrom });
  return `set runtime: '${runtime.name}' in platforms.ios, or leave it out`;
}

function checkType(
  all: Simulators,
  name: string,
  { runtime: configured, app = '' }: IosSettings,
  { families, refusedFrom }: AppPlatforms,
): Finding {
  const type = findDeviceType(all, name);
  checkDeviceFamily(app.split('/').at(-1) ?? app, families, type);
  const { runtime, warning } = planDevice(all, type, { configured, refusedFrom, baseline: null });
  if (warning !== null) return problem(warning, otherRuntime(all, type, refusedFrom));
  return ok(`simulator ${type.name} (${runtime.name})`);
}

/** A finding in place of an error, whose text has the advice after a colon. */
function orProblem(check: () => Finding): Finding {
  try {
    return check();
  } catch (error) {
    const [what = '', ...fix] = reasonOf(error).split(/: (?=use |install |set |build )/i);
    return problem(what, fix.length === 0 ? 'choose another one in platforms.ios' : fix.join(': '));
  }
}

/** An iOS version is installed, and with it each simulator the config asks for. */
export function checkSimulators(
  { exec, readAppPlatforms }: Pick<PrepareDeps, 'exec' | 'readAppPlatforms'>,
  config: ProjectConfig | null,
): Check[] {
  const ios = config?.platforms?.ios;
  const listed = readOnce(() => readSimulators(exec));
  const platforms = readOnce(() =>
    ios?.app === undefined
      ? Promise.resolve({ families: null, refusedFrom: null })
      : readAppPlatforms(ios.app, exec),
  );
  const any: Check = async () => {
    if (iosRuntimes(await listed()).length === 0) {
      return problem('no iOS simulator is installed', 'xcodebuild -downloadPlatform iOS');
    }
    if (ios === undefined) return ok('an iOS simulator is installed');
    if (ios.udid !== undefined) return checkUdid(ios.udid, await platforms(), exec);
    return ios.devices === undefined
      ? problem('the targus config names no simulator', `add ${chooseOne} to platforms.ios`)
      : null;
  };
  const each = (ios?.devices ?? []).map(({ name }): Check => async () => {
    const all = await listed();
    if (ios === undefined || iosRuntimes(all).length === 0) return null;
    const runsOn = await platforms();
    return orProblem(() => checkType(all, name, ios, runsOn));
  });
  return [any, ...each];
}

/** `read`, asked once however often its answer is wanted. */
function readOnce<T>(read: () => Promise<T>): () => Promise<T> {
  let answer: Promise<T> | undefined;
  return () => (answer ??= read());
}

/** The process that listens on the port, as `name (pid 123)`. */
async function listenerOn(port: number, exec: Exec): Promise<string | null> {
  const args = ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpc'];
  const listed = await exec('lsof', args).then(
    ({ stdout }) => stdout.toString('utf8'),
    () => '',
  );
  const pid = /^p(\d+)$/m.exec(listed)?.[1];
  const name = /^c(.+)$/m.exec(listed)?.[1];
  return pid === undefined ? null : `${name ?? 'a process'} (pid ${pid})`;
}

/** Nothing else may listen where the app connects: a Metro server with Storybook on does. */
export const checkPort =
  (exec: Exec, port: number): Check =>
  async () => {
    try {
      const server = await ChannelServer.listen(port);
      await server.close();
      return ok(`port ${port} is free`);
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EADDRINUSE')) throw error;
      const owner = (await listenerOn(port, exec)) ?? 'another program';
      const what = `port ${port}, where the app connects to targus, is in use by ${owner}`;
      return problem(what, 'stop it: often a Metro server or another targus run in a terminal');
    }
  };
