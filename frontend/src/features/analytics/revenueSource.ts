import type { AnalyticsResult } from './analyticsTypes';

export function revenueSource(metric: string, versions: AnalyticsResult['ruleVersions']) {
  return {
    metric,
    ruleVersionIds: versions
      .filter(({ ruleKey }) => ruleKey === 'revenue-classification' || ruleKey === 'cost-source')
      .map(({ versionId }) => versionId),
  };
}
