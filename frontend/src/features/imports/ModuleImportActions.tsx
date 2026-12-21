import { Button, Dropdown, Tooltip } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { api } from '../../api/client';
import type { Template } from '../../api/types';
import { canWrite, hasModule, useUser } from '../auth/session';
import { LoadingState } from '../../components/States';
const ImportDialog = lazy(() =>
  import('./ImportDialog').then((module) => ({ default: module.ImportDialog })),
);

export function ModuleImportActions({ module, dataset }: { module: string; dataset?: string }) {
  const user = useUser();
  const [templateId, setTemplateId] = useState<string>();
  const [open, setOpen] = useState(false);
  const allowed = canWrite(user) && hasModule(user, 'imports') && hasModule(user, module);
  const catalog = useQuery({
    queryKey: ['templates'],
    queryFn: ({ signal }) => api<Template[]>('/templates', { signal }),
    enabled: allowed,
  });
  if (!allowed) return null;
  const templates = (catalog.data || []).filter(
    (template) =>
      template.status === 'ACTIVE' &&
      template.module === module &&
      (!dataset || template.dataset === dataset),
  );
  const startImport = (id: string) => {
    setTemplateId(id);
    setOpen(true);
  };
  const dialog = open && templateId && (
    <Suspense fallback={<LoadingState />}>
      <ImportDialog
        key={templateId}
        open={open}
        onClose={() => setOpen(false)}
        module={module}
        templateId={templateId}
        dataset={dataset}
      />
    </Suspense>
  );
  if (catalog.error) return <Button onClick={() => catalog.refetch()}>重试导入模板</Button>;
  if (templates.length === 1)
    return (
      <>
        {dialog}
        <Button icon={<UploadOutlined aria-hidden />} onClick={() => startImport(templates[0].id)}>
          导入数据
        </Button>
      </>
    );
  if (!templates.length)
    return (
      <Tooltip title={catalog.isPending ? '正在加载已授权模板' : '当前范围暂无已授权的生效模板'}>
        <Button loading={catalog.isPending} disabled icon={<UploadOutlined aria-hidden />}>
          导入数据
        </Button>
      </Tooltip>
    );
  return (
    <>
      {dialog}
      <Dropdown
        trigger={['click']}
        menu={{
          items: templates.map((template) => ({
            key: template.id,
            label: `${template.name} · v${template.version}`,
          })),
          onClick: ({ key }) => startImport(key),
        }}
      >
        <Button icon={<UploadOutlined aria-hidden />}>导入数据</Button>
      </Dropdown>
    </>
  );
}
