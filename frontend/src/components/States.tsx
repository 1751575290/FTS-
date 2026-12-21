import { Alert, Button, Empty, Skeleton, Tag } from 'antd';
import { ApiError } from '../api/client';

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const csrfRejected = error instanceof ApiError && error.problem.code === 'CSRF_INVALID';
  const forbidden = error instanceof ApiError && error.problem.status === 403 && !csrfRejected;
  return (
    <Alert
      className="state-alert"
      type={forbidden || csrfRejected ? 'warning' : 'error'}
      showIcon
      title={
        csrfRejected ? '请求安全校验未通过，请重试' : forbidden ? '当前账号无权访问此范围' : '暂时无法加载'
      }
      description={
        <>
          <div>{error instanceof Error ? error.message : '请稍后重试'}</div>
          {error instanceof ApiError && error.problem.traceId && (
            <div className="muted">追踪编号：{error.problem.traceId}</div>
          )}
        </>
      }
      action={
        retry && (
          <Button size="small" onClick={retry}>
            重新加载
          </Button>
        )
      }
    />
  );
}
export function LoadingState() {
  return (
    <div className="loading-state" aria-label="正在加载">
      <Skeleton active paragraph={{ rows: 5 }} />
    </div>
  );
}
export function EmptyState({ description = '当前范围暂无已生效数据' }: { description?: string }) {
  return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={description} />;
}
const statuses: Record<string, [string, string]> = {
  QUEUED: ['排队中', 'default'],
  PARSING: ['解析中', 'processing'],
  VALIDATING: ['校验中', 'processing'],
  READY: ['待生效', 'processing'],
  INVALID: ['校验未通过', 'error'],
  RETURNED: ['已打回', 'warning'],
  APPLYING: ['正在生效', 'processing'],
  APPLIED: ['已生效', 'success'],
  FAILED: ['处理失败', 'error'],
  COMPLETED: ['已完成', 'success'],
  PENDING: ['待处理', 'default'],
  RUNNING: ['处理中', 'processing'],
  ERROR: ['阻断错误', 'error'],
  WARNING: ['警告', 'warning'],
  ACTIVE: ['有效', 'success'],
};
export function StatusTag({ status }: { status: string }) {
  const item = statuses[status] || [status, 'default'];
  return <Tag color={item[1]}>{item[0]}</Tag>;
}
export function PageHeader({
  eyebrow,
  title,
  description,
  extra,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  extra?: React.ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      <div className="heading-actions">{extra}</div>
    </header>
  );
}
export function PlainValue({ value }: { value: unknown }) {
  return (
    <>
      {value === undefined || value === null || value === '' ? (
        <span className="muted">—</span>
      ) : typeof value === 'object' ? (
        JSON.stringify(value)
      ) : (
        String(value)
      )}
    </>
  );
}
