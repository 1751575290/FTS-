import { useRef, useState } from 'react';
import { Alert, Button, Select, Steps, Table, Tag, Upload } from 'antd';
import { ArrowLeftOutlined, FileExcelOutlined, UploadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { api, apiUrl } from '../../api/client';
import type { ImportBatch, Template } from '../../api/types';
import { ErrorState, PageHeader } from '../../components/States';
import { canWrite, hasModule, useUser } from '../auth/session';
import { DateField } from '../../components/DateField';
import { isFinancialModule, moduleDetailDestination } from './moduleImportNavigation';
export function ImportWizard({
  initialTemplate = '',
  revisionOf,
  module,
  dataset,
  embedded = false,
  onViewBatch,
}: {
  initialTemplate?: string;
  revisionOf?: string;
  module?: string;
  dataset?: string;
  embedded?: boolean;
  onViewBatch?: (id: string) => void;
}) {
  const user = useUser();
  const navigate = useNavigate();
  const client = useQueryClient();
  const writable = canWrite(user) && hasModule(user, 'imports');
  const invalidModule = module !== undefined && (!isFinancialModule(module) || !hasModule(user, module));
  const [templateId, setTemplateId] = useState(initialTemplate);
  const [file, setFile] = useState<File>();
  const [period, setPeriod] = useState('');
  const idempotency = useRef({ fingerprint: '', key: '' });
  const catalog = useQuery({
    queryKey: ['templates'],
    queryFn: ({ signal }) => api<Template[]>('/templates', { signal }),
  });
  const templates = (catalog.data || []).filter(
    (template) =>
      template.status === 'ACTIVE' &&
      hasModule(user, template.module) &&
      !invalidModule &&
      (!dataset || template.dataset === dataset) &&
      (!module || template.module === module),
  );
  const selectedTemplate = templates.find((template) => template.id === templateId);
  const manifest = useQuery({
    queryKey: ['template', templateId],
    queryFn: ({ signal }) => api<Template>(`/templates/${encodeURIComponent(templateId)}`, { signal }),
    enabled: !!selectedTemplate,
  });
  const selectedManifest =
    selectedTemplate &&
    manifest.data?.status === 'ACTIVE' &&
    manifest.data.id === selectedTemplate.id &&
    manifest.data.module === selectedTemplate.module &&
    manifest.data.dataset === selectedTemplate.dataset &&
    String(manifest.data.version) === String(selectedTemplate.version)
      ? manifest.data
      : undefined;
  const destination =
    selectedTemplate && moduleDetailDestination(selectedTemplate.module, selectedTemplate.dataset);
  const upload = useMutation({
    mutationFn: async () => {
      if (!file || !selectedManifest || !writable) throw new Error('请先选择已授权模板与源文件');
      const fingerprint = `${file.name}:${file.size}:${file.lastModified}:${templateId}:${selectedManifest.version}:${period}:${revisionOf || ''}`;
      if (idempotency.current.fingerprint !== fingerprint)
        idempotency.current = { fingerprint, key: crypto.randomUUID() };
      const body = new FormData();
      body.append('file', file);
      body.append('templateId', templateId);
      body.append('templateVersion', String(selectedManifest.version));
      body.append('autoApplyNew', 'true');
      if (period) body.append('period', period);
      if (revisionOf) body.append('revisionOf', revisionOf);
      return api<ImportBatch>('/imports', {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': idempotency.current.key },
      });
    },
    onSuccess: (batch) => {
      void client.invalidateQueries({ queryKey: ['imports'] });
      if (onViewBatch) onViewBatch(batch.id);
      else navigate(`/imports/${batch.id}?tab=preview`);
    },
  });
  const instructions = selectedManifest?.instructions;
  return (
    <>
      {!embedded && (
        <Link className="small" to="/imports">
          <ArrowLeftOutlined /> 返回导入记录
        </Link>
      )}
      {!embedded && destination && (
        <Link className="small" style={{ marginLeft: 20 }} to={destination.path}>
          返回{destination.title}明细
        </Link>
      )}
      <PageHeader
        eyebrow="FIXED TEMPLATE IMPORT"
        title="导入财务数据"
        description="上传完成后可关闭窗口。新增数据校验通过后在后台自动导入，重复数据或覆盖更新需核对确认。"
      />
      <Steps
        className="workflow-steps"
        size="small"
        current={upload.data ? 2 : file ? 1 : 0}
        items={[{ title: '选择模板' }, { title: '上传源文件' }, { title: '检测重复' }, { title: '导入结果' }]}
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
      {!writable && (
        <Alert
          style={{ marginBottom: 20 }}
          type="warning"
          showIcon
          title="上传需要维护员角色及导入模块权限"
        />
      )}
      {invalidModule ? (
        <Alert
          type="error"
          showIcon
          title="当前模块未获授权"
          description="请从已授权的财务模块重新进入导入。"
          style={{ marginBottom: 20 }}
        />
      ) : !catalog.isPending && !catalog.error && templateId && !selectedTemplate ? (
        <Alert
          type="warning"
          showIcon
          title="此入口的模板不可用"
          description="模板不属于当前模块、未获授权或已停用，请重新选择。"
          style={{ marginBottom: 20 }}
        />
      ) : null}
      <div className="split-panel">
        <section className="surface">
          <div className="surface-heading">
            <h2>模板与源文件</h2>
            <Tag>固定模板 · 确定性校验</Tag>
          </div>
          <div className="surface-body">
            <div className="import-template-period">
              <label className="filter-field">
                数据模板 / 版本
                <Select
                  aria-label="数据模板"
                  placeholder="选择已发布的标准模板"
                  loading={catalog.isPending}
                  value={selectedTemplate?.id}
                  onChange={setTemplateId}
                  options={templates.map((template) => ({
                    value: template.id,
                    label: `${template.name} · v${template.version}`,
                  }))}
                />
              </label>
              <label className="filter-field">
                默认期间（可选）
                <DateField aria-label="默认期间" value={period} onChange={setPeriod} />
              </label>
            </div>
            {catalog.error && <ErrorState error={catalog.error} retry={() => catalog.refetch()} />}
            {manifest.error && <ErrorState error={manifest.error} />}
            {selectedManifest && (
              <div
                style={{
                  margin: '14px 0 20px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span className="small muted">
                  {selectedManifest.fieldCount ?? selectedManifest.fields?.length} 个字段 · 版本{' '}
                  {selectedManifest.version}
                </span>
                <Button size="small" href={apiUrl(`/templates/${encodeURIComponent(templateId)}/download`)}>
                  下载模板与示例
                </Button>
              </div>
            )}
            <p className="small muted" style={{ marginTop: 10 }}>
              仅在模板允许时补充缺省分区信息；文件中的已有内容仍由服务端校验。
            </p>
            {selectedTemplate?.id === 'revenue_cost-v1' && (
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 12 }}
                title="支持收入成本标准模板或原始收入成本工作簿"
                description="原始工作簿按已确认的主表字段识别，使用人民币元、基准账簿及表内汇率快照；不重复导入透视或披露页。缺公司编码等问题会逐行反馈，有阻断错误时整批不生效。"
              />
            )}
            <div className="upload-zone">
              <FileExcelOutlined aria-hidden />
              <div style={{ marginTop: 12, fontSize: 13 }}>选择 Excel 源文件</div>
              <div className="small muted" style={{ marginTop: 8 }}>
                {selectedTemplate?.id === 'revenue_cost-v1'
                  ? '标准模板保留机器标识页；原始工作簿保留主表完整字段与顺序'
                  : '请保留模板中的所有字段与机器标识页'}
              </div>
              <Upload
                aria-label="选择 Excel 文件"
                accept=".xlsx"
                multiple={false}
                maxCount={1}
                showUploadList={false}
                disabled={!writable || invalidModule || upload.isPending}
                beforeUpload={(selectedFile) => {
                  setFile(selectedFile);
                  return false;
                }}
              >
                <Button disabled={!writable || invalidModule || upload.isPending}>选择 Excel 文件</Button>
              </Upload>
              {file && (
                <div className="small" style={{ marginTop: 12 }}>
                  {file.name} · {(file.size / 1024).toFixed(1)} KB
                </div>
              )}
            </div>
            {upload.error && <ErrorState error={upload.error} />}
            <Button
              type="primary"
              aria-label="上传并导入"
              icon={<UploadOutlined aria-hidden />}
              loading={upload.isPending}
              disabled={!file || !selectedManifest || !writable}
              onClick={() => upload.mutate()}
            >
              上传并导入
            </Button>
          </div>
          {selectedManifest?.fields && (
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
                dataSource={selectedManifest.fields}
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
              <li>下载失败数据与原因，在完整数据文件中修正后重新上传。</li>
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
    </>
  );
}
