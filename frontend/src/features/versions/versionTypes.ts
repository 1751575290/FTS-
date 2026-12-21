import type { DataQuery } from '../../api/types';

export interface DataVersion {
  id: string;
  dataset: string;
  datasetName: string;
  module: string;
  versionNumber: number;
  operation: 'IMPORT' | 'RESTORE';
  publishedAt: string;
  publishedByName: string;
  rowCount: number;
  companies: { id: string; name: string }[];
  periods: string[];
  status: 'ACTIVE' | 'PARTIAL' | 'HISTORICAL' | 'DELETED';
  sourceVersionId?: string;
  filename?: string;
  reason?: string;
  canDelete: boolean;
  canRestore: boolean;
  deletedAt?: string;
  deletedByName?: string;
  deletionReason?: string;
}
export interface VersionDetail extends DataVersion {
  expectedRevision: string;
  query: DataQuery;
  scopes: {
    company_id: string;
    company_name: string;
    ledger?: string;
    period?: string;
    as_of_date?: string;
    fund_id?: string;
    reference_set_id?: string;
    rowCount: number;
  }[];
}
export const versionStatus = {
  ACTIVE: '当前生效',
  PARTIAL: '部分生效',
  HISTORICAL: '历史版本',
  DELETED: '已删除',
};
export const businessModules = [
  { key: 'revenue', label: '收入、成本、毛利管理' },
  { key: 'expense', label: '费用管理' },
  { key: 'investment', label: '投资管理' },
  { key: 'tax', label: '税务管理' },
  { key: 'master', label: '公共字段与规则' },
];
