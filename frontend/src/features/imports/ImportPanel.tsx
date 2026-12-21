import { useState } from 'react';
import { Button, Space } from 'antd';
import { ImportWizard } from './ImportWizard';
import { ImportDetail } from './ImportDetail';
import { ImportList } from './ImportList';
import { TemplateCatalog } from './TemplateCatalog';

export interface ImportContext {
  module?: string;
  templateId?: string;
  dataset?: string;
  initialView?: 'new' | 'history';
  initialBatchId?: string;
  initialDetailTab?: 'issues' | 'preview';
}

export function ImportPanel({
  active = true,
  onClose,
  module,
  templateId,
  dataset,
  initialView = 'new',
  initialBatchId,
  initialDetailTab,
}: ImportContext & {
  active?: boolean;
  onClose: () => void;
}) {
  const [view, setView] = useState<'new' | 'history' | 'detail' | 'templates'>(
    initialBatchId ? 'detail' : initialView,
  );
  const [historyVisited, setHistoryVisited] = useState(initialView === 'history');
  const [batchId, setBatchId] = useState<string | undefined>(initialBatchId);
  const [autoImportNew, setAutoImportNew] = useState(false);
  const [workflow, setWorkflow] = useState({
    module,
    dataset,
    templateId,
    revisionOf: undefined as string | undefined,
  });
  const showHistory = () => {
    setHistoryVisited(true);
    setView('history');
  };
  const showBatch = (id: string, newlyUploaded = false) => {
    setAutoImportNew(newlyUploaded);
    setBatchId(id);
    setView('detail');
  };
  const startImport = () => {
    setWorkflow({ module, dataset, templateId, revisionOf: undefined });
    setView('new');
  };
  return (
    <>
      <div className="table-toolbar">
        <strong>
          {view === 'history'
            ? '导入记录'
            : view === 'templates'
              ? '标准模板库'
              : view === 'detail'
                ? '导入详情'
                : '导入数据'}
        </strong>
        <Space>
          {view !== 'history' && <Button onClick={showHistory}>返回导入记录</Button>}
          {view === 'detail' && <Button onClick={startImport}>继续导入</Button>}
        </Space>
      </div>
      {historyVisited && (
        <div hidden={view !== 'history'}>
          <ImportList
            embedded
            active={active && view === 'history'}
            onOpenBatch={showBatch}
            onNewImport={startImport}
            onTemplates={() => setView('templates')}
          />
        </div>
      )}
      {view === 'templates' && (
        <TemplateCatalog
          embedded
          onUseTemplate={(template) => {
            setWorkflow({
              module: undefined,
              dataset: template.dataset,
              templateId: template.id,
              revisionOf: undefined,
            });
            setView('new');
          }}
        />
      )}
      {view === 'detail' && batchId && (
        <ImportDetail
          key={batchId}
          batchId={batchId}
          initialTab={batchId === initialBatchId ? initialDetailTab : 'preview'}
          active={active}
          autoImportNew={autoImportNew}
          embedded
          onOpenBatch={showBatch}
          onViewData={onClose}
          onRevision={(batch) => {
            setWorkflow({
              module: undefined,
              dataset: batch.dataset,
              templateId: batch.templateId,
              revisionOf: batch.id,
            });
            setView('new');
          }}
        />
      )}
      {view === 'new' && (
        <ImportWizard
          key={`${workflow.templateId || ''}:${workflow.revisionOf || ''}`}
          module={workflow.module}
          dataset={workflow.dataset}
          initialTemplate={workflow.templateId}
          revisionOf={workflow.revisionOf}
          embedded
          onViewBatch={(id) => showBatch(id, true)}
        />
      )}
    </>
  );
}
