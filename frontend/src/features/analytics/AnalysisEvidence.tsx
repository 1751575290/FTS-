import { Collapse, Table } from 'antd';
import type { AnalyticsResult } from './analyticsTypes';
export function AnalysisEvidence({ data }: { data: AnalyticsResult }) {
  return (
    <section className="surface">
      <div className="surface-heading">
        <h2>数据与规则依据</h2>
        <span className="small muted">截止日 {data.scope.asOfDate || '不适用'}</span>
      </div>
      <div className="surface-body">
        <div className="small muted">分析版本</div>
        <code className="version-fingerprint">{data.version}</code>
        <Collapse
          ghost
          items={[
            {
              key: 'versions',
              label: `查看 ${data.sourceVersions.length} 个源数据版本与 ${data.ruleVersions.length} 个规则版本`,
              children: (
                <>
                  <Table
                    size="small"
                    rowKey="versionId"
                    pagination={false}
                    dataSource={data.sourceVersions}
                    scroll={{ x: 800 }}
                    columns={[
                      { title: '数据集', dataIndex: 'dataset' },
                      { title: '公司', dataIndex: 'companyId' },
                      { title: '实际快照日', dataIndex: 'asOfDate', render: (value) => value || '期间数据' },
                      { title: '数据版本', dataIndex: 'versionId' },
                    ]}
                  />
                  <Table
                    size="small"
                    rowKey="versionId"
                    pagination={false}
                    dataSource={data.ruleVersions}
                    columns={[
                      { title: '公司', dataIndex: 'companyId' },
                      { title: '规则', dataIndex: 'ruleKey' },
                      { title: '规则版本', dataIndex: 'version' },
                    ]}
                  />
                </>
              ),
            },
            ...(data.comparisonSourceVersions?.length
              ? [
                  {
                    key: 'comparison',
                    label: `查看基期 ${data.comparisonSourceVersions.length} 个源数据版本 · ${data.comparisonScope?.periodFrom || ''} ～ ${data.comparisonScope?.periodTo || ''}`,
                    children: (
                      <>
                        <Table
                          size="small"
                          rowKey="versionId"
                          pagination={false}
                          dataSource={data.comparisonSourceVersions}
                          scroll={{ x: 700 }}
                          columns={[
                            { title: '数据集', dataIndex: 'dataset' },
                            { title: '公司', dataIndex: 'companyId' },
                            { title: '数据版本', dataIndex: 'versionId' },
                          ]}
                        />
                        <Table
                          size="small"
                          rowKey="versionId"
                          pagination={false}
                          dataSource={data.comparisonRuleVersions || []}
                          columns={[
                            { title: '公司', dataIndex: 'companyId' },
                            { title: '规则', dataIndex: 'ruleKey' },
                            { title: '规则版本', dataIndex: 'version' },
                          ]}
                        />
                      </>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </div>
    </section>
  );
}
