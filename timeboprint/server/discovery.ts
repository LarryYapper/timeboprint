import dgram from 'node:dgram';
import os from 'node:os';
import type { NetworkInfoResponse } from '../shared/types.ts';

export const DISCOVERY_PORT = 5174;

export interface DiscoveryReplyPayload {
  app: 'timeboprint';
  name: string;
  port: number;
  version: string;
  lanIps: string[];
  tailscaleIp: string | null;
}

export interface DetectedNetworkAddresses {
  lanIps: string[];
  tailscaleIp: string | null;
}

export interface DiscoveryResponderOptions {
  httpPort: number;
  version: string;
  hostname?: string;
  discoveryPort?: number;
  bindAddress?: string;
  getInterfaces?: () => NodeJS.Dict<os.NetworkInterfaceInfo[]>;
}

export interface DiscoveryResponder {
  readonly port: number | null;
  readonly active: boolean;
  readonly ready: Promise<boolean>;
  close(): Promise<void>;
}

const VIRTUAL_IFACE_RE =
  /vethernet|wsl|hyper-v|docker|vmware|virtualbox|vbox|loopback|tap|tun|bridge|zerotier/i;
const TAILSCALE_IFACE_RE = /tailscale/i;

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0], nums[1], nums[2], nums[3]];
}

/** True when `ip` belongs to the Tailscale CGNAT range 100.64.0.0/10 (100.64.0.0 – 100.127.255.255). */
export function isTailscaleIp(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return false;
  return octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127;
}

/** True when `ip` is an IPv4 link-local APIPA address (169.254.0.0/16). */
export function isLinkLocalIp(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return false;
  return octets[0] === 169 && octets[1] === 254;
}

function lanSubnetPriority(ip: string): number {
  const octets = parseIpv4Octets(ip);
  if (!octets) return 99;
  const [a, b] = octets;
  if (a === 192 && b === 168) return 0;
  if (a === 10) return 1;
  if (a === 172 && b >= 16 && b <= 31) return 2;
  return 3;
}

export function isLanBindHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  if (!normalized) return false;
  if (normalized === 'localhost' || normalized === '::1' || normalized === '127.0.0.1') {
    return false;
  }
  if (normalized.startsWith('127.')) return false;
  return true;
}

export function resolveListenHost(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.HOST?.trim();
  if (explicit) return explicit;
  const lanFlag = env.TIMEBOPRINT_LAN_ACCESS?.trim().toLowerCase();
  if (lanFlag === '0' || lanFlag === 'false') return 'localhost';
  return '0.0.0.0';
}

export function detectNetworkAddresses(
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces(),
): DetectedNetworkAddresses {
  const lanCandidates: Array<{ ip: string; ifaceName: string; isVirtual: boolean }> = [];
  const tailscaleCandidates: Array<{ ip: string; prefersIface: boolean }> = [];
  const seenLan = new Set<string>();
  const seenTailscale = new Set<string>();

  for (const [ifaceName, entries] of Object.entries(interfaces)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (!entry || entry.internal) continue;
      const family = String(entry.family);
      if (family !== 'IPv4' && family !== '4') continue;
      const ip = entry.address?.trim();
      if (!ip) continue;
      const octets = parseIpv4Octets(ip);
      if (!octets) continue;
      if (octets[0] === 127 || ip === '0.0.0.0' || isLinkLocalIp(ip)) continue;

      if (isTailscaleIp(ip)) {
        if (!seenTailscale.has(ip)) {
          seenTailscale.add(ip);
          tailscaleCandidates.push({
            ip,
            prefersIface: TAILSCALE_IFACE_RE.test(ifaceName),
          });
        }
      } else if (!seenLan.has(ip)) {
        seenLan.add(ip);
        lanCandidates.push({
          ip,
          ifaceName,
          isVirtual: VIRTUAL_IFACE_RE.test(ifaceName),
        });
      }
    }
  }

  lanCandidates.sort((a, b) => {
    if (a.isVirtual !== b.isVirtual) return a.isVirtual ? 1 : -1;
    const subnetDiff = lanSubnetPriority(a.ip) - lanSubnetPriority(b.ip);
    if (subnetDiff !== 0) return subnetDiff;
    return a.ip.localeCompare(b.ip);
  });

  tailscaleCandidates.sort((a, b) => {
    if (a.prefersIface !== b.prefersIface) return a.prefersIface ? -1 : 1;
    return a.ip.localeCompare(b.ip);
  });

  return {
    lanIps: lanCandidates.map((c) => c.ip),
    tailscaleIp: tailscaleCandidates[0]?.ip ?? null,
  };
}

export function buildNetworkInfo(opts: {
  port: number;
  host?: string;
  hostname?: string;
  discoveryPort?: number;
  interfaces?: NodeJS.Dict<os.NetworkInterfaceInfo[]>;
}): NetworkInfoResponse {
  const { lanIps, tailscaleIp } = detectNetworkAddresses(opts.interfaces);
  const host = opts.host ?? resolveListenHost();
  const port = opts.port;
  const discoveryPort = opts.discoveryPort ?? DISCOVERY_PORT;
  const hostname = opts.hostname ?? os.hostname();

  return {
    port,
    hostname,
    lanAccessEnabled: isLanBindHost(host),
    lanIps,
    lanUrls: lanIps.map((ip) => `http://${ip}:${port}`),
    tailscaleIp,
    tailscaleUrl: tailscaleIp ? `http://${tailscaleIp}:${port}` : null,
    discoveryPort,
  };
}

export function isDiscoveryRequest(msg: Buffer | string): boolean {
  try {
    const raw = typeof msg === 'string' ? msg : msg.toString('utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    const discover = (parsed as { discover?: unknown }).discover;
    return typeof discover === 'string' && discover.trim().toLowerCase() === 'timeboprint';
  } catch {
    return false;
  }
}

export function buildDiscoveryReply(opts: {
  httpPort: number;
  version: string;
  hostname?: string;
  interfaces?: NodeJS.Dict<os.NetworkInterfaceInfo[]>;
}): DiscoveryReplyPayload {
  const { lanIps, tailscaleIp } = detectNetworkAddresses(opts.interfaces);
  return {
    app: 'timeboprint',
    name: opts.hostname ?? os.hostname(),
    port: opts.httpPort,
    version: opts.version,
    lanIps,
    tailscaleIp,
  };
}

export function startDiscoveryResponder(opts: DiscoveryResponderOptions): DiscoveryResponder {
  const targetPort = opts.discoveryPort ?? DISCOVERY_PORT;
  const socket = dgram.createSocket('udp4');
  let boundPort: number | null = null;
  let isActive = false;
  let closed = false;
  let settled = false;
  let resolveReady!: (ok: boolean) => void;

  const ready = new Promise<boolean>((resolve) => {
    resolveReady = resolve;
  });

  const finishReady = (ok: boolean) => {
    if (settled) return;
    settled = true;
    resolveReady(ok);
  };

  const safeCloseSocket = () => {
    if (closed) return;
    closed = true;
    isActive = false;
    boundPort = null;
    try {
      socket.close();
    } catch {
      // Socket may already be closed.
    }
  };

  socket.on('error', (err: NodeJS.ErrnoException) => {
    // Gracefully ignore EADDRINUSE / EACCES so tests or multiple instances never crash.
    if (err.code !== 'EADDRINUSE' && err.code !== 'EACCES') {
      console.warn(`TimeboPrint UDP discovery error: ${err.message}`);
    }
    safeCloseSocket();
    finishReady(false);
  });

  socket.on('listening', () => {
    try {
      const addr = socket.address();
      boundPort = addr.port;
      isActive = true;
      socket.unref();
      finishReady(true);
    } catch {
      safeCloseSocket();
      finishReady(false);
    }
  });

  socket.on('message', (msg, rinfo) => {
    if (!isDiscoveryRequest(msg)) return;
    const reply = buildDiscoveryReply({
      httpPort: opts.httpPort,
      version: opts.version,
      hostname: opts.hostname,
      interfaces: opts.getInterfaces?.(),
    });
    const payload = Buffer.from(JSON.stringify(reply), 'utf8');
    socket.send(payload, 0, payload.length, rinfo.port, rinfo.address, () => {
      // Best-effort UDP reply; ignore transient send errors.
    });
  });

  try {
    if (opts.bindAddress) {
      socket.bind(targetPort, opts.bindAddress);
    } else {
      socket.bind(targetPort);
    }
  } catch {
    safeCloseSocket();
    finishReady(false);
  }

  return {
    get port() {
      return boundPort;
    },
    get active() {
      return isActive;
    },
    ready,
    close(): Promise<void> {
      if (closed) return Promise.resolve();
      closed = true;
      isActive = false;
      boundPort = null;
      finishReady(false);
      return new Promise<void>((resolve) => {
        try {
          socket.close(() => resolve());
        } catch {
          resolve();
        }
      });
    },
  };
}
