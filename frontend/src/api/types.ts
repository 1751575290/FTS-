export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export interface User {
  id: string;
  username: string;
  displayName: string;
  roles: string[];
  companyIds: string[];
  companies?: { id: string; name: string }[];
  modules: string[];
}
export interface ApiProblem {
  status: number;
  code: string;
  title: string;
  detail?: string;
  traceId?: string;
  fieldErrors?: Record<string, string>;
}
export interface Field {
  key: string;
  label: string;
  type: string;
  required?: boolean;
  sourceColumn?: string | number;
  derived?: boolean;
  description?: string;
  allowedValues?: string[];
}
export interface Template {
  id: string;
  name: string;
  module: string;
  dataset: string;
  version: string | number;
  description: string;
  status: string;
  fieldCount: number;
  fields?: Field[];
  partitionFields?: string[];
  units?: unknown;
  instructions?: string[] | string;
}
export interface Dataset {
  partitionFields?: string[];
  id: string;
  name: string;
  module: string;
  description?: string;
  fields?: Field[];
}
export interface Filter {
  field: string;
  operator: 'eq' | 'in' | 'contains' | 'gte' | 'lte';
  value: unknown;
}
export interface Sort {
  field: string;
  direction: 'asc' | 'desc';
}
export interface DataQuery {
  companyIds: string[];
  periodFrom?: string;
  periodTo?: string;
  currency?: string;
  releaseId?: string;
  versionIds?: string[];
  revenueSource?: { metric: string; ruleVersionIds: string[] };
  filters: Filter[];
  sort: Sort[];
  page: number;
  pageSize: number;
}
export interface DataRow {
  id: string;
  batchId: string;
  sheet: string;
  row: number;
  values: Record<string, unknown>;
  sourceValues?: Record<string, unknown>;
}
export interface DataResult extends Page<DataRow> {
  versionIds?: string[];
  columns: Field[];
  totals: Record<string, string | null>;
  totalsByCurrency?: {
    currency: string;
    unit: string;
    kind: 'REPORTING' | 'ORIGINAL';
    totals: Record<string, string | null>;
  }[];
  version: unknown;
  readiness: unknown;
}
export interface Lineage {
  batchId?: string;
  filename?: string;
  sheet?: string;
  row?: number;
  templateId?: string;
  templateVersion?: string;
  originalValues?: Record<string, unknown>;
  sourceValues?: Record<string, unknown>;
  normalizedValues?: Record<string, unknown>;
  rules?: unknown;
  [key: string]: unknown;
}
export type ImportStatus =
  | 'QUEUED'
  | 'PARSING'
  | 'VALIDATING'
  | 'READY'
  | 'INVALID'
  | 'RETURNED'
  | 'APPLYING'
  | 'APPLIED'
  | 'FAILED';
export interface ImportBatch {
  id: string;
  filename: string;
  templateId: string;
  templateVersion: string | number;
  module: string;
  dataset: string;
  status: ImportStatus;
  stage: string;
  progress: number;
  totalRows: number;
  validRows: number;
  errorRows: number;
  warningRows: number;
  createdAt: string;
  finishedAt?: string;
  partitions: Record<string, unknown>[];
  revisionOf?: string;
  appliedAt?: string;
  canApply: boolean;
  requiresOverwriteConfirmation?: boolean;
  fieldLabels?: Record<string, string>;
  failureMessage?: string;
  canReturn?: boolean;
  returnReason?: string;
  returnedAt?: string;
  returnedBy?: string;
  canDownloadSource?: boolean;
  canDownloadFeedback?: boolean;
  canDownloadFailedRows?: boolean;
  downloadBlockingReason?: string | null;
  blockingReason?: string;
  expectedRevision?: unknown;
  revision?: unknown;
}
export interface ImportIssue {
  id: string;
  severity: string;
  code: string;
  sheet: string;
  row: number;
  column: string;
  field: string;
  label: string;
  sourceValue: unknown;
  message: string;
  suggestion: string;
}
export interface MasterRecord {
  id: string;
  companyId: string;
  type: string;
  name: string;
  version: number;
  data: Record<string, unknown>;
  reason: string;
  effectiveFrom: string;
  createdAt: string;
}
export interface SavedView {
  version: number;
  id: string;
  name: string;
  module: string;
  configuration: Record<string, unknown>;
}
export interface ExportJob {
  id: string;
  dataset: string;
  status: 'QUEUED' | 'RUNNING' | 'READY' | 'FAILED';
  totalRows: number;
  progress?: number;
  createdAt: string;
  finishedAt?: string;
  filename?: string;
  error?: string;
  canDownload: boolean;
}
