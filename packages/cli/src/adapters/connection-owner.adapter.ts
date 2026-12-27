import { ExecError, execFileBuffer, type Exec } from './exec.adapter.ts';

/** The other end of a connection to the channel port. */
export interface Peer {
  readonly address: string;
  readonly port: number;
}

/** Where every process of a simulator is started from: `…/CoreSimulator/Devices/<UDID>/data/…`. */
const simulatorPath = /\/CoreSimulator\/Devices\/([0-9A-F-]{36})\//i;

/** How `lsof` writes an address: IPv6 in brackets, and an IPv4 one that came over IPv6 without it. */
function lsofAddress({ address, port }: Peer): string {
  const plain = address.replace(/^::ffff:(?=\d+\.)/i, '');
  return plain.includes(':') ? `[${plain}]:${port}` : `${plain}:${port}`;
}

/**
 * The process whose end of a connection `peer` is, from `lsof -Fpn`: a `p` line for each process,
 * and an `n` line `<own end>-><other end>` for each of its connections. Our own end is listed too,
 * and so may be another program that has the same port number to another address.
 */
function pidOf(output: string, peer: Peer, channelPort: number): string | null {
  const start = `n${lsofAddress(peer)}->`;
  let pid: string | null = null;
  for (const line of output.split('\n')) {
    if (line.startsWith('p')) pid = line.slice(1);
    if (line.startsWith(start) && line.endsWith(`:${channelPort}`)) return pid;
  }
  return null;
}

/** What a program printed; nothing when it failed, as `lsof` and `ps` do when they find nothing. */
async function printed(exec: Exec, file: string, args: readonly string[]): Promise<string> {
  try {
    return (await exec(file, args)).stdout.toString('utf8');
  } catch (error) {
    if (error instanceof ExecError) return '';
    throw error;
  }
}

/** Whose the other end of a connection is. */
export type Owner =
  /** An app on the simulator `udid`. */
  | { readonly kind: 'simulator'; readonly udid: string }
  /** A program that runs on the Mac itself; `command` is what it was started with. */
  | { readonly kind: 'program'; readonly command: string }
  /** macOS does not say: no process of the Mac, or one that is gone. */
  | { readonly kind: 'unknown' };

/** Whose the connection to `channelPort` is. A simulator's apps are processes of the Mac, so macOS knows. */
export async function connectionOwner(
  peer: Peer,
  channelPort: number,
  exec: Exec = execFileBuffer,
): Promise<Owner> {
  const listed = ['-nP', `-iTCP:${peer.port}`, '-sTCP:ESTABLISHED', '-Fpn'];
  const pid = pidOf(await printed(exec, 'lsof', listed), peer, channelPort);
  if (pid === null) return { kind: 'unknown' };
  const ps = await printed(exec, 'ps', ['-ww', '-o', 'command=', '-p', pid]);
  const command = ps.trim();
  if (command === '') return { kind: 'unknown' };
  const udid = simulatorPath.exec(command)?.[1]?.toUpperCase();
  return udid === undefined ? { kind: 'program', command } : { kind: 'simulator', udid };
}
