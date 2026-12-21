export interface ReleasePartition {
  partitionId: string;
  versionId: string;
  dataset: string;
  companyId: string;
  asOfDate?: string;
}
export interface Release {
  id: string;
  companyId: string;
  period: string;
  note: string;
  manifest: { partitions: ReleasePartition[] };
  ruleVersions: unknown;
  publishedBy: string;
  publishedAt: string;
  status: 'LOCKED' | 'HISTORICAL';
}
export interface ReleaseChecklist {
  companyId: string;
  period: string;
  asOfDate: string;
  status: 'DRAFT' | 'LOCKED';
  ready: boolean;
  requirementsConfigured: boolean;
  datasets: {
    id: string;
    name: string;
    module: string;
    required?: boolean;
    status: string;
    partitions: ReleasePartition[];
  }[];
  missingRules: { key: string; status: string }[];
  rules: { companyId: string; ruleKey: string; versionId: string; version: number }[];
  currentVersions: { partitions: ReleasePartition[] };
  expectedVersions: string;
  latestRelease: Release | null;
  blockingReasons: string[];
}
