import { useState } from 'react';
import { Button, Flex, Pagination, Tag } from 'antd';
import { DownOutlined, RightOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { api, apiUrl } from '../../api/client';
import type { MasterRecord, Page } from '../../api/types';
import { EmptyState, ErrorState } from '../../components/States';
export function AccountTree({
  companyId,
  parentId,
  path = [],
}: {
  companyId: string;
  parentId?: string;
  path?: string[];
}) {
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string[]>([]);
  const result = useQuery({
    queryKey: ['master', 'accounts-tree', companyId, parentId, page],
    queryFn: ({ signal }) =>
      api<Page<MasterRecord>>(
        apiUrl('/master/accounts', {
          companyId,
          parentId,
          rootsOnly: parentId ? undefined : true,
          page,
          pageSize: 50,
        }),
        { signal },
      ),
    enabled: !!companyId,
  });
  if (result.error) return <ErrorState error={result.error} />;
  return (
    <div aria-label={parentId ? `${parentId} 的子科目` : '科目层级树'}>
      {result.isPending ? (
        <span className="small muted">加载科目…</span>
      ) : !result.data?.items.length ? (
        <EmptyState description={parentId ? '无下级科目' : '当前公司暂无根科目'} />
      ) : (
        result.data.items.map((record) => (
          <div key={record.id}>
            <Flex align="center" gap={10} className="manifest-row account-tree-row">
              <Button
                size="small"
                type="text"
                aria-label={`${expanded.includes(record.id) ? '收起' : '展开'} ${record.name}`}
                onClick={() =>
                  setExpanded((current) =>
                    current.includes(record.id)
                      ? current.filter((id) => id !== record.id)
                      : [...current, record.id],
                  )
                }
                icon={expanded.includes(record.id) ? <DownOutlined /> : <RightOutlined />}
                disabled={path.includes(record.id)}
              />
              <Tag color={path.length >= 4 ? 'warning' : undefined}>
                第 {path.length + 1} 级{path.length >= 4 ? ' · 请核对层级' : ''}
              </Tag>
              <span className="inline-code">{record.id}</span>
              <span>{record.name}</span>
              <Tag>v{record.version}</Tag>
              {path.includes(record.id) && <span className="negative">层级循环，请核对上级编码</span>}
            </Flex>
            {expanded.includes(record.id) && !path.includes(record.id) && (
              <div className="account-tree-children">
                <AccountTree companyId={companyId} parentId={record.id} path={[...path, record.id]} />
              </div>
            )}
          </div>
        ))
      )}
      {result.data && result.data.total > 50 && (
        <Pagination
          className="account-tree-pagination"
          current={page}
          pageSize={50}
          total={result.data.total}
          showSizeChanger={false}
          showTotal={(total, range) => `${range[0]}-${range[1]} / 共 ${total} 项`}
          onChange={setPage}
        />
      )}
    </div>
  );
}
