import { Select, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Dataset } from '../../api/types';
import { EmptyState, ErrorState, LoadingState } from '../../components/States';
import { DataBrowser } from './DataBrowser';
const titles: Record<string, string> = {
  revenue: '收入与成本',
  expense: '费用分析',
  investment: '投资与基金',
};
export function DatasetModule({ module }: { module: string }) {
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
        <EmptyState description="当前模块暂无已授权数据集" />
      </section>
    );
  return (
    <>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 22 }}>
        <Tag color="blue">数据明细</Tag>
        <Select
          aria-label="数据集"
          value={selected.id}
          style={{ minWidth: 260 }}
          options={datasets.map((dataset) => ({ value: dataset.id, label: dataset.name }))}
          onChange={(dataset) => setParams({ dataset })}
        />
        <span className="small muted">{selected.description}</span>
      </div>
      <DataBrowser
        key={selected.id}
        datasetId={selected.id}
        title={titles[module]}
        fields={selected.fields || []}
      />
    </>
  );
}
