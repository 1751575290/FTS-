import { Table } from 'antd';
import type { ExpenseResult } from './expenseTypes';
import { formatExpenseAmount } from './expenseData';
export function PayrollTable({
  rows,
  restricted,
}: {
  rows: NonNullable<ExpenseResult['payroll']>;
  restricted: boolean;
}) {
  const matched = rows.filter((r) => r.perPerson != null);
  const unmatched = rows.filter((r) => r.perPerson == null);
  return (
    <section className="expense-panel" aria-label="人效专项">
      <h3>人效专项 · 每月人数与人均薪酬</h3>
      <p>
        {restricted
          ? '仅提供公司级人数。请清除明细筛选或退出指定费用版本后查看人效。'
          : '人均薪酬 = 当月职工薪酬 ÷ 同公司当月全体人数。金额沿用费用表原值。'}{' '}
        已匹配 {matched.length} 组，无法计算 {unmatched.length} 组。
      </p>
      <Table
        size="small"
        rowKey={(r) => JSON.stringify([r.companyId, r.period, r.currency, r.unit])}
        pagination={{ pageSize: 10, showSizeChanger: false }}
        dataSource={[...matched, ...unmatched]}
        columns={[
          { title: '月份', dataIndex: 'period' },
          { title: '公司', dataIndex: 'companyName' },
          { title: '币种 / 单位', render: (_, r) => (r.currency ? r.currency + ' · ' + r.unit : '—') },
          {
            title: '职工薪酬',
            align: 'right',
            render: (_, r) => (r.amount == null ? '—' : formatExpenseAmount(r.amount)),
          },
          {
            title: '全体人数',
            align: 'right',
            render: (_, r) =>
              r.staffRowId ? (
                <span title={'来源版本 ' + r.staffVersionId + ' · 行 ' + r.staffRowId}>{r.headcount}</span>
              ) : (
                (r.headcount ?? '—')
              ),
          },
          {
            title: '人均薪酬',
            align: 'right',
            render: (_, r) =>
              r.perPerson != null
                ? formatExpenseAmount(r.perPerson)
                : restricted
                  ? '范围不匹配'
                  : r.headcount == null
                    ? '缺少人数'
                    : Number(r.headcount) === 0
                      ? '人数为零'
                      : '缺少薪酬',
          },
        ]}
      />
    </section>
  );
}
