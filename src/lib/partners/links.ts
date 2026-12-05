import { headers } from 'next/headers';
import { PARTNER_APP_BASE } from '@/lib/base-path';

/**
 * Where partner referral links point. `PARTNER_LINK_BASE` wins once another address forwards to them; otherwise
 * https://hemparshwa.com/anantapartner/refer (Ananta Partners' own address since 5 Dec 2026, lib/partners/paths.ts).
 */
export async function partnerLinkBase(): Promise<string> {
  const configured = process.env.PARTNER_LINK_BASE?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  return `${await appOrigin()}${PARTNER_APP_BASE}/refer`;
}

/** The dashboard link stays on this app: it is private and must not depend on another site forwarding it. */
export async function partnerDashboardBase(): Promise<string> {
  return `${await appOrigin()}${PARTNER_APP_BASE}/dashboard`;
}

export async function appOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https');
  return `${proto.split(',')[0].trim()}://${host.split(',')[0].trim()}`;
}
