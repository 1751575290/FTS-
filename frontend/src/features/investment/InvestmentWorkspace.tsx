import { useEffect, useState, type ComponentProps } from 'react';
import { Button, Cascader, DatePicker, Segmented, Alert, Empty, Input } from 'antd';
import dayjs from 'dayjs';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DataQuery } from '../../api/types';
import { CompanySelect } from '../../components/CompanySelect';
import { ErrorState, LoadingState, PageHeader } from '../../components/States';
import { AnalyticsWorkspace } from '../analytics/AnalyticsWorkspace';
import type { AnalyticsState } from '../analytics/analyticsTypes';
import { InvestmentGroup } from './InvestmentGroup';
import { datasetOf, topics, type Board, type Topic } from './investmentData';
import './investment.css';

const branches: { label: string; items: Topic[] }[] = [
  { label: '投资总览', items: ['mix', 'projects', 'profits', 'losses'] },
  { label: '基金管理', items: ['funds', 'holdings'] },
  { label: '风险管理', items: ['risk'] },
];
const options = branches.map(({ label, items }) => ({
  value: label,
  label,
  children: items.map((t) => ({ value: t, label: topics[t] })),
}));
type Props = ComponentProps<typeof AnalyticsWorkspace>;
export function InvestmentWorkspace(props: Props) {
  const { initialState, initialQuery, navigation, onExitSnapshot, onDrilldown, onStateChange } = props;
  const saved = initialState?.chartMode === 'portfolio' ? initialState : undefined;
  const [advanced, setAdvanced] = useState(!!initialState && !saved);
  const [topic, setTopic] = useState<Topic>(
    saved && Object.hasOwn(topics, saved.activeMetric || '') ? (saved.activeMetric as Topic) : 'mix',
  );
  const [pct, setPct] = useState(saved?.mode === 'percent');
  const dataset = datasetOf(topic);
  const initial = {
    companyIds: saved?.applied.companyIds ?? initialQuery?.companyIds ?? [],
    asOfDate:
      saved?.applied.asOfDate ??
      (initialQuery?.periodTo ? dayjs(initialQuery.periodTo).endOf('month').format('YYYY-MM-DD') : undefined),
    search: String(saved?.applied.filters[0]?.value ?? ''),
  };
  const [scope, setScope] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const searchField = topic === 'funds' ? 'fundName' : topic === 'holdings' ? 'projectName' : 'investeeName';
  const q: DataQuery = {
    companyIds: scope.companyIds,
    releaseId: initialQuery?.releaseId ?? saved?.applied.releaseId,
    filters: scope.search ? [{ field: searchField, operator: 'contains', value: scope.search }] : [],
    sort: [],
    page: 1,
    pageSize: 50,
  };
  const request = { dataset, asOfDate: scope.asOfDate, scope: q };
  const result = useQuery({
    queryKey: ['analytics', 'investment', 'workspace', request],
    enabled: !advanced,
    queryFn: ({ signal }) =>
      api<Board>('/analytics/investment/workspace', {
        method: 'POST',
        body: JSON.stringify(request),
        signal,
      }),
  });
  const snapshot: AnalyticsState = {
    chartMode: 'portfolio',
    mode: pct ? 'percent' : 'amount',
    activeMetric: topic,
    applied: { ...q, metricIds: [], dimension: searchField, comparison: 'none', asOfDate: scope.asOfDate },
  };
  useEffect(() => {
    if (!advanced) onStateChange?.(snapshot);
  }, [scope, topic, pct, advanced, onStateChange]);
  function select(next: Topic) {
    if (datasetOf(next) !== dataset) {
      setScope((s) => ({ ...s, search: '' }));
      setDraft((d) => ({ ...d, search: '' }));
    }
    setTopic(next);
  }
  if (advanced)
    return (
      <AnalyticsWorkspace
        {...props}
        initialState={saved ? undefined : initialState}
        navigation={
          <>
            {navigation}
            <Button onClick={() => setAdvanced(false)}>返回投资总览</Button>
          </>
        }
      />
    );
  return (
    <div className="investment-workspace">
      <PageHeader
        title="投资管理"
        extra={
          <Button loading={result.isFetching} onClick={() => result.refetch()}>
            刷新分析
          </Button>
        }
      />
      {navigation}
      {q.releaseId && (
        <Alert
          type="info"
          title="正在查看已发布快照"
          action={<Button onClick={onExitSnapshot}>退出快照</Button>}
        />
      )}
      <form
        className="investment-filters surface"
        onSubmit={(e) => {
          e.preventDefault();
          setScope({ ...draft, search: draft.search.trim() });
        }}
      >
        <label>
          公司范围
          <CompanySelect
            aria-label="投资公司范围"
            value={draft.companyIds}
            onChange={(companyIds) => setDraft({ ...draft, companyIds })}
          />
        </label>
        <label>
          截止日期
          <DatePicker
            aria-label="投资截止日期"
            value={draft.asOfDate ? dayjs(draft.asOfDate) : null}
            placeholder="最新持仓快照"
            onChange={(d) => setDraft({ ...draft, asOfDate: d?.format('YYYY-MM-DD') })}
          />
        </label>
        <label>
          分析主题
          <Cascader
            aria-label="投资分析主题"
            options={options}
            allowClear={false}
            value={[branches.find((b) => b.items.includes(topic))!.label, topic]}
            onChange={(path) => select(path[1] as Topic)}
          />
        </label>
        <label>
          {topic === 'funds' ? '基金名称' : '投资项目'}
          <Input
            aria-label="投资名称筛选"
            allowClear
            value={draft.search}
            placeholder="输入名称"
            onChange={(e) => setDraft({ ...draft, search: e.target.value })}
          />
        </label>
        <Button htmlType="submit" type="primary">
          查询
        </Button>
        <Button
          onClick={() => {
            const next = {
              companyIds: initialQuery?.companyIds ?? [],
              asOfDate: initialQuery?.periodTo
                ? dayjs(initialQuery.periodTo).endOf('month').format('YYYY-MM-DD')
                : undefined,
              search: '',
            };
            setDraft(next);
            setScope(next);
            setTopic('mix');
            setPct(false);
          }}
        >
          重置
        </Button>
        <Button type="link" onClick={() => setAdvanced(true)}>
          月度损益与自定义分析
        </Button>
      </form>
      <div className="investment-toolbar">
        <span className="small muted">
          {result.data?.asOfDate ? '截至 ' + result.data.asOfDate + ' · ' : ''}
          {topic === 'holdings'
            ? '基金对外投资按来源快照列示，文件日期不代表估值日。轮次单列，币种或单位待核对的金额不参与合计。'
            : topic === 'funds'
              ? '账面价值按持仓快照列示。成本和分配保留原表币种与单位，不跨币种加总。'
              : '按各主体最近快照统计，年度影响与月度损益分开列示。'}
          {JSON.stringify(draft) !== JSON.stringify(scope) && '筛选已修改，点击查询生效。'}
        </span>
        {topic !== 'risk' && (
          <Segmented
            options={['绝对值', '百分比']}
            value={pct ? '百分比' : '绝对值'}
            onChange={(v) => setPct(v === '百分比')}
          />
        )}
      </div>
      {result.error ? (
        <ErrorState error={result.error} retry={() => result.refetch()} />
      ) : !result.data ? (
        <LoadingState />
      ) : !result.data.groups.length ? (
        <div className="investment-body">
          <Empty
            description={
              '当前范围暂无' + topics[topic] + '数据。请检查截止日、公司范围或导入已核对的标准模板。'
            }
          />
        </div>
      ) : (
        result.data.groups.map((g) => (
          <InvestmentGroup
            key={JSON.stringify([topic, g.currency, g.unit, scope])}
            board={result.data}
            group={g}
            topic={topic}
            pct={pct}
            select={select}
            drill={(query) => onDrilldown(dataset, query, snapshot)}
          />
        ))
      )}
    </div>
  );
}
