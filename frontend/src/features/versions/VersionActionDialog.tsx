import { useState } from 'react';
import { Alert, Input, Modal } from 'antd';
import { useMutation } from '@tanstack/react-query';
import { api } from '../../api/client';
import { ErrorState } from '../../components/States';
import type { DataVersion, VersionDetail } from './versionTypes';

export function VersionActionDialog({
  versions,
  restore,
  onClose,
  onSuccess,
}: {
  versions: DataVersion[];
  restore?: VersionDetail;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [reason, setReason] = useState('');
  const action = useMutation({
    mutationFn: async (): Promise<DataVersion | { deletedCount: number }> =>
      restore
        ? api<DataVersion>(`/data-versions/${encodeURIComponent(restore.id)}/restore`, {
            method: 'POST',
            body: JSON.stringify({ expectedRevision: restore.expectedRevision, reason: reason.trim() }),
          })
        : api<{ deletedCount: number }>('/data-versions/delete', {
            method: 'POST',
            body: JSON.stringify({ ids: versions.map((v) => v.id), reason: reason.trim() }),
          }),
    onSuccess: (result) =>
      onSuccess(
        'versionNumber' in result
          ? `已恢复为新版本 V${result.versionNumber}`
          : `已删除 ${result.deletedCount} 个历史版本`,
      ),
  });
  const label = restore ? '恢复理由' : '删除理由';
  return (
    <Modal
      open
      title={restore ? '确认恢复版本' : '删除数据版本'}
      onCancel={onClose}
      closable={!action.isPending}
      mask={{ closable: false }}
      keyboard={!action.isPending}
      okText={restore ? '确认恢复' : '确认删除'}
      cancelText="取消"
      onOk={() => action.mutate()}
      confirmLoading={action.isPending}
      okButtonProps={{ danger: !restore, disabled: !reason.trim() || reason.trim().length > 2000 }}
      cancelButtonProps={{ disabled: action.isPending }}
    >
      <Alert
        showIcon
        type="warning"
        title={
          restore
            ? `将 V${restore.versionNumber} 恢复为当前数据，并生成新的版本号`
            : `将删除所选 ${versions.length} 个历史版本`
        }
        description={
          restore
            ? '仅替换下列公司和期间内该版本包含的数据，其他范围保留。'
            : '删除后不可恢复为当前数据，原始来源和操作记录仍保留。'
        }
      />
      <div className="version-confirm-scope">
        {versions.map((version) => (
          <p key={version.id}>
            <strong>
              {version.datasetName} · V{version.versionNumber}
            </strong>
            <br />
            {version.companies.map((c) => c.name).join('、')} · {version.periods.join('、') || '参考数据'} ·{' '}
            {version.rowCount.toLocaleString()} 条
          </p>
        ))}
      </div>
      <label htmlFor="version-operation-reason">
        {label} <span className="muted">（必填）</span>
      </label>
      <Input.TextArea
        id="version-operation-reason"
        aria-label={label}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        rows={3}
        maxLength={2000}
        showCount
        style={{ marginTop: 8, marginBottom: 24 }}
      />
      {action.error && <ErrorState error={action.error} />}
    </Modal>
  );
}
