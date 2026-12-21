import { Descriptions, Drawer, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import { ErrorState, LoadingState } from '../../components/States';
import { formatTime } from '../../components/format';
import { useUser } from '../auth/session';
import { checkedDataLink } from './checkedDataLink';
import type { Release } from './releaseTypes';

export function ReleaseDetails({ id, onClose }: { id: string; onClose: () => void }) {
  const user = useUser();
  const detail = useQuery({
    queryKey: ['release', id],
    queryFn: ({ signal }) => api<Release>(`/releases/${encodeURIComponent(id)}`, { signal }),
  });
  const data = detail.data;
  return (
    <Drawer title="已发布数据与规则清单" open size={820} onClose={onClose}>
      {detail.isPending ? (
        <LoadingState />
      ) : detail.error ? (
        <ErrorState error={detail.error} retry={() => detail.refetch()} />
      ) : (
        data && (
          <>
            <Descriptions
              column={2}
              size="small"
              items={[
                { key: 'company', label: '公司', children: data.companyId },
                { key: 'period', label: '发布期间', children: data.period },
                { key: 'time', label: '发布时间', children: formatTime(data.publishedAt) },
                {
                  key: 'status',
                  label: '状态',
                  children: <Tag>{data.status === 'LOCKED' ? '当前锁定快照' : '保留历史快照'}</Tag>,
                },
                { key: 'note', label: '发布说明', span: 2, children: data.note },
                { key: 'id', label: '发布编号', span: 2, children: <code>{data.id}</code> },
              ]}
            />
            <div className="surface-heading" style={{ paddingLeft: 0, marginTop: 16 }}>
              <h3>按此快照查看</h3>
            </div>
            <div className="heading-actions" style={{ margin: '16px 0' }}>
              {[
                ['revenue', '收入与成本'],
                ['expense', '费用分析'],
                ['investment', '投资与基金'],
              ]
                .filter(([module]) => user.modules.includes(module))
                .map(([module, label]) => (
                  <Link
                    key={module}
                    to={`/${module}?releaseId=${encodeURIComponent(data.id)}&companyId=${encodeURIComponent(data.companyId)}&period=${data.period}`}
                  >
                    {label}
                  </Link>
                ))}
              {user.modules.includes('tax') &&
                [
                  ['tax_observation', '税务指标源值'],
                  ['tax_case', '税务事项台账'],
                ].map(([dataset, label]) => {
                  const target = checkedDataLink(data, dataset, 'tax');
                  return (
                    target && (
                      <Link key={dataset} to={target}>
                        {label}
                      </Link>
                    )
                  );
                })}
            </div>
            <h3>固定数据版本</h3>
            <pre className="evidence-json">{JSON.stringify(data.manifest, null, 2)}</pre>
            <h3>固定规则版本</h3>
            <pre className="evidence-json">{JSON.stringify(data.ruleVersions, null, 2)}</pre>
          </>
        )
      )}
    </Drawer>
  );
}
