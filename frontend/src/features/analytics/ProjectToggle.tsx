import type { CSSProperties } from 'react';
import { Button } from 'antd';
import { MinusOutlined, PlusOutlined } from '@ant-design/icons';
import type { AnalysisRecord } from './analyticsTypes';

export function canExpandProject(row: AnalysisRecord): row is AnalysisRecord & { projectGroup: string } {
  return !!row.projectGroup && !row.projectId && (row.projectChildCount ?? 0) > 1;
}

export interface ProjectExpansion {
  expanded: string[];
  onToggle: (row: AnalysisRecord) => void;
  busy: boolean;
}

export function ProjectToggle({
  row,
  expanded,
  onToggle,
  busy,
  style,
}: ProjectExpansion & { row: AnalysisRecord; style?: CSSProperties }) {
  if (!canExpandProject(row)) return null;
  const open = expanded.includes(row.projectGroup);
  const limited = !open && expanded.length >= 20;
  const action = open ? '收起' : '展开';
  const description = limited
    ? '最多同时展开 20 个项目，请先收起其他项目'
    : `${row.projectChildCount} 个分地区项目`;
  return (
    <Button
      className={style ? 'analysis-project-toggle' : 'table-project-toggle'}
      type="text"
      size="small"
      aria-label={action + row.dimension}
      aria-expanded={open}
      aria-description={description}
      title={description}
      disabled={busy || limited}
      icon={open ? <MinusOutlined /> : <PlusOutlined />}
      style={style}
      onClick={() => onToggle(row)}
    >
      {row.projectChildCount}
    </Button>
  );
}
