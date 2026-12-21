import { useState } from 'react';
import { Button, Modal, Segmented } from 'antd';
import { hasModule, useUser } from '../auth/session';
import { ImportPanel, type ImportContext } from '../imports/ImportPanel';
import { ExportPanel } from '../datasets/ExportPanel';

export function TransferDialog({
  open = true,
  onClose,
  initialSection = 'export',
  importContext,
  initialJobId,
}: {
  open?: boolean;
  onClose: () => void;
  initialSection?: 'import' | 'export';
  importContext?: ImportContext;
  initialJobId?: string;
}) {
  const canImport = hasModule(useUser(), 'imports');
  const [section, setSection] = useState(initialSection);
  const [importVisited, setImportVisited] = useState(initialSection === 'import' && canImport);
  const [exportVisited, setExportVisited] = useState(initialSection === 'export' || !canImport);
  const current = section === 'import' && canImport ? 'import' : 'export';
  return (
    <Modal
      title="导入导出"
      open={open}
      onCancel={onClose}
      centered
      width="min(1180px, calc(100vw - 48px))"
      styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
      footer={<Button onClick={onClose}>关闭导入导出</Button>}
    >
      <Segmented<'import' | 'export'>
        aria-label="导入导出类型"
        value={current}
        options={[
          { label: '导入', value: 'import', disabled: !canImport },
          { label: '导出', value: 'export' },
        ]}
        onChange={(value) => {
          setSection(value);
          if (value === 'import') setImportVisited(true);
          else setExportVisited(true);
        }}
      />
      {canImport && importVisited && (
        <div hidden={current !== 'import'}>
          <ImportPanel
            initialView="history"
            {...importContext}
            active={open && current === 'import'}
            onClose={onClose}
          />
        </div>
      )}
      {(exportVisited || current === 'export') && (
        <div hidden={current !== 'export'}>
          <ExportPanel initialJobId={initialJobId} active={open && current === 'export'} />
        </div>
      )}
    </Modal>
  );
}
