import { useEffect, useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Input, Modal, Progress, Select, Table, Tabs } from 'antd';
import { ArrowLeftOutlined, DownloadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { RouteButton } from '../../components/RouteButton';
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
import { ImportReview } from './ImportReview';
import { ImportResultTable, type PreviewRow } from './ImportResultTable';

const processing = ['QUEUED', 'PARSING', 'VALIDATING', 'APPLYING'];
export function ImportDetail({
  batchId,
  embedded = false,
  active = true,
  onRevision,
  onOpenBatch,
  onViewData,
  initialTab = 'issues',
}: {
  batchId: string;
  embedded?: boolean;
  active?: boolean;
  onRevision?: (batch: ImportBatch) => void;
  onOpenBatch?: (id: string) => void;
  onViewData?: () => void;
  initialTab?: 'issues' | 'preview';
}) {
  const user = useUser();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [tab, setTab] = useState<string>(initialTab);
  const [issueDraft, setIssueDraft] = useState({ severity: '', code: '', sheet: '', row: '' });
  const [issueFilters, setIssueFilters] = useState(issueDraft);
  const [page, setPage] = useState(1);
  const [evidence, setEvidence] = useState<PreviewRow>();
  const [evidenceTarget, setEvidenceTarget] = useState<{ sheet: string; row: number }>();
  const batch = useQuery({
    queryKey: ['import', batchId],
    queryFn: ({ signal }) => api<ImportBatch>(`/imports/${batchId}`, { signal }),
    enabled: active,
    refetchInterval: (query) =>
      active && processing.includes(query.state.data?.status || '') ? 1500 : false,
  });
  const issues = useQuery({
    queryKey: ['import-issues', batchId, batch.data?.status, issueFilters, page],
    queryFn: ({ signal }) =>
      api<Page<ImportIssue>>(apiUrl(`/imports/${batchId}/issues`, { ...issueFilters, page, pageSize: 50 }), {
        signal,
      }),
    enabled:
      active && !!batch.data && ['READY', 'INVALID', 'APPLIED', 'RETURNED'].includes(batch.data.status),
    refetchInterval: active && processing.includes(batch.data?.status || '') ? 2500 : false,
  });
  const sourceRow = useQuery({
    queryKey: ['import-source-row', batchId, batch.data?.status, evidenceTarget],
    queryFn: ({ signal }) =>
      api<Page<PreviewRow>>(
        apiUrl(`/imports/${batchId}/preview`, { ...evidenceTarget, page: 1, pageSize: 1 }),
        { signal },
      ),
    enabled: active && !!evidenceTarget,
  });
  const apply = useMutation({
    mutationFn: (overwriteConfirmed: boolean) =>
      api<ImportBatch>(`/imports/${batchId}/apply`, {
        method: 'POST',
        body: JSON.stringify({ expectedRevision: batch.data?.expectedRevision, overwriteConfirmed }),
      }),
    onSuccess: async (data) => {
      setConfirm(false);
      setTab('preview');
      client.setQueryData(['import', batchId], data);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['import', batchId] }),
        client.invalidateQueries({ queryKey: ['import-preview', batchId] }),
      ]);
    },
  });
  useEffect(() => {
    if (!active || batch.data?.status !== 'APPLIED') return;
    // Activation can complete on the worker or through explicit review in this dialog.
    for (const key of ['imports', 'audit', 'rows', 'analytics', 'tax-data', 'data-versions', 'data-version'])
      void client.invalidateQueries({ queryKey: [key] });
  }, [active, batchId, batch.data?.status, client]);
  if (batch.isPending) return <LoadingState />;
  if (batch.error) return <ErrorState error={batch.error} retry={() => batch.refetch()} />;
  const data = batch.data!;
  const destination =
    data.status === 'APPLIED' && hasModule(user, data.module)
      ? moduleDetailDestination(data.module, data.dataset, data.id)
      : undefined;
  const sourceDownloadBlocked = data.canDownloadSource === false;
  const feedbackDownloadBlocked = data.canDownloadFeedback === false;
  const downloadBlocked = sourceDownloadBlocked || feedbackDownloadBlocked;
  const allowed =
    canWrite(user) && data.status === 'READY' && data.canApply && data.expectedRevision !== undefined;
  const partitions = (data.partitions || []).map((partition) => ({
    ...partition,
    ...((partition.key as Record<string, unknown>) || {}),
  }));
  const partitionFields = Array.from(
    new Set(partitions.flatMap((partition) => Object.keys(partition))),
  ).filter((field) => !['key', 'keyHash', 'activeVersionId', 'revision'].includes(field));
  const overwrites =
    data.requiresOverwriteConfirmation === true ||
    partitions.some((partition) => !!partition.activeVersionId);
  const masterKind =
    data.dataset === 'account_chart' ? '科目' : data.dataset === 'fund_master' ? '基金' : undefined;
  const displayedEvidence = evidenceTarget ? sourceRow.data?.items[0] : evidence;
  return (
    <>
      {!embedded && (
        <Link className="small" to="/imports">
          <ArrowLeftOutlined /> 返回导入记录
        </Link>
      )}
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
                  void client.invalidateQueries({ queryKey: ['tax-data'] });
                  navigate(
                    data.module === 'tax'
                      ? `${destination.path}&view=${crypto.randomUUID()}`
                      : destination.path,
                  );
                  onViewData?.();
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
            {data.canDownloadFailedRows && (
              <Button icon={<DownloadOutlined aria-hidden />} href={apiUrl(`/imports/${batchId}/failures`)}>
                下载失败数据与原因
              </Button>
            )}
            <Button
              disabled={feedbackDownloadBlocked}
              aria-describedby={feedbackDownloadBlocked ? 'import-download-reason' : undefined}
              href={feedbackDownloadBlocked ? undefined : apiUrl(`/imports/${batchId}/feedback`)}
            >
              下载校验报告
            </Button>
            {canWrite(user) &&
              (onRevision ? (
                <Button onClick={() => onRevision(data)}>上传修订版本</Button>
              ) : (
                <RouteButton
                  to={`/imports/new?revisionOf=${encodeURIComponent(batchId)}&templateId=${encodeURIComponent(data.templateId)}`}
                >
                  上传修订版本
                </RouteButton>
              ))}
            <Button
              type="primary"
              disabled={!allowed}
              loading={apply.isPending}
              onClick={() => setConfirm(true)}
            >
              {overwrites ? '确认覆盖更新' : '确认导入'}
            </Button>
          </>
        }
      />
      <ImportReview key={data.id} batch={data} />
      {apply.error && !confirm && <ErrorState error={apply.error} />}
      {data.status === 'APPLIED' && (
        <Alert
          type="success"
          showIcon
          title="导入成功"
          description={'本次已导入 ' + data.totalRows + ' 条数据，可在下方查看成功明细。'}
          style={{ marginBottom: 16 }}
        />
      )}
      {data.status === 'READY' && (
        <Alert
          type={overwrites || data.failureMessage ? 'warning' : 'info'}
          showIcon
          title={
            overwrites && masterKind
              ? `请核对参考集和已有${masterKind}，再确认覆盖更新`
              : overwrites
                ? '检测到已有数据或文件内重复，请核对后确认覆盖更新'
                : data.failureMessage
                  ? '自动导入未生效'
                  : '校验通过，请确认导入'
          }
          description={
            overwrites && masterKind
              ? `在「导入明细」中筛选「覆盖范围内」，核对将被更新的${masterKind}编码、原名称和版本。`
              : overwrites
                ? '下方已标记重复数据和新增内容。确认后全量更新文件包含的公司和期间，其他范围保留。'
                : data.failureMessage
          }
          style={{ marginBottom: 16 }}
        />
      )}
      {data.status === 'INVALID' && (
        <Alert
          type="error"
          showIcon
          title="导入未成功，请修正错误后重新上传"
          description="错误行已标记为导入失败，其余行仅校验通过，尚未入库。请下载失败数据与原因，在完整数据文件中修正后上传。"
          style={{ marginBottom: 16 }}
        />
      )}
      {data.status === 'FAILED' && (
        <Alert
          type="error"
          showIcon
          title="文件处理失败，未导入"
          description={data.failureMessage || '未能完成解析，没有可确认的条目结果。请检查文件格式后重试。'}
          style={{ marginBottom: 16 }}
        />
      )}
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
              data.status === 'FAILED' || data.status === 'INVALID' || data.status === 'RETURNED'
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
                  onOpenBatch ? (
                    <Button type="link" onClick={() => onOpenBatch(data.revisionOf!)}>
                      {data.revisionOf}
                    </Button>
                  ) : (
                    <Link to={`/imports/${data.revisionOf}`}>{data.revisionOf}</Link>
                  )
                ) : (
                  '首次导入'
                ),
              },
            ]}
          />
          {data.blockingReason && data.status !== 'APPLIED' && (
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
          { label: data.status === 'APPLIED' ? '导入成功' : '校验通过，未导入', value: data.validRows },
          { label: '失败条目', value: data.errorRows, danger: true },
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
          <h2>导入范围</h2>
          <span className="section-note">
            {masterKind
              ? '按公司和参考集核对范围，同编码主数据请查看导入明细'
              : '按公司和期间核对新增与覆盖范围'}
          </span>
        </div>
        <Table
          className="financial-table"
          rowKey={(partition) => JSON.stringify(partition)}
          size="small"
          pagination={false}
          dataSource={partitions}
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: <EmptyState description="尚未解析出分区" /> }}
          columns={[
            {
              title: '处理方式',
              key: 'change',
              render: (_, partition) =>
                masterKind
                  ? partition.activeVersionId
                    ? '替换参考集'
                    : '新增参考集'
                  : partition.activeVersionId
                    ? '覆盖更新'
                    : '新增范围',
            },
            ...partitionFields.map((field) => ({
              title:
                (
                  {
                    companyId: '公司',
                    reportingCompanyId: '报送公司',
                    dataset: '数据集',
                    period: '期间',
                    ledger: '账簿',
                    currency: '币种',
                    fundId: '基金',
                    asOfDate: '快照日期',
                    currentVersion: '当前版本',
                    rowCount: '上传条数',
                    referenceSetId: '参考集',
                  } as Record<string, string>
                )[field] || field,
              dataIndex: field,
              render: (value: unknown) => <PlainValue value={value} />,
            })),
          ]}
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
            label: '导入明细',
            children: (
              <ImportResultTable
                batch={data}
                active={active && tab === 'preview'}
                onSource={(row) => {
                  setEvidenceTarget(undefined);
                  setEvidence(row);
                }}
              />
            ),
          },
          ...(partitions.some((partition) => !!partition.activeVersionId)
            ? [
                {
                  key: 'existing',
                  label: '将覆盖的原数据',
                  children: (
                    <ImportResultTable
                      batch={data}
                      active={active && tab === 'existing'}
                      existing
                      onSource={(row) => {
                        setEvidenceTarget(undefined);
                        setEvidence(row);
                      }}
                    />
                  ),
                },
              ]
            : []),
        ]}
      />
      <Modal
        title={overwrites ? '确认覆盖更新' : '确认导入数据'}
        open={confirm}
        onCancel={() => setConfirm(false)}
        onOk={() => apply.mutate(overwrites)}
        okText={overwrites ? '确认覆盖并导入' : '开始导入'}
        cancelText="继续核对"
        confirmLoading={apply.isPending}
      >
        <p>
          将导入 {data.totalRows} 条数据，涉及 {data.partitions?.length || 0} 个数据范围。历史版本继续保留。
        </p>
        {overwrites && (
          <Alert
            type="warning"
            showIcon
            title={
              masterKind
                ? `即使是新增参考集，同一公司的同编码${masterKind}也会被更新。请核对原名称和版本。`
                : '请确认已核对重复明细和将覆盖的原数据。文件内重复行不会自动删除。'
            }
          />
        )}
        <p>
          {masterKind
            ? '请提供完整参考集。替换参考集时，本次遗漏且未被其他参考集引用的原有编码可能会停用。'
            : '仅全量覆盖文件包含的公司、期间及对应数据分区；未出现的公司和期间保留。同一分区内请提供完整数据。'}
        </p>
        <p className="small muted">
          {masterKind
            ? '若主数据或参考集版本已变化，请重新上传完整文件并校验。'
            : '若数据版本已变化，请重新上传完整文件并校验；若期间已锁定，需先重开该期间。'}
        </p>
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
