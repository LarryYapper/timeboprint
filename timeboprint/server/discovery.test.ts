// @vitest-environment node
import dgram from 'node:dgram';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NetworkInfoResponse, TvNowResponse } from '../shared/types.ts';
import {
  buildDiscoveryReply,
  buildNetworkInfo,
  detectNetworkAddresses,
  DISCOVERY_PORT,
  isDiscoveryRequest,
  isLanBindHost,
  isTailscaleIp,
  resolveListenHost,
  startDiscoveryResponder,
  type DiscoveryReplyPayload,
  type DiscoveryResponder,
} from './discovery.ts';
import { createAppServer } from './index.ts';

function fakeIface(address: string, family: 'IPv4' | 'IPv6' = 'IPv4', internal = false): os.NetworkInterfaceInfo {
  return {
    address,
    netmask: family === 'IPv4' ? '255.255.255.0' : 'ffff:ffff:ffff:ffff::',
    family,
    mac: '00:11:22:33:44:55',
    internal,
    cidr: family === 'IPv4' ? `${address}/24` : `${address}/64`,
  } as os.NetworkInterfaceInfo;
}

describe('server/discovery', () => {
  it('detects Tailscale CGNAT 100.64.0.0/10 range accurately', () => {
    expect(isTailscaleIp('100.64.0.1')).toBe(true);
    expect(isTailscaleIp('100.100.100.100')).toBe(true);
    expect(isTailscaleIp('100.127.255.254')).toBe(true);
    expect(isTailscaleIp('100.63.255.255')).toBe(false);
    expect(isTailscaleIp('100.128.0.1')).toBe(false);
    expect(isTailscaleIp('192.168.1.42')).toBe(false);
    expect(isTailscaleIp('not-an-ip')).toBe(false);
  });

  it('extracts physical LAN IPs first, separates Tailscale IP, and ignores internal/IPv6/link-local interfaces', () => {
    const interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = {
      Loopback: [fakeIface('127.0.0.1', 'IPv4', true), fakeIface('::1', 'IPv6', true)],
      'vEthernet (WSL)': [fakeIface('172.25.144.1', 'IPv4', false)],
      'Ethernet 2': [fakeIface('169.254.12.34', 'IPv4', false)],
      'Wi-Fi': [fakeIface('fe80::1', 'IPv6', false), fakeIface('192.168.1.42', 'IPv4', false)],
      Ethernet: [fakeIface('10.0.0.15', 'IPv4', false)],
      Tailscale: [fakeIface('100.88.12.34', 'IPv4', false)],
    };

    const detected = detectNetworkAddresses(interfaces);
    expect(detected.tailscaleIp).toBe('100.88.12.34');
    // Physical 192.168.x.x first, then 10.x.x.x, then virtual WSL last; no loopback, link-local, or Tailscale.
    expect(detected.lanIps).toEqual(['192.168.1.42', '10.0.0.15', '172.25.144.1']);

    const info = buildNetworkInfo({
      port: 5173,
      host: '0.0.0.0',
      hostname: 'StudioPC',
      interfaces,
    });
    expect(info).toEqual({
      port: 5173,
      hostname: 'StudioPC',
      lanAccessEnabled: true,
      lanIps: ['192.168.1.42', '10.0.0.15', '172.25.144.1'],
      lanUrls: [
        'http://192.168.1.42:5173',
        'http://10.0.0.15:5173',
        'http://172.25.144.1:5173',
      ],
      tailscaleIp: '100.88.12.34',
      tailscaleUrl: 'http://100.88.12.34:5173',
      discoveryPort: DISCOVERY_PORT,
    });
  });

  it('resolves listen host and lanAccessEnabled flags properly', () => {
    expect(resolveListenHost({})).toBe('0.0.0.0');
    expect(resolveListenHost({ TIMEBOPRINT_LAN_ACCESS: '1' })).toBe('0.0.0.0');
    expect(resolveListenHost({ TIMEBOPRINT_LAN_ACCESS: '0' })).toBe('localhost');
    expect(resolveListenHost({ HOST: '127.0.0.1' })).toBe('127.0.0.1');
    expect(isLanBindHost('0.0.0.0')).toBe(true);
    expect(isLanBindHost('::')).toBe(true);
    expect(isLanBindHost('localhost')).toBe(false);
    expect(isLanBindHost('127.0.0.1')).toBe(false);
  });

  it('validates discovery requests and builds discovery reply payloads', () => {
    expect(isDiscoveryRequest('{"discover":"timeboprint"}')).toBe(true);
    expect(isDiscoveryRequest('{"discover":"TimeboPrint"}')).toBe(true);
    expect(isDiscoveryRequest('{"discover":"jellyfin"}')).toBe(false);
    expect(isDiscoveryRequest('not-json')).toBe(false);

    const reply = buildDiscoveryReply({
      httpPort: 5173,
      version: '1.8.0',
      hostname: 'MyDesk',
      interfaces: {
        'Wi-Fi': [fakeIface('192.168.0.10')],
        Tailscale: [fakeIface('100.70.1.2')],
      },
    });
    expect(reply).toEqual({
      app: 'timeboprint',
      name: 'MyDesk',
      port: 5173,
      version: '1.8.0',
      lanIps: ['192.168.0.10'],
      tailscaleIp: '100.70.1.2',
    });
  });

  describe('UDP responder lifecycle', () => {
    let responder: DiscoveryResponder | null = null;
    let extraSockets: dgram.Socket[] = [];

    afterEach(async () => {
      if (responder) {
        await responder.close();
        responder = null;
      }
      await Promise.all(
        extraSockets.map(
          (s) =>
            new Promise<void>((resolve) => {
              try {
                s.close(() => resolve());
              } catch {
                resolve();
              }
            }),
        ),
      );
      extraSockets = [];
    });

    it('responds over UDP to {"discover":"timeboprint"} and ignores invalid packets', async () => {
      const mockIfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = {
        'Wi-Fi': [fakeIface('192.168.1.99')],
        Tailscale: [fakeIface('100.99.5.6')],
      };
      responder = startDiscoveryResponder({
        httpPort: 5173,
        version: '1.8.0',
        hostname: 'TestHost',
        discoveryPort: 0,
        bindAddress: '127.0.0.1',
        getInterfaces: () => mockIfaces,
      });

      const ok = await responder.ready;
      expect(ok).toBe(true);
      expect(responder.active).toBe(true);
      expect(responder.port).toBeGreaterThan(0);

      const client = dgram.createSocket('udp4');
      extraSockets.push(client);

      const replyPromise = new Promise<DiscoveryReplyPayload>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for UDP reply')), 2000);
        client.once('message', (msg) => {
          clearTimeout(timer);
          resolve(JSON.parse(msg.toString('utf8')) as DiscoveryReplyPayload);
        });
      });

      // Send garbage first to verify the responder stays healthy
      client.send(Buffer.from('not-json'), responder.port!, '127.0.0.1');
      client.send(Buffer.from(JSON.stringify({ discover: 'other' })), responder.port!, '127.0.0.1');
      client.send(Buffer.from(JSON.stringify({ discover: 'timeboprint' })), responder.port!, '127.0.0.1');

      const reply = await replyPromise;
      expect(reply).toEqual({
        app: 'timeboprint',
        name: 'TestHost',
        port: 5173,
        version: '1.8.0',
        lanIps: ['192.168.1.99'],
        tailscaleIp: '100.99.5.6',
      });
    });

    it('gracefully ignores EADDRINUSE when the UDP port is already occupied', async () => {
      const blocker = dgram.createSocket('udp4');
      extraSockets.push(blocker);

      const occupiedPort = await new Promise<number>((resolve, reject) => {
        blocker.once('error', reject);
        blocker.bind(0, '127.0.0.1', () => {
          resolve(blocker.address().port);
        });
      });

      responder = startDiscoveryResponder({
        httpPort: 5173,
        version: '1.8.0',
        discoveryPort: occupiedPort,
        bindAddress: '127.0.0.1',
      });

      const ok = await responder.ready;
      expect(ok).toBe(false);
      expect(responder.active).toBe(false);
      expect(responder.port).toBeNull();
    });
  });

  describe('HTTP endpoints (/api/health, /api/tv/now, /api/network/info)', () => {
    let dir: string;
    let server: http.Server;
    let baseUrl: string;

    beforeEach(async () => {
      dir = await fs.mkdtemp(path.join(os.tmpdir(), 'timeboprint-http-'));
      server = createAppServer({ dataDir: dir });
      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve());
      });
      const addr = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${addr.port}`;
    });

    afterEach(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await fs.rm(dir, { recursive: true, force: true });
    });

    it('serves /api/health, /api/network/info, and /api/tv/now with CORS headers', async () => {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      expect(healthRes.status).toBe(200);
      expect(healthRes.headers.get('access-control-allow-origin')).toBe('*');
      const healthJson = (await healthRes.json()) as { ok: boolean; app: string; version: string };
      expect(healthJson.ok).toBe(true);
      expect(healthJson.app).toBe('timeboprint');
      expect(healthJson.version).toMatch(/^\d+\.\d+\.\d+/);

      const netRes = await fetch(`${baseUrl}/api/network/info`);
      expect(netRes.status).toBe(200);
      expect(netRes.headers.get('access-control-allow-origin')).toBe('*');
      const netJson = (await netRes.json()) as NetworkInfoResponse;
      expect(netJson.discoveryPort).toBe(5174);
      expect(netJson.port).toBeGreaterThan(0);
      expect(netJson.lanAccessEnabled).toBe(false); // test server bound to 127.0.0.1
      expect(Array.isArray(netJson.lanUrls)).toBe(true);

      // Save a day with a manual work block and query /api/tv/now
      const dayRes = await fetch(`${baseUrl}/api/day/2026-12-29`);
      const dayDoc = (await dayRes.json()) as { blocks: unknown[]; [k: string]: unknown };
      await fetch(`${baseUrl}/api/day/2026-12-29`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...dayDoc,
          blocks: [
            { id: 'focus-1', label: 'Write TV Sync', startMin: 600, endMin: 690, color: '#d23830', source: 'todoist' },
            { id: 'lunch-1', label: 'Oběd', startMin: 720, endMin: 780, color: '#eca621', source: 'skeleton' },
          ],
        }),
      });

      const tvRes = await fetch(`${baseUrl}/api/tv/now?date=2026-12-29&nowMin=630&nowSec=15`);
      expect(tvRes.status).toBe(200);
      expect(tvRes.headers.get('access-control-allow-origin')).toBe('*');
      expect(tvRes.headers.get('cache-control')).toBe('no-store');
      const tvJson = (await tvRes.json()) as TvNowResponse;
      expect(tvJson.date).toBe('2026-12-29');
      expect(tvJson.nowSecOfDay).toBe(630 * 60 + 15);
      expect(tvJson.currentBlock?.id).toBe('focus-1');
      expect(tvJson.elapsedSec).toBe(30 * 60 + 15);
      expect(tvJson.remainingSec).toBe(59 * 60 + 45);
      expect(tvJson.nextBlock?.id).toBe('lunch-1');
      expect(tvJson.startsInSec).toBe(89 * 60 + 45);

      const badRes = await fetch(`${baseUrl}/api/tv/now?date=not-a-date`);
      expect(badRes.status).toBe(400);

      const optRes = await fetch(`${baseUrl}/api/tv/now`, { method: 'OPTIONS' });
      expect(optRes.status).toBe(204);
      expect(optRes.headers.get('access-control-allow-origin')).toBe('*');
    });
  });
});
