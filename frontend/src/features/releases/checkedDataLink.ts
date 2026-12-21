import type { DataQuery } from '../../api/types';
import type { Release, ReleaseChecklist } from './releaseTypes';

export function checkedDataLink(data: ReleaseChecklist | Release, dataset: string, module: string) {
  const checklist = 'currentVersions' in data;
  const manifest = checklist ? data.currentVersions : data.manifest;
  const partitions = manifest.partitions.filter(
    (partition) => partition.dataset === dataset && partition.companyId === data.companyId,
  );
  if (!partitions.length) return undefined;
  const releaseId = checklist ? (data.status === 'LOCKED' ? data.latestRelease?.id : undefined) : data.id;
  const query: DataQuery = {
    companyIds: [data.companyId],
    ...(partitions.some((partition) => !!partition.asOfDate)
      ? {}
      : { periodFrom: data.period, periodTo: data.period }),
    ...(releaseId ? { releaseId } : { versionIds: partitions.map((partition) => partition.versionId) }),
    filters: [],
    sort: [],
    page: 1,
    pageSize: 50,
  };
  const params = new URLSearchParams({ tab: 'data', dataset, query: JSON.stringify(query) });
  if (module === 'tax') params.set('dataMode', 'actual');
  return `/${module}?${params}`;
}
