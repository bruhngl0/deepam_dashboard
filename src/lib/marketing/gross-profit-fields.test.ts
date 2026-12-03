import { describe, expect, it } from 'vitest';
import { campaignReportFor } from './gross-profit-fields';
import type { CampaignReport } from './campaign-report-store';

const report = { campaign: 'Diwali', kpis: { sales: 1000, grossProfit: 300, grossProfitShare: 30, billsWithoutCost: 1 } } as unknown as CampaignReport;

describe('campaign gross profit', () => {
  it('returns the same report without a rule', () => {
    expect(campaignReportFor(report, {})).toBe(report);
    expect(JSON.stringify(campaignReportFor(report, { salary: 'hidden' }))).toBe(JSON.stringify(report));
  });

  it('sends no figures when Masked or Hidden, and says which', () => {
    for (const vis of ['masked', 'hidden'] as const) {
      const shown = campaignReportFor(report, { grossProfit: vis });
      expect(shown.kpis.grossProfit).toBeNull();
      expect(shown.kpis.grossProfitShare).toBeNull();
      expect(shown.kpis.sales).toBe(1000);
      expect(shown.restricted).toEqual({ grossProfit: vis });
      expect(JSON.stringify(shown)).not.toContain('300');
    }
    expect(report.kpis.grossProfit).toBe(300);
  });
});
