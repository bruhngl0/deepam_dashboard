import { NextResponse } from 'next/server';
import { HEMPARSHWA_OS_URL, withBase } from '@/lib/base-path';
import { chatPass } from '@/lib/sales-pass';
import { getDeskCaller, SALES_LOGIN_ROUTE } from '@/lib/salesperson-auth';

/*
 * The desk's "Team chat" button (owner, 28 Nov 2026): Team Chat lives in Hemparshwa OS. This signs a one-minute pass
 * for the signed-in desk person (role "chat", their employee number, the OS base URL) under ADMIN_SSO_SECRET, which OS
 * /chat/sso accepts for chat pages only; every other OS page still sends them back to their desk.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  const caller = await getDeskCaller();
  const secret = process.env.ADMIN_SSO_SECRET;
  // The OS's public base URL (it has no basePath), not HEMPARSHWA_URL, which is its server-to-server address.
  const os = (process.env.HEMPARSHWA_OS_URL || HEMPARSHWA_OS_URL).replace(/\/+$/, '');
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
  // Relative: behind the proxy req.nextUrl is the container's own address.
  if (!caller || !secret || secret.length < 32) return new Response(null, { status: 303, headers: { ...headers, Location: withBase(SALES_LOGIN_ROUTE) } });
  return NextResponse.redirect(`${os}/chat/sso?${new URLSearchParams({ t: chatPass(caller.employeeNumber, os, secret) })}`, { status: 303, headers });
}
