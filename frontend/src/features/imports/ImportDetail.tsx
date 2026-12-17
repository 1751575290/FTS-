import { useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Input, Modal, Progress, Select, Table, Tabs } from 'antd';
import { ArrowLeftOutlined, DownloadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { api, apiUrl } from '../../api/client';
import type { ImportBatch, ImportIssue, Page } from '../../api/types';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  PlainValue,
  StatusTag,
} from '../../components/States';
import { formatTime } from '../../components/format';
import { canWrite, hasModule, useUser } from '../auth/session';
import { moduleDetailDestination } from './moduleImportNavigation';

interface PreviewRow {
  id: string;
  sheet: string;
  row: number;
  sourceValues: Record<string, unknown>;
  normalizedValues: Record<string, unknown>;
  issues?: unknown[];
  hasErrors?: boolean;
  hasWarnings?: boolean;
}
const processing = ['QUEUED', 'PARSING', 'VALIDATING', 'APPLYING'];
export function ImportDetail({ batchId }: { batchId: string }) {
  const user = useUser();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [tab, setTab] = useState('issues');
  const [issueDraft, setIssueDraft] = useState({ severity: '', code: '', sheet: '', row: '' });
  const [issueFilters, setIssueFilters] = useState(issueDraft);
  const [page, setPage] = useState(1);
  const [previewPage, setPreviewPage] = useState(1);
  const [evidence, setEvidence] = useState<PreviewRow>();
  const [evidenceTarget, setEvidenceTarget] = useState<{ sheet: string; row: number }>();
  const batch = useQuery({
    queryKey: ['import', batchId],
    queryFn: ({ signal }) => api<ImportBatch>(`/imports/${batchId}`, { signal }),
    refetchInterval: (query) => (processing.includes(query.state.data?.status || '') ? 1500 : false),
  });
  const issues = useQuery({
    queryKey: ['import-issues', batchId, batch.data?.status, issueFilters, page],
    queryFn: ({ signal }) =>
      api<Page<ImportIssue>>(apiUrl(`/imports/${batchId}/issues`, { ...issueFilters, page, pageSize: 50 }), {
        signal,
      }),
    enabled: !!batch.data,
    refetchInterval: processing.includes(batch.data?.status || '') ? 2500 : false,
  });
  const preview = useQuery({
    queryKey: ['import-preview', batchId, batch.data?.status, previewPage],
    queryFn: ({ signal }) =>
      api<Page<PreviewRow>>(apiUrl(`/imports/${batchId}/preview`, { page: previewPage, pageSize: 50 }), {
        signal,
      }),
    enabled: !!batch.data && tab === 'preview',
    refetchInterval: processing.includes(batch.data?.status || '') ? 2500 : false,
  });
  const sourceRow = useQuery({
    queryKey: ['import-source-row', batchId, batch.data?.status, evidenceTarget],
    queryFn: ({ signal }) =>
      api<Page<PreviewRow>>(
        apiUrl(`/imports/${batchId}/preview`, { ...evidenceTarget, page: 1, pageSize: 1 }),
        { signal },
      ),
    enabled: !!evidenceTarget,
  });
  const apply = useMutation({
    mutationFn: () =>
      api<ImportBatch>(`/imports/${batchId}/apply`, {
        method: 'POST',
        body: JSON.stringify({ expectedRevision: batch.data?.expectedRevision }),
      }),
    onSuccess: async (data) => {
      setConfirm(false);
      client.setQueryData(['import', batchId], data);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['import', batchId] }),
        client.invalidateQueries({ queryKey: ['imports'] }),
        client.invalidateQueries({ queryKey: ['rows'] }),
        client.invalidateQueries({ queryKey: ['analytics'] }),
      ]);
    },
  });
  if (batch.isPending) return <LoadingState />;
  if (batch.error) return <ErrorState error={batch.error} retry={() => batch.refetch()} />;
  const data = batch.data!;
  const destination =
    data.status === 'APPLIED' && hasModule(user, data.module)
      ? moduleDetailDestination(data.module, data.dataset)
      : undefined;
  const sourceDownloadBlocked = data.canDownloadSource === false;
  const feedbackDownloadBlocked = data.canDownloadFeedback === false;
  const downloadBlocked = sourceDownloadBlocked || feedbackDownloadBlocked;
  const allowed =
    canWrite(user) && data.status === 'READY' && data.canApply && data.expectedRevision !== undefined;
  const partitionFields = Array.from(
    new Set((data.partitions || []).flatMap((partition) => Object.keys(partition))),
  );
  const previewFields = Array.from(
    new Set((preview.data?.items || []).flatMap((row) => Object.keys(row.normalizedValues || {}))),
  );
  const displayedEvidence = evidenceTarget ? sourceRow.data?.items[0] : evidence;
  return (
    <>
      <Link className="small" to="/imports">
        <ArrowLeftOutlined /> 返回导入中心
      </Link>
      <PageHeader
        eyebrow="IMPORT DETAIL"
        title={data.filename}
        description={`批次 ${data.id}`}
        extra={
          <>
            {destination && (
              <Button
                type="primary"
                onClick={() => {
                  void client.invalidateQueries({ queryKey: ['rows', data.dataset] });
                  void client.invalidateQueries({ queryKey: ['analytics', data.module] });
                  navigate(destination.path);
                }}
              >
                查看已生效明细
              </Button>
            )}
            <Button
              icon={<DownloadOutlined aria-hidden />}
              disabled={sourceDownloadBlocked}
              aria-describedby={sourceDownloadBlocked ? 'import-download-reason' : undefined}
              href={sourceDownloadBlocked ? undefined : apiUrl(`/imports/${batchId}/source`)}
            >
              原始文件
            </Button>
            <Button
              disabled={feedbackDownloadBlocked}
              aria-describedby={feedbackDownloadBlocked ? 'import-download-reason' : undefined}
              href={feedbackDownloadBlocked ? undefined : apiUrl(`/imports/${batchId}/feedback`)}
            >
              下载纠错报告
            </Button>
            {canWrite(user) && (
              <Link
                className="ant-btn ant-btn-default"
                to={`/imports/new?revisionOf=${encodeURIComponent(batchId)}&templateId=${encodeURIComponent(data.templateId)}`}
              >
                上传修订版本
              </Link>
            )}
            <Button type="primary" disabled={!allowed} onClick={() => setConfirm(true)}>
              确认生效
            </Button>
          </>
        }
      />
      {downloadBlocked && (
        <Alert
          id="import-download-reason"
          type="warning"
          showIcon
          title="文件下载受限"
          description={
            data.downloadBlockingReason || '服务端已限制此批次的文件下载，仍可查看已授权的事实行与问题列表。'
          }
          style={{ marginBottom: 16 }}
        />
      )}
      <section className="surface">
        <div className="surface-heading">
          <h2>处理状态</h2>
          <StatusTag status={data.status} />
        </div>
        <div className="surface-body">
          <Progress
            percent={data.progress ?? 0}
            status={
              data.status === 'FAILED' || data.status === 'INVALID'
                ? 'exception'
                : data.status === 'APPLIED'
                  ? 'success'
                  : 'normal'
            }
            size="small"
          />
          <Descriptions
            size="small"
            column={3}
            items={[
              { key: 'stage', label: '当前阶段', children: data.stage },
              { key: 'template', label: '模板', children: `${data.templateId} · v${data.templateVersion}` },
              { key: 'created', label: '创建时间', children: formatTime(data.createdAt) },
              { key: 'applied', label: '生效时间', children: formatTime(data.appliedAt) },
              {
                key: 'revision',
                label: '修订自',
                children: data.revisionOf ? (
                  <Link to={`/imports/${data.revisionOf}`}>{data.revisionOf}</Link>
                ) : (
                  '首次导入'
                ),
              },
            ]}
          />
          {data.blockingReason && (
            <Alert
              style={{ marginTop: 16 }}
              type={data.status === 'FAILED' ? 'error' : 'warning'}
              showIcon
              title={data.blockingReason}
            />
          )}
          {data.status === 'INVALID' && (
            <p className="small muted" style={{ margin: '14px 0 0' }}>
              业务校验未通过，原有生效数据未改变。下载纠错报告，修正原文件后上传修订版本。
            </p>
          )}
          {data.status === 'FAILED' && (
            <p className="small muted" style={{ margin: '14px 0 0' }}>
              系统处理失败。保留此批次编号以便排查，源文件与既有生效版本不会被覆盖。
            </p>
          )}
        </div>
      </section>
      <div className="metric-band">
        {[
          { label: '源数据行', value: data.totalRows },
          { label: '通过校验', value: data.validRows },
          { label: '阻断错误行', value: data.errorRows, danger: true },
          { label: '警告行', value: data.warningRows },
        ].map((item) => (
          <div className="metric" key={item.label}>
            <div className="metric-label">{item.label}</div>
            <div className={`metric-value ${item.danger && item.value ? 'danger' : ''}`}>
              {item.value?.toLocaleString('zh-CN') ?? '—'}
            </div>
          </div>
        ))}
      </div>
      <section className="surface">
        <div className="surface-heading">
          <h2>版本分区</h2>
          <span className="section-note">确认生效时，以下分区同时切换版本</span>
        </div>
        <Table
          className="financial-table"
          rowKey={(partition) => JSON.stringify(partition)}
          size="small"
          pagination={false}
          dataSource={data.partitions || []}
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: <EmptyState description="尚未解析出分区" /> }}
          columns={partitionFields.map((field) => ({
            title:
              (
                {
                  companyId: '公司',
                  dataset: '数据集',
                  period: '期间',
                  ledger: '账簿',
                  currency: '币种',
                  fundId: '基金',
                  asOfDate: '快照日期',
                  currentVersion: '当前版本',
                } as Record<string, string>
              )[field] || field,
            dataIndex: field,
            render: (value) => <PlainValue value={value} />,
          }))}
        />
      </section>
      <Tabs
        style={{ marginTop: 22 }}
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: 'issues',
            label: `校验问题（${data.errorRows + data.warningRows} 行）`,
            children: (
              <section className="surface">
                <form
                  className="filter-grid"
                  onSubmit={(event) => {
                    event.preventDefault();
                    setIssueFilters(issueDraft);
                    setPage(1);
                  }}
                >
                  <label className="filter-field">
                    问题级别
                    <Select
                      aria-label="问题级别"
                      allowClear
                      placeholder="全部级别"
                      value={issueDraft.severity || undefined}
                      onChange={(severity) => setIssueDraft({ ...issueDraft, severity: severity || '' })}
                      options={[
                        { value: 'ERROR', label: '阻断错误' },
                        { value: 'WARNING', label: '警告' },
                      ]}
                    />
                  </label>
                  <label className="filter-field">
                    规则代码
                    <Input
                      value={issueDraft.code}
                      onChange={(event) => setIssueDraft({ ...issueDraft, code: event.target.value })}
                    />
                  </label>
                  <label className="filter-field">
                    工作表
                    <Input
                      value={issueDraft.sheet}
                      onChange={(event) => setIssueDraft({ ...issueDraft, sheet: event.target.value })}
                    />
                  </label>
                  <label className="filter-field">
                    源行号
                    <Input
                      inputMode="numeric"
                      value={issueDraft.row}
                      onChange={(event) => setIssueDraft({ ...issueDraft, row: event.target.value })}
                    />
                  </label>
                  <Button type="primary" htmlType="submit">
                    筛选问题
                  </Button>
                </form>
                {issues.error ? (
                  <ErrorState error={issues.error} retry={() => issues.refetch()} />
                ) : (
                  <Table<ImportIssue>
                    className="financial-table"
                    size="small"
                    rowKey="id"
                    loading={issues.isFetching}
                    dataSource={issues.data?.items || []}
                    scroll={{ x: 1100 }}
                    locale={{
                      emptyText: (
                        <EmptyState
                          description={
                            processing.includes(data.status) ? '正在生成校验结果' : '此筛选范围无校验问题'
                          }
                        />
                      ),
                    }}
                    pagination={{
                      current: page,
                      pageSize: 50,
                      total: issues.data?.total || 0,
                      showSizeChanger: false,
                      onChange: setPage,
                    }}
                    columns={[
                      {
                        title: '级别',
                        dataIndex: 'severity',
                        width: 100,
                        render: (status) => <StatusTag status={status} />,
                      },
                      {
                        title: '位置',
                        width: 135,
                        render: (_, issue) => (
                          <Button
                            type="link"
                            size="small"
                            aria-label={`查看 ${issue.sheet} 第 ${issue.row} 行`}
                            onClick={() => {
                              setEvidence(undefined);
                              setEvidenceTarget({ sheet: issue.sheet, row: issue.row });
                            }}
                          >
                            {issue.sheet} · {issue.column}
                            {issue.row}
                          </Button>
                        ),
                      },
                      { title: '字段', dataIndex: 'label', width: 120 },
                      {
                        title: '原始值',
                        dataIndex: 'sourceValue',
                        width: 125,
                        render: (value) => <PlainValue value={value} />,
                      },
                      { title: '问题说明', dataIndex: 'message', width: 240 },
                      { title: '修正建议', dataIndex: 'suggestion', width: 260 },
                      { title: '规则', dataIndex: 'code', width: 170 },
                    ]}
                  />
                )}
              </section>
            ),
          },
          {
            key: 'preview',
            label: '源行预览',
            children: (
              <section className="surface">
                {preview.error ? (
                  <ErrorState error={preview.error} />
                ) : (
                  <Table<PreviewRow>
                    className="financial-table"
                    rowKey="id"
                    size="small"
                    loading={preview.isFetching}
                    dataSource={preview.data?.items || []}
                    scroll={{ x: 'max-content' }}
                    pagination={{
                      current: previewPage,
                      pageSize: 50,
                      total: preview.data?.total || 0,
                      showSizeChanger: false,
                      onChange: setPreviewPage,
                    }}
                    columns={[
                      {
                        title: '源位置',
                        key: 'position',
                        width: 150,
                        render: (_, row) => `${row.sheet} / ${row.row}`,
                      },
                      ...previewFields.map((field) => ({
                        title: field,
                        key: field,
                        width: 160,
                        render: (_: unknown, row: PreviewRow) => (
                          <PlainValue value={row.normalizedValues?.[field]} />
                        ),
                      })),
                      {
                        title: '校验问题',
                        key: 'issues',
                        width: 100,
                        render: (_, row) =>
                          row.hasErrors
                            ? '有阻断错误'
                            : row.hasWarnings
                              ? '有警告'
                              : row.issues?.length || '—',
                      },
                      {
                        title: '来源',
                        fixed: 'right',
                        width: 100,
                        render: (_, row) => (
                          <Button
                            type="link"
                            size="small"
                            onClick={() => {
                              setEvidenceTarget(undefined);
                              setEvidence(row);
                            }}
                          >
                            查看源行
                          </Button>
                        ),
                      },
                    ]}
                  />
                )}
              </section>
            ),
          },
        ]}
      />
      <Modal
        title="确认此批次生效"
        open={confirm}
        onCancel={() => setConfirm(false)}
        onOk={() => apply.mutate()}
        okText="生效此批次"
        cancelText="继续核对"
        confirmLoading={apply.isPending}
      >
        <p>本批次的 {data.partitions?.length || 0} 个分区将在同一事务中生效，历史版本继续保留。</p>
        <p className="small muted">若期间已锁定或数据版本已变化，系统会拒绝本次操作，请刷新并重新核对。</p>
        {apply.error && <ErrorState error={apply.error} />}
      </Modal>
      <Drawer
        title="源行对照"
        open={!!evidence || !!evidenceTarget}
        size={680}
        onClose={() => {
          setEvidence(undefined);
          setEvidenceTarget(undefined);
        }}
      >
        <p className="small muted">
          {displayedEvidence?.sheet || evidenceTarget?.sheet} · 第{' '}
          {displayedEvidence?.row || evidenceTarget?.row} 行
        </p>
        {evidenceTarget && sourceRow.isPending ? (
          <LoadingState />
        ) : evidenceTarget && sourceRow.error ? (
          <ErrorState error={sourceRow.error} retry={() => sourceRow.refetch()} />
        ) : !displayedEvidence ? (
          <EmptyState description="此位置暂无源行记录" />
        ) : (
          <Table
            className="financial-table source-values"
            rowKey="field"
            size="small"
            pagination={false}
            dataSource={Array.from(
              new Set([
                ...Object.keys(displayedEvidence.sourceValues || {}),
                ...Object.keys(displayedEvidence.normalizedValues || {}),
              ]),
            ).map((field) => ({
              field,
              source: displayedEvidence.sourceValues[field],
              normalized: displayedEvidence.normalizedValues[field],
            }))}
            columns={[
              { title: '字段', dataIndex: 'field' },
              { title: '原始值', dataIndex: 'source', render: (value) => <PlainValue value={value} /> },
              { title: '规范值', dataIndex: 'normalized', render: (value) => <PlainValue value={value} /> },
            ]}
          />
        )}
      </Drawer>
    </>
  );
}
