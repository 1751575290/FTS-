import { Alert, Select } from 'antd';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { DataQuery, Dataset } from '../../api/types';
import { EmptyState, ErrorState, LoadingState } from '../../components/States';
import { DataBrowser } from './DataBrowser';
export function DatasetModule({
  module,
  initialQuery,
  navigation,
}: {
  module: string;
  initialQuery?: Partial<DataQuery>;
  navigation?: ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const catalog = useQuery({
    queryKey: ['datasets'],
    queryFn: ({ signal }) => api<Dataset[]>('/datasets', { signal }),
  });
  if (catalog.isPending) return <LoadingState />;
  if (catalog.error) return <ErrorState error={catalog.error} retry={() => catalog.refetch()} />;
  const datasets = (catalog.data || []).filter((dataset) => dataset.module === module);
  const selected = datasets.find((dataset) => dataset.id === params.get('dataset')) || datasets[0];
  if (!selected)
    return (
      <section className="surface">
        {navigation}
        <EmptyState description="当前模块暂无已授权数据集" />
      </section>
    );
  const selector =
    datasets.length > 1 ? (
      <>
        <div className="dataset-selector">
          <span className="small muted">数据集</span>
          <Select
            aria-label="数据集"
            value={selected.id}
            className="dataset-select"
            options={datasets.map((dataset) => ({ value: dataset.id, label: dataset.name }))}
            onChange={(dataset) => {
              const next = new URLSearchParams(params);
              next.set('dataset', dataset);
              next.set('tab', 'data');
              next.delete('query');
              next.set('switched', '1');
              setParams(next);
            }}
          />
          <span className="small muted">{selected.description}</span>
        </div>
        {params.has('switched') && (
          <Alert
            className="dataset-switch-alert"
            type="info"
            title="已切换数据集，下钻条件已清除；发布快照范围仍保留，草稿使用当前生效版本。"
          />
        )}
      </>
    ) : null;
  return (
    <DataBrowser
      navigation={
        <>
          {navigation}
          {selector}
        </>
      }
      key={`${selected.id}:${JSON.stringify(initialQuery)}`}
      module={module}
      initialQuery={initialQuery}
      datasetId={selected.id}
      title={selected.name}
      fields={selected.fields || []}
    />
  );
}
