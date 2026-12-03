import { requireApiUser } from '@/lib/auth';
import { existingCustomerClaims } from '@/lib/marketing/existing-customer-store';
import { customerVis, requestFields } from '@/lib/fields';
import { visibleClaim } from '@/lib/marketing/visible-dataset';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth instanceof Response) return auth;
  // Data visibility: the phone (matched to bills on the page) becomes its stand-in when the number is not Visible.
  const vis = customerVis(requestFields(request));
  return Response.json({ claims: (await existingCustomerClaims()).map((claim) => visibleClaim(claim, vis)) });
}
