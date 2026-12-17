import { Button, Dropdown, Tooltip } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import type { Template } from '../../api/types';
import { canWrite, hasModule, useUser } from '../auth/session';

export function ModuleImportActions({ module, dataset }: { module: string; dataset?: string }) {
  const user = useUser();
  const navigate = useNavigate();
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
  const importPath = (templateId: string) => `/imports/new?${new URLSearchParams({ module, templateId })}`;
  if (catalog.error) return <Button onClick={() => catalog.refetch()}>重试导入模板</Button>;
  if (templates.length === 1)
    return (
      <Button
        type="primary"
        icon={<UploadOutlined aria-hidden />}
        onClick={() => navigate(importPath(templates[0].id))}
      >
        导入数据
      </Button>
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
    <Dropdown
      trigger={['click']}
      menu={{
        items: templates.map((template) => ({
          key: template.id,
          label: `${template.name} · v${template.version}`,
        })),
        onClick: ({ key }) => navigate(importPath(key)),
      }}
    >
      <Button type="primary" icon={<UploadOutlined aria-hidden />}>
        导入数据
      </Button>
    </Dropdown>
  );
}
