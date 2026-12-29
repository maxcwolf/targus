import { elapsedMs } from '../capture/capture-story.ts';
import { interruptible } from '../capture/interrupt.ts';
import { clearCapture } from '../capture/manifest.ts';
import { captureDepsFor, type CaptureCommandDeps } from './capture-deps.ts';
import { DeviceCapture, type DeviceOptions } from './capture-device.ts';
import { iosPlatform } from './native-platform.ts';
import { SimulatorPool, type Station } from './simulator-pool.ts';

/** A device to capture, and who wants to know when it is. */
export interface DeviceRequest {
  readonly options: DeviceOptions;
  /** What its lines start with, when there are several devices. */
  readonly label?: string;
  /**
   * Called once its simulators have been given back: with null when `options.out` holds the capture,
   * else with why it does not. The next device waits for it, unless several run at once.
   */
  readonly ended: (error: Error | null) => Promise<void>;
}

/** How fast a simulator that has finished setting itself up answers with a screenshot. */
const promptMs = 1000;
const setUpLimitMs = 3 * 60_000;
const setUpPauseMs = 2000;

const toError = (caught: unknown): Error =>
  caught instanceof Error ? caught : new Error(String(caught));

function inRounds<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, round) =>
    items.slice(round * size, (round + 1) * size),
  );
}

/**
 * Whether two screenshots in a row came promptly before `isLate`. One that fails is one of a
 * simulator that is not ready either: waiting is only a help, so it ends no capture.
 */
async function becomesPrompt(
  { driver }: Station,
  { clock, sleep }: CaptureCommandDeps,
  isLate: () => boolean,
): Promise<boolean> {
  for (let prompt = 0; prompt < 2;) {
    if (isLate()) return false;
    const asked = clock.now();
    const isTaken = await driver.screenshot().then(
      () => true,
      () => false,
    );
    if (isTaken && elapsedMs(clock, asked) < promptMs) {
      prompt += 1;
    } else {
      prompt = 0;
      await sleep(setUpPauseMs);
    }
  }
  return true;
}

/**
 * A simulator that was just created is busy for minutes, and slows down the others so much that
 * their stories time out. One that captures alone gets by.
 */
async function waitForNew(
  stations: readonly Station[],
  { deps, stop }: Pick<Round, 'deps' | 'stop'>,
): Promise<void> {
  const fresh = stations.filter(({ isNew }) => isNew);
  if (fresh.length === 0 || stations.length < 2) return;
  deps.log('waiting for new simulators to finish setting up');
  const started = deps.clock.now();
  const isLate = (): boolean => elapsedMs(deps.clock, started) > setUpLimitMs;
  for (const station of fresh) {
    const isPrompt = await becomesPrompt(station, deps, () => stop.aborted || isLate());
    stop.throwIfAborted();
    if (isPrompt) continue;
    deps.log('warning: new simulators are still slow: captures can be slow or unstable this time');
    return;
  }
}

interface Round {
  readonly pool: SimulatorPool;
  readonly deps: CaptureCommandDeps;
  readonly stop: AbortSignal;
}

/** A device whose simulators run; `failure` says why they do not. */
interface Started {
  readonly request: DeviceRequest;
  readonly capture: DeviceCapture;
  failure: Error | null;
}

/** Start every simulator of the round, one at a time, before any of them captures. */
async function startRound(
  requests: readonly DeviceRequest[],
  { pool, deps, stop }: Round,
): Promise<Started[]> {
  const started: Started[] = [];
  for (const request of requests) {
    const { options, label } = request;
    const own =
      label === undefined
        ? deps
        : {
            ...deps,
            log: (line: string) => {
              deps.log(`[${label}] ${line}`);
            },
          };
    const share = Math.max(1, Math.floor((options.simulators ?? 1) / requests.length));
    const device: Started = {
      request,
      capture: new DeviceCapture(options, pool, own, stop),
      failure: null,
    };
    started.push(device);
    await device.capture.start(share).catch((error: unknown) => {
      device.failure = toError(error);
    });
    stop.throwIfAborted();
    // The others of the round are not to wait for its shutdown, nor to be slowed down by it.
    if (device.failure !== null) await device.capture.close();
  }
  await waitForNew(
    started.filter(({ failure }) => failure === null).flatMap(({ capture }) => capture.stations),
    { deps, stop },
  );
  return started;
}

async function finishDevice({ request, capture, failure }: Started, stop: AbortSignal) {
  let error = failure;
  try {
    if (error === null) await capture.capture();
  } catch (caught) {
    error = toError(caught);
  }
  // Whoever stopped the run gives everything back, and tells.
  stop.throwIfAborted();
  await capture.close();
  await request.ended(error);
}

/**
 * Capture devices of one platform on one channel port (ADR 0069): one after the other, or with `--simulators` as
 * many at once as it says. A device that fails does not stop the others. Rejects only when nothing
 * can be captured: the port is taken, or somebody stopped the run. Every simulator is given back
 * however it ends.
 */
export async function captureDevices(
  requests: readonly DeviceRequest[],
  deps: CaptureCommandDeps = captureDepsFor(requests[0]?.options),
): Promise<void> {
  const [first] = requests;
  if (first === undefined) return;
  const { port, host, connectTimeout, simulators = 1 } = first.options;
  const { device } = deps.platform ?? iosPlatform;
  for (const { options } of requests) await clearCapture(options.out);
  // Before a simulator is touched, so that the app finds the server on its first attempt, and a
  // second run on the same port stops here.
  const channelPort = await deps.openPort({
    ...{ port, host, connectTimeoutMs: connectTimeout, warn: deps.log },
  });
  const ended = new AbortController();
  const pool = new SimulatorPool(channelPort, deps, ended.signal);
  await interruptible({
    ...(deps.signals === undefined ? {} : { signals: deps.signals }),
    onStop: () => {
      deps.log(`stopping: putting the ${device} back as it was (press Ctrl-C again to stop now)`);
    },
    cleanUp: () => {
      ended.abort(new Error('the run has ended'));
      return pool.close();
    },
    work: async (stop) => {
      for (const round of inRounds(requests, simulators)) {
        const started = await startRound(round, { pool, deps, stop });
        await Promise.all(started.map((device) => finishDevice(device, stop)));
      }
    },
  });
}
