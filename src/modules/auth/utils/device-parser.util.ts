import { Request } from 'express';
import { UAParser } from 'ua-parser-js';

export interface DeviceMeta {
  deviceName: string;
  ipAddress: string;
  userAgent: string;
}

export function parseDeviceMeta(req: Request): DeviceMeta {
  const ua = new UAParser(req.headers['user-agent'] ?? '');
  const browser = ua.getBrowser().name ?? 'Unknown Browser';
  const os = ua.getOS().name ?? 'Unknown OS';

  return {
    deviceName: `${browser} on ${os}`,
    ipAddress:
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ?? req.socket.remoteAddress ?? 'unknown',
    userAgent: req.headers['user-agent'] ?? '',
  };
}
