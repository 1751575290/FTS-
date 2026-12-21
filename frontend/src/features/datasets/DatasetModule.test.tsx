import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { DatasetModule } from './DatasetModule';
import { renderApp } from '../../test/render';
import { clearCsrf } from '../../api/client';
import type { DataQuery, Field } from '../../api/types';

const server = setupServer(
  http.get('http://localhost:3000/api/auth/csrf', () =>
    HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' }),
  ),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  clearCsrf();
});
afterAll(() => server.close());

function datasetServer(dataset: string, defaultField: string) {
  const manifest = JSON.parse(
    readFileSync(`../backend/src/main/resources/templates/${dataset}-v1.json`, 'utf8'),
  ) as { fields: Field[] };
  server.use(
    http.get('http://localhost:3000/api/datasets', () =>
      HttpResponse.json([{ id: dataset, name: dataset, module: 'investment', fields: manifest.fields }]),
    ),
    http.post(`http://localhost:3000/api/datasets/${dataset}/query`, async ({ request }) => {
      const query = (await request.json()) as DataQuery;
      const filter = query.filters[0];
      if (
        filter &&
        (filter.field !== defaultField ||
          !manifest.fields.some((field) => field.key === filter.field && field.type === 'string'))
      ) {
        return HttpResponse.json(
          { status: 422, code: 'UNKNOWN_FIELD', title: '数据集不支持该检索字段' },
          { status: 422 },
        );
      }
      return HttpResponse.json({
        items: [
          {
            id: 'synthetic',
            batchId: 'batch-test',
            sheet: '数据',
            row: 2,
            values: { [defaultField]: filter ? '合成检索结果' : '合成初始记录' },
          },
        ],
        total: 1,
        page: 1,
        pageSize: 50,
        columns: manifest.fields,
        totals: {},
        version: 'v1',
        readiness: { status: 'READY' },
      });
    }),
  );
}

it.each([
  ['investee_financial', 'investeeName'],
  ['fund_master', 'fundName'],
  ['fund_position', 'fundName'],
  ['fund_project', 'projectName'],
  ['fund_round', 'projectName'],
  ['fund_valuation', 'projectName'],
])('uses a valid text dimension from the %s manifest for keyword search', async (dataset, defaultField) => {
  datasetServer(dataset, defaultField);
  renderApp(<DatasetModule module="investment" />);
  expect(await screen.findByText('合成初始记录')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('关键词'), '合成');
  await userEvent.click(screen.getByRole('button', { name: '查询' }));
  expect(await screen.findByText('合成检索结果')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('combobox', { name: '检索字段' }));
  expect(
    screen.queryByText('科目名称', { selector: '.ant-select-item-option-content' }),
  ).not.toBeInTheDocument();
});

it('clears a restored keyword whose field is absent from the current dataset schema', async () => {
  const oldFilters = {
    companyIds: ['C001'],
    periodFrom: '2025-01',
    periodTo: '',
    currency: '',
    search: '旧字段关键词',
    searchField: 'accountName',
  };
  sessionStorage.setItem(
    'fts:rows:user-test:investee_financial',
    JSON.stringify({ draft: oldFilters, applied: oldFilters, page: 1, pageSize: 50, sort: [], columns: [] }),
  );
  datasetServer('investee_financial', 'investeeName');
  renderApp(<DatasetModule module="investment" />);
  expect(await screen.findByText('合成初始记录')).toBeInTheDocument();
  expect(screen.getByLabelText('关键词')).toHaveValue('');
  expect(screen.getByLabelText('开始期间')).toHaveValue('2025-01');
  expect(screen.getByText(/已清除不再适用的关键词/)).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('关键词'), '合成');
  await userEvent.click(screen.getByRole('button', { name: '查询' }));
  expect(await screen.findByText('合成检索结果')).toBeInTheDocument();
});
