import { useState } from 'react';
import { Button, Dropdown, Tooltip } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DataQuery, ExportJob } from '../../api/types';
import { ErrorState } from '../../components/States';
import { ExportDialog } from './ExportDialog';

export interface ExportOption {
  dataset: string;
  label: string;
  query: DataQuery;
}
export function ExportAction({
  options,
  disabled,
  compact = false,
  label = '导出来源明细',
}: {
  options: ExportOption[];
  disabled?: boolean;
  compact?: boolean;
  label?: string;
}) {
  const client = useQueryClient();
  const [jobId, setJobId] = useState<string>();
  const create = useMutation({
    mutationFn: ({ dataset, query }: ExportOption) =>
      api<ExportJob>('/exports', { method: 'POST', body: JSON.stringify({ dataset, query }) }),
    onSuccess: (job) => {
      setJobId(job.id);
      void client.invalidateQueries({ queryKey: ['exports'] });
    },
  });
  const button = (
    <Button
      icon={<DownloadOutlined aria-hidden />}
      aria-label={label}
      type={compact ? 'text' : 'default'}
      loading={create.isPending}
      disabled={disabled || !options.length}
      onClick={options.length === 1 ? () => create.mutate(options[0]) : undefined}
    >
      {compact ? null : label}
    </Button>
  );
  return (
    <>
      {options.length > 1 ? (
        <Dropdown
          trigger={['click']}
          disabled={disabled || create.isPending}
          menu={{
            items: options.map((option) => ({ key: option.dataset, label: option.label })),
            onClick: ({ key }) => {
              const option = options.find((item) => item.dataset === key);
              if (option) create.mutate(option);
            },
          }}
        >
          <Tooltip title={label}>{button}</Tooltip>
        </Dropdown>
      ) : (
        <Tooltip title={label}>{button}</Tooltip>
      )}
      {create.error && <ErrorState error={create.error} />}
      <ExportDialog jobId={jobId} onClose={() => setJobId(undefined)} />
    </>
  );
}
