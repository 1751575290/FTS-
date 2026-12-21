import { useState } from 'react';
import { Button } from 'antd';
import { ExportHistory } from './ExportHistory';
import { ExportJobDetails } from './ExportJobDetails';

export function ExportPanel({ initialJobId, active = true }: { initialJobId?: string; active?: boolean }) {
  const [jobId, setJobId] = useState(initialJobId);
  const [historyVisited, setHistoryVisited] = useState(!initialJobId);
  const showHistory = () => {
    setHistoryVisited(true);
    setJobId(undefined);
  };
  return (
    <>
      <div className="table-toolbar">
        <strong>{jobId ? '导出任务' : '导出记录'}</strong>
        {jobId && <Button onClick={showHistory}>返回导出记录</Button>}
      </div>
      {historyVisited && (
        <div hidden={!!jobId}>
          <ExportHistory embedded active={active && !jobId} onOpenJob={setJobId} />
        </div>
      )}
      {jobId && <ExportJobDetails jobId={jobId} active={active} />}
    </>
  );
}
