import { useRef, useState } from 'react';
import { Alert, Button, Modal, Pagination, Select } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiUrl } from '../../api/client';
import type { Page, SavedView } from '../../api/types';
import { ErrorState } from '../../components/States';
import { SavedViewEditor } from './SavedViewEditor';
export function SavedViews({
  module,
  configuration,
  onRestore,
  accepts,
}: {
  module: string;
  configuration: Record<string, unknown>;
  onRestore: (configuration: Record<string, unknown>) => void;
  accepts?: (view: SavedView) => boolean;
}) {
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [opened, setOpened] = useState(false);
  const [selected, setSelected] = useState<SavedView>();
  const [editing, setEditing] = useState<'new' | 'update'>();
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState('');
  const intent = useRef(0);
  const list = useQuery({
    enabled: opened,
    queryKey: ['views', module, page],
    queryFn: ({ signal }) =>
      api<Page<SavedView>>(apiUrl('/views', { module, page, pageSize: 50 }), { signal }),
  });
  const restore = useMutation({
    mutationFn: (id: string) => api<SavedView>(`/views/${encodeURIComponent(id)}`),
    onSuccess: (view) => {
      if (accepts && !accepts(view)) throw new Error('该视图不适用于当前工作区');
      onRestore(view.configuration);
      setSelected(view);
      setNotice('已恢复个人视图');
    },
  });
  const save = useMutation({
    mutationFn: ({
      name,
      target,
      configuration: snapshot,
    }: {
      name: string;
      target?: SavedView;
      configuration: Record<string, unknown>;
      intent: number;
    }) =>
      api<SavedView>(`/views${target ? `/${encodeURIComponent(target.id)}` : ''}`, {
        method: target ? 'PUT' : 'POST',
        body: JSON.stringify({
          name: name.trim(),
          module,
          configuration: snapshot,
          ...(target && { expectedVersion: target.version }),
        }),
      }),
    onSuccess: async (view, operation) => {
      if (operation.intent === intent.current) {
        setSelected(view);
        setEditing(undefined);
        setNotice('个人视图已保存');
      }
      await client.invalidateQueries({ queryKey: ['views', module] });
    },
  });
  const remove = useMutation({
    mutationFn: (operation: { target: SavedView; intent: number }) =>
      api<void>(`/views/${encodeURIComponent(operation.target.id)}`, { method: 'DELETE' }),
    onSuccess: async (_, operation) => {
      if (operation.intent === intent.current) {
        setSelected(undefined);
        setDeleting(false);
        setNotice('个人视图已删除');
      }
      await client.invalidateQueries({ queryKey: ['views', module] });
    },
  });
  const openEditor = (mode: 'new' | 'update') => {
    intent.current++;
    save.reset();
    setEditing(mode);
    setNotice('');
  };
  return (
    <section className="saved-views" aria-label="个人视图管理">
      <div className="table-toolbar">
        <div className="table-toolbar-actions">
          <span className="small muted">个人视图</span>
          <Select
            aria-label="个人视图"
            onOpenChange={(open) => {
              if (open) setOpened(true);
            }}
            placeholder="选择已保存视图"
            className="saved-view-select"
            value={selected?.id}
            loading={list.isFetching || restore.isPending}
            disabled={restore.isPending}
            options={[
              ...(selected ? [selected] : []),
              ...(list.data?.items || []).filter((view) => view.id !== selected?.id),
            ]
              .filter((view) => !accepts || accepts(view))
              .map((view) => ({ value: view.id, label: view.name }))}
            onChange={(id) => {
              intent.current++;
              setNotice('');
              restore.mutate(id);
            }}
          />
          {(list.data?.total || 0) > 50 && (
            <Pagination
              simple
              size="small"
              current={page}
              total={list.data?.total}
              pageSize={50}
              onChange={setPage}
              showSizeChanger={false}
            />
          )}
        </div>
        <div className="table-toolbar-actions">
          <Button
            disabled={!selected || restore.isPending}
            onClick={() => {
              intent.current++;
              setNotice('');
              restore.mutate(selected!.id);
            }}
          >
            重新载入视图
          </Button>
          <Button onClick={() => openEditor('new')}>另存为新视图</Button>
          <Button disabled={!selected || restore.isPending} onClick={() => openEditor('update')}>
            更新此视图
          </Button>
          <Button
            disabled={!selected}
            danger
            onClick={() => {
              intent.current++;
              remove.reset();
              setDeleting(true);
            }}
          >
            删除视图
          </Button>
        </div>
      </div>
      {notice && (
        <div className="small view-notice" role="status">
          {notice}
        </div>
      )}
      {list.error && <ErrorState error={list.error} retry={() => list.refetch()} />}
      {restore.error && <ErrorState error={restore.error} />}
      {editing && (
        <SavedViewEditor
          mode={editing}
          initialName={editing === 'update' ? selected?.name || '' : ''}
          saving={save.isPending}
          error={save.error}
          onClose={() => {
            intent.current++;
            setEditing(undefined);
          }}
          onSave={(values) =>
            save.mutate({
              ...values,
              target: editing === 'update' ? selected : undefined,
              configuration,
              intent: intent.current,
            })
          }
        />
      )}
      <Modal
        open={deleting}
        title="删除个人视图"
        onCancel={() => {
          intent.current++;
          setDeleting(false);
        }}
        onOk={() => selected && remove.mutate({ target: selected, intent: intent.current })}
        okText="确认删除"
        okButtonProps={{ danger: true }}
        confirmLoading={remove.isPending}
      >
        <Alert type="warning" title={`删除「${selected?.name || ''}」？当前查询和源数据不受影响。`} />
        {remove.error && <ErrorState error={remove.error} />}
      </Modal>
    </section>
  );
}
