#!/usr/bin/env python3
"""Exercise the financial lifecycle through real, authenticated loopback APIs.

Every run creates a new explicitly synthetic company. No source workbook or
existing company is changed. Outputs remain in the ignored .runtime directory.
"""
import argparse
from decimal import Decimal
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import time
import urllib.error
import urllib.parse
import uuid

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('fts_demo_api', ROOT / 'scripts/seed-demo.py')
DEMO = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(DEMO)


def wait_for(api, route, pending, timeout=90):
    deadline = time.monotonic() + timeout
    while True:
        result = api.call('GET', route)
        if result['status'] not in pending:
            return result
        if time.monotonic() >= deadline:
            raise TimeoutError(route)
        time.sleep(.2)


def upload(api, company, fields, template_bytes, values, path, revision_of=None):
    workbook = load_workbook(io.BytesIO(template_bytes))
    sheet = workbook['数据']
    if sheet.max_row > 1:
        sheet.delete_rows(2, sheet.max_row - 1)
    for row in values:
        sheet.append([row.get(key) for key in fields])
    workbook.save(path)
    workbook.close()
    path.chmod(0o600)
    boundary = 'FTSAcceptance' + uuid.uuid4().hex
    metadata = {'templateId': 'revenue_cost-v1', 'templateVersion': '1', 'companyId': company}
    if revision_of:
        metadata['revisionOf'] = revision_of
    parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
             for key, value in metadata.items()]
    parts.extend([f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{path.name}"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n'.encode(),
                  path.read_bytes(), f'\r\n--{boundary}--\r\n'.encode()])
    batch = api.call('POST', '/imports', b''.join(parts), headers={
        'Content-Type': 'multipart/form-data; boundary=' + boundary,
        'Idempotency-Key': 'acceptance-' + uuid.uuid4().hex})
    return wait_for(api, '/imports/' + batch['id'], {'QUEUED', 'PARSING', 'VALIDATING'})


def apply(api, batch, *, overwrite=False):
    return api.call('POST', '/imports/' + batch['id'] + '/apply', {'expectedRevision': batch['expectedRevision'],
                                                                    'overwriteConfirmed': overwrite})


def assert_money(value, expected):
    assert Decimal(value) == Decimal(expected), (value, expected)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--base', default='http://127.0.0.1:8080')
    parser.add_argument('--secret', type=Path, default=ROOT / '.runtime/demo-admin-secret.txt')
    args = parser.parse_args()
    api = DEMO.Api(args.base, args.secret)
    company = 'FTS_ACCEPT_' + uuid.uuid4().hex[:8].upper()
    DEMO.COMPANY = company
    folder = ROOT / '.runtime/acceptance' / company
    folder.mkdir(parents=True, mode=0o700)
    report = {'synthetic': True, 'companyId': company, 'period': '2026-12', 'checks': []}

    def passed(name):
        report['checks'].append(name)
        (folder / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
        print(name, flush=True)

    api.master('companies', company, '流程验收合成公司 · ' + company, {'active': True})
    for code in ['6001', '6401']:
        api.master('accounts', code, '合成科目' + code, {'active': True, 'leafFlag': True})
    for key, config in {
        'revenue-classification': {'revenueCategories': ['收入'], 'costCategories': ['成本'], 'revenueSign': 1, 'costSign': 1},
        'cost-source': {'dataset': 'revenue_cost'},
        'monthly-requirements': {'requiredDatasets': ['revenue_cost'], 'requiredRules': []},
    }.items():
        api.master('rules', key, '合成验收规则 · ' + key, dict(status='ACTIVE', **config))
    template_bytes = api.call('GET', '/templates/revenue_cost-v1/download', raw=True)
    fields = [field['key'] for field in api.call('GET', '/templates/revenue_cost-v1')['fields']]
    common = {'companyId': company, 'ledger': 'ACCEPTANCE', 'period': '2026-12',
              'currency': 'CNY', 'amountCurrency': 'CNY', 'unit': '元', 'fxRate': '1'}
    rows = [dict(common, category=category, accountCode=account, projectName=project, amount=amount, originalAmount=amount)
            for category, account, project, amount in [('收入', '6001', '合成甲', '100.00'),
                                                       ('收入', 'MISSING_ACCOUNT', '合成乙', '50.00'),
                                                       ('成本', '6401', '合成甲', '90.00')]]
    scope = {'companyIds': [company], 'periodFrom': '2026-12', 'periodTo': '2026-12', 'currency': 'CNY'}
    invalid_path = folder / 'invalid.xlsx'
    invalid = upload(api, company, fields, template_bytes, rows, invalid_path)
    assert invalid['status'] == 'INVALID' and invalid['errorRows'] == 1
    assert api.call('POST', '/datasets/revenue_cost/query', scope)['total'] == 0
    source = api.call('GET', '/imports/' + invalid['id'] + '/source', raw=True)
    assert hashlib.sha256(source).digest() == hashlib.sha256(invalid_path.read_bytes()).digest()
    feedback_bytes = api.call('GET', '/imports/' + invalid['id'] + '/feedback', raw=True)
    (folder / 'annotated-feedback.xlsx').write_bytes(feedback_bytes)
    feedback = load_workbook(io.BytesIO(feedback_bytes))
    source_book = load_workbook(invalid_path)
    for source_sheet in source_book:
        returned_sheet = feedback[source_sheet.title]
        for row in source_sheet:
            for cell in row:
                # XLSX may encode an empty text as either None or an empty string.
                returned = returned_sheet.cell(cell.row, cell.column).value
                assert (returned or '') == (cell.value or ''), cell.coordinate
    marked = feedback['数据'].cell(3, fields.index('accountCode') + 1)
    assert marked.value == 'MISSING_ACCOUNT' and marked.comment and marked.comment.text.strip()
    assert any(name.startswith('FTS校验问题') for name in feedback.sheetnames)
    feedback.close()
    source_book.close()
    report['invalidBatchId'] = invalid['id']
    passed('invalid import: zero active facts, original SHA-256 unchanged, exact offending cell annotated')

    rows[1]['accountCode'] = '6001'
    corrected = upload(api, company, fields, template_bytes, rows, folder / 'corrected.xlsx', invalid['id'])
    assert corrected['status'] == 'READY' and corrected['revisionOf'] == invalid['id']
    assert api.call('POST', '/datasets/revenue_cost/query', scope)['total'] == 0
    corrected = apply(api, corrected)
    assert corrected['status'] == 'APPLIED'
    detail = api.call('POST', '/datasets/revenue_cost/query', dict(scope, pageSize=1))
    assert detail['total'] == 3 and len(detail['items']) == 1
    assert_money(detail['totals']['amount'], '240')
    lineage = api.call('GET', '/datasets/revenue_cost/rows/' + detail['items'][0]['id'] + '/lineage')
    assert corrected['id'] in json.dumps(lineage)
    analytics = api.call('POST', '/analytics/revenue/query', dict(scope, dimension='projectName'))
    metrics = {metric['key']: metric for metric in analytics['metrics']}
    for key, expected in [('revenue', '150'), ('cost', '90'), ('grossProfit', '60'), ('grossMargin', '40')]:
        assert_money(metrics[key]['value'], expected)
    report['appliedBatchId'] = corrected['id']
    passed('corrected revision: explicit apply, 3 rows, exact revenue/cost/profit/margin and source lineage')

    export_scope = dict(scope, pageSize=1, filters=[{'field': 'category', 'operator': 'eq', 'value': '收入'}])
    export_scope['versionIds'] = api.call('POST', '/datasets/revenue_cost/query', export_scope)['versionIds']
    export = api.call('POST', '/exports', {'dataset': 'revenue_cost', 'query': export_scope})
    export = wait_for(api, '/exports/' + export['id'], {'QUEUED', 'RUNNING'})
    assert export['status'] == 'READY' and export['totalRows'] == 2
    exported = load_workbook(io.BytesIO(api.call('GET', '/exports/' + export['id'] + '/download', raw=True)))
    assert exported.sheetnames[0] == '数据明细' and exported.sheetnames[-1] == '导出说明'
    exported_rows = list(exported['数据明细'].values)
    assert len(exported_rows) == 3
    amount_column = exported_rows[0].index('人民币金额')
    assert sum(Decimal(row[amount_column]) for row in exported_rows[1:]) == Decimal('150')
    assert '导出说明' in exported.sheetnames
    exported.close()
    passed('asynchronous filtered export: both rows exported despite pageSize=1, exact 150 total')

    checklist_path = '/releases/checklist?' + urllib.parse.urlencode({'companyId': company, 'period': '2026-12'})
    checklist = api.call('GET', checklist_path)
    assert checklist['ready'] and checklist['status'] == 'DRAFT'
    release = api.call('POST', '/releases', {'companyId': company, 'period': '2026-12',
                       'note': '合成验收发布', 'expectedVersions': checklist['expectedVersions']})
    assert api.call('GET', checklist_path)['status'] == 'LOCKED'
    report['releaseId'] = release['id']
    rows = [dict(row, amount=str(Decimal(row['amount']) * 2), originalAmount=str(Decimal(row['originalAmount']) * 2)) for row in rows]
    revised = upload(api, company, fields, template_bytes, rows, folder / 'revised.xlsx', corrected['id'])
    assert revised['status'] == 'READY'
    try:
        apply(api, revised, overwrite=True)
        raise AssertionError('Locked month accepted revised apply')
    except RuntimeError as error:
        assert isinstance(error.__cause__, urllib.error.HTTPError) and error.__cause__.code == 409
        assert 'MONTH_LOCKED' in str(error)
    assert_money(api.call('POST', '/datasets/revenue_cost/query', scope)['totals']['amount'], '240')
    passed('monthly publication: ready checklist, immutable release and locked revised import rejected with 409')

    api.call('POST', '/releases/' + release['id'] + '/reopen', {'reason': '合成验收：测试修订及历史回放'})
    revised = api.call('GET', '/imports/' + revised['id'])
    assert apply(api, revised, overwrite=True)['status'] == 'APPLIED'
    assert_money(api.call('POST', '/datasets/revenue_cost/query', scope)['totals']['amount'], '480')
    pinned = api.call('POST', '/exports', {'dataset': 'revenue_cost', 'query': export_scope})
    pinned = wait_for(api, '/exports/' + pinned['id'], {'QUEUED', 'RUNNING'})
    assert pinned['status'] == 'READY' and pinned['totalRows'] == 2
    book = load_workbook(io.BytesIO(api.call('GET', '/exports/' + pinned['id'] + '/download', raw=True)))
    try:
        pinned_rows = list(book['数据明细'].values)
        assert pinned_rows[0][amount_column] == '人民币金额'
        assert sum(Decimal(row[amount_column]) for row in pinned_rows[1:]) == Decimal('150')
    finally:
        book.close()
    passed('export after replacement: the displayed version still exports exactly 150')
    replay_scope = dict(scope, releaseId=release['id'])
    historical = api.call('POST', '/datasets/revenue_cost/query', replay_scope)
    assert historical['total'] == 3
    assert_money(historical['totals']['amount'], '240')
    old_metrics = api.call('POST', '/analytics/revenue/query', replay_scope)['metrics']
    assert_money(next(item['value'] for item in old_metrics if item['key'] == 'revenue'), '150')
    assert api.call('GET', '/releases/' + release['id'])['status'] == 'HISTORICAL'
    report['revisedBatchId'] = revised['id']
    passed('reopen and revision: active total 480, immutable historical total 240 and revenue 150')
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print('Evidence:', folder / 'result.json')


if __name__ == '__main__':
    main()
