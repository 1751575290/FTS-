import { expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp } from '../../test/render';
import { PrototypePage } from './PrototypePage';
it('previews the selected workflow stage and its input gaps without claiming financial results', async () => {
  renderApp(<PrototypePage module="impairment" />);
  await userEvent.click(screen.getByText('业务流程与接入要求'));
  await userEvent.click(screen.getByRole('button', { name: '预览测算与复核' }));
  expect(screen.getByText('测算与复核流程预览')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '查看本步骤输入要求' }));
  expect(await screen.findByText('输入模板与规则要求')).toBeInTheDocument();
  expect(screen.getAllByText('审批后的测算规则').length).toBeGreaterThan(0);
  expect(screen.queryByText('测算完成')).not.toBeInTheDocument();
});
it('previews the deferred AI risk closure stages without executing a risk analysis', async () => {
  renderApp(<PrototypePage module="risk" />);
  expect(screen.getByText('Demo · 后续阶段')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '预览处理跟踪' }));
  expect(screen.getByRole('heading', { name: '处理跟踪流程预览' })).toBeInTheDocument();
  expect(screen.getByText('明确责任人、处理措施和截止时间，持续跟踪事项。')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '预览闭环归档' }));
  expect(screen.getByRole('heading', { name: '闭环归档流程预览' })).toBeInTheDocument();
  expect(screen.queryByText('风险分析完成')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '执行分析' })).not.toBeInTheDocument();
});
it('switches impairment accounts and isolates invented data', async () => {
  renderApp(<PrototypePage module="impairment" />);
  await userEvent.click(screen.getByRole('tab', { name: '商誉' }));
  expect(screen.getAllByText('客商维度').length).toBeGreaterThan(0);
  expect(screen.getByText('退出演示')).toBeInTheDocument();
  expect(screen.getByText('样例客商甲')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab', { name: '开发支出' }));
  expect(screen.getByText('样例项目甲')).toBeInTheDocument();
  expect(screen.queryByText('样例客商甲')).not.toBeInTheDocument();
});
it('lets a reviewer inspect consolidation differences', async () => {
  renderApp(<PrototypePage module="consolidation" />);
  expect(screen.getByText('退出演示')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab', { name: '抵销核对' }));
  expect(screen.getByText('内部收入与成本不一致')).toBeInTheDocument();
});
it.each([
  ['consolidation', '核心经营'],
  ['entities', '主体排名'],
  ['impairment', '减值总览'],
])('opens %s with a visible explained example', (module, title) => {
  renderApp(<PrototypePage module={module} />);
  expect(screen.getByRole('img', { name: title + '演示图' })).toBeInTheDocument();
  expect(screen.getByText('读图说明')).toBeInTheDocument();
  expect(screen.queryByLabelText('原型公司范围')).not.toBeInTheDocument();
});
