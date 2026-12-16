import { useRef, useState } from 'react';
import { Alert, Button, Input, Select, Steps, Table, Tag } from 'antd';
import { ArrowLeftOutlined, FileExcelOutlined, UploadOutlined } from '@ant-design/icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, apiUrl } from '../../api/client';
import type { ImportBatch, Template } from '../../api/types';
import { ErrorState, PageHeader } from '../../components/States';
import { canWrite, useUser } from '../auth/session';
export function ImportWizard({
  initialTemplate = '',
  revisionOf,
}: {
  initialTemplate?: string;
  revisionOf?: string;
}) {
  const user = useUser();
  const [templateId, setTemplateId] = useState(initialTemplate);
  const [file, setFile] = useState<File>();
  const [companyId, setCompanyId] = useState('');
  const [period, setPeriod] = useState('');
  const idempotency = useRef({ fingerprint: '', key: '' });
  const catalog = useQuery({
    queryKey: ['templates'],
    queryFn: ({ signal }) => api<Template[]>('/templates', { signal }),
  });
  const manifest = useQuery({
    queryKey: ['template', templateId],
    queryFn: ({ signal }) => api<Template>(`/templates/${encodeURIComponent(templateId)}`, { signal }),
    enabled: !!templateId,
  });
  const upload = useMutation({
    mutationFn: async () => {
      if (!file || !manifest.data || !canWrite(user)) throw new Error('请先选择已授权模板与源文件');
      const fingerprint = `${file.name}:${file.size}:${file.lastModified}:${templateId}:${manifest.data.version}:${companyId}:${period}:${revisionOf || ''}`;
      if (idempotency.current.fingerprint !== fingerprint)
        idempotency.current = { fingerprint, key: crypto.randomUUID() };
      const body = new FormData();
      body.append('file', file);
      body.append('templateId', templateId);
      body.append('templateVersion', String(manifest.data.version));
      if (companyId) body.append('companyId', companyId);
      if (period) body.append('period', period);
      if (revisionOf) body.append('revisionOf', revisionOf);
      return api<ImportBatch>('/imports', {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': idempotency.current.key },
      });
    },
  });
  const instructions = manifest.data?.instructions;
  return (
    <>
      <Link className="small" to="/imports">
        <ArrowLeftOutlined /> 返回导入中心
      </Link>
      <PageHeader
        eyebrow="FIXED TEMPLATE IMPORT"
        title="导入财务数据"
        description="选择固定版本模板，校验通过后再确认生效。"
      />
      <Steps
        className="workflow-steps"
        size="small"
        current={upload.data ? 2 : file ? 1 : 0}
        items={[
          { title: '选择模板' },
          { title: '上传源文件' },
          { title: '校验与核对' },
          { title: '确认生效' },
        ]}
      />
      {revisionOf && (
        <Alert
          style={{ marginBottom: 20 }}
          type="info"
          showIcon
          title={`修订批次：${revisionOf}`}
          description="修订会创建独立批次。既有生效版本在新批次成功生效前保持不变。"
        />
      )}
      {!canWrite(user) && (
        <Alert
          style={{ marginBottom: 20 }}
          type="warning"
          showIcon
          title="当前账号只能查看，上传需要维护员权限"
        />
      )}
      {upload.data ? (
        <section className="surface">
          <div className="surface-body">
            <Alert
              type="success"
              showIcon
              title="文件已接收，校验任务已创建"
              description="请进入批次详情核对分区和校验结果。上传不会自动改变当前生效数据。"
            />
            <p style={{ marginTop: 20 }}>
              <Link className="ant-btn ant-btn-primary" to={`/imports/${upload.data.id}`}>
                查看校验进度
              </Link>
            </p>
          </div>
        </section>
      ) : (
        <div className="split-panel">
          <section className="surface">
            <div className="surface-heading">
              <h2>模板与源文件</h2>
              <Tag>固定模板 · 确定性校验</Tag>
            </div>
            <div className="surface-body">
              <label className="filter-field">
                数据模板 / 版本
                <Select
                  aria-label="数据模板"
                  placeholder="选择已发布的标准模板"
                  loading={catalog.isPending}
                  value={templateId || undefined}
                  onChange={setTemplateId}
                  options={(catalog.data || []).map((template) => ({
                    value: template.id,
                    label: `${template.name} · v${template.version}`,
                    disabled: template.status === 'DISABLED',
                  }))}
                />
              </label>
              {catalog.error && <ErrorState error={catalog.error} retry={() => catalog.refetch()} />}
              {manifest.error && <ErrorState error={manifest.error} />}
              {manifest.data && (
                <div
                  style={{
                    margin: '14px 0 20px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span className="small muted">
                    {manifest.data.fieldCount ?? manifest.data.fields?.length} 个字段 · 版本{' '}
                    {manifest.data.version}
                  </span>
                  <Button size="small" href={apiUrl(`/templates/${encodeURIComponent(templateId)}/download`)}>
                    下载模板与示例
                  </Button>
                </div>
              )}
              <div className="detail-grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 20 }}>
                <label className="filter-field">
                  默认公司（可选）
                  <Select
                    aria-label="默认公司"
                    value={companyId || undefined}
                    allowClear
                    placeholder="以源文件为准"
                    onChange={(value) => setCompanyId(value || '')}
                    options={user.companyIds.map((value) => ({ value, label: value }))}
                  />
                </label>
                <label className="filter-field">
                  默认期间（可选）
                  <Input
                    aria-label="默认期间"
                    type="month"
                    value={period}
                    onChange={(event) => setPeriod(event.target.value)}
                  />
                </label>
              </div>
              <p className="small muted" style={{ marginTop: 10 }}>
                仅在模板允许时补充缺省分区信息；文件中的已有内容仍由服务端校验。
              </p>
              <label className="upload-zone">
                <FileExcelOutlined aria-hidden />
                <div style={{ marginTop: 12, fontSize: 13 }}>选择 Excel 源文件</div>
                <div className="small muted" style={{ marginTop: 8 }}>
                  请保留模板中的所有字段与机器标识页
                </div>
                <input
                  aria-label="选择 Excel 文件"
                  type="file"
                  accept=".xlsx"
                  disabled={!canWrite(user) || upload.isPending}
                  onChange={(event) => setFile(event.target.files?.[0])}
                />
                {file && (
                  <div className="small" style={{ marginTop: 12 }}>
                    {file.name} · {(file.size / 1024).toFixed(1)} KB
                  </div>
                )}
              </label>
              {upload.error && <ErrorState error={upload.error} />}
              <Button
                type="primary"
                aria-label="上传并校验"
                icon={<UploadOutlined aria-hidden />}
                loading={upload.isPending}
                disabled={!file || !manifest.data || !canWrite(user)}
                onClick={() => upload.mutate()}
              >
                上传并校验
              </Button>
            </div>
            {manifest.data?.fields && (
              <>
                <div className="surface-heading">
                  <h3>模板字段预览</h3>
                  <span className="section-note">全字段保留</span>
                </div>
                <Table
                  className="financial-table"
                  size="small"
                  rowKey="key"
                  pagination={{ pageSize: 10, showSizeChanger: false }}
                  dataSource={manifest.data.fields}
                  columns={[
                    { title: '字段名称', dataIndex: 'label' },
                    { title: '类型', dataIndex: 'type', width: 100 },
                    {
                      title: '必填',
                      dataIndex: 'required',
                      width: 65,
                      render: (value) => (value ? '是' : '否'),
                    },
                    { title: '说明', dataIndex: 'description' },
                  ]}
                />
              </>
            )}
          </section>
          <aside className="surface">
            <div className="surface-heading">
              <h3>导入须知</h3>
            </div>
            <div className="surface-body">
              <ol className="help-list">
                <li>模板类型与版本必须明确选择。</li>
                <li>任意分区存在阻断错误，整个批次均不能生效。</li>
                <li>下载纠错报告后修正源文件，再上传修订版本。</li>
                <li>生效会更新对应分区，历史来源持续保留。</li>
                <li>已发布月份需按权限重新打开后才能修订。</li>
              </ol>
              {instructions && (
                <>
                  <div className="surface-heading" style={{ paddingLeft: 0, marginTop: 16 }}>
                    <h3>模板说明</h3>
                  </div>
                  <div className="small muted" style={{ marginTop: 12, lineHeight: 1.9 }}>
                    {Array.isArray(instructions)
                      ? instructions.map((line, index) => <p key={index}>{line}</p>)
                      : instructions}
                  </div>
                </>
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
