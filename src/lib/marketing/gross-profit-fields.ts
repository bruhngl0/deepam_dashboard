/**
 * Marketing Gross Profit (Hemparshwa OS data visibility, field key `grossProfit`) on a campaign's report: when it is
 * not Visible the gross profit and its percentage are nulled on the server, so they never reach the browser, and
 * `restricted.grossProfit` tells the page to show ₹ •••• / ••% (Masked) or leave the Profit cards out (Hidden).
 * With no rule the report comes back untouched (same JSON as before).
 */

import { visibility, type Fields } from '@/lib/fields';
import type { CampaignReport } from './campaign-report-store';

export const GROSS_PROFIT = 'grossProfit';

export type CampaignReportShown = CampaignReport & { restricted?: { grossProfit: 'masked' | 'hidden' } };

export function campaignReportFor(report: CampaignReport, fields: Fields): CampaignReportShown {
  const vis = visibility(fields, GROSS_PROFIT);
  if (vis === 'visible') return report;
  return { ...report, kpis: { ...report.kpis, grossProfit: null, grossProfitShare: null }, restricted: { grossProfit: vis } };
}
