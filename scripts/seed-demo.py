#!/usr/bin/env python3
"""Create an explicitly synthetic local demo through normal authenticated APIs."""
import argparse
import http.cookiejar
import io
import json
from pathlib import Path
import time
import urllib.error
import urllib.parse
import urllib.request
from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1]
COMPANY = 'FTS_DEMO'
DEMO_PROJECTS = (('GMA01', '合成项目甲'), ('GMB01', '合成项目乙'))

class Api:
    def __init__(self, base, secret):
        if urllib.parse.urlparse(base).hostname not in {'127.0.0.1', 'localhost'}:
            raise ValueError('Synthetic seeding is restricted to the local development server')
        self.base = base.rstrip('/') + '/api'
        self.client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        credentials = dict(line.split('=', 1) for line in secret.read_text().splitlines() if '=' in line)
        self.csrf = None
        self.csrf = self.call('GET', '/auth/csrf')['token']
        self.call('POST', '/auth/login', {'username': credentials['username'], 'password': credentials['password']})
        self.csrf = self.call('GET', '/auth/csrf')['token']
    def call(self, method, path, body=None, raw=False, headers=None):
        request_headers = dict(headers or {})
        if self.csrf: request_headers['X-CSRF-TOKEN'] = self.csrf
        data = body
        if isinstance(body, (dict, list)):
            data = json.dumps(body, ensure_ascii=False).encode()
            request_headers['Content-Type'] = 'application/json'
        request = urllib.request.Request(self.base + path, data=data, method=method, headers=request_headers)
        try:
            with self.client.open(request, timeout=60) as response:
                result = response.read()
                return result if raw else json.loads(result) if result else None
        except urllib.error.HTTPError as error:
            raise RuntimeError(f'{method} {path}: {error.code} {error.read().decode()}') from error
    def master(self, kind, code, name, data):
        if kind == 'companies':
            if code in self.call('GET', '/auth/me')['companyIds']: return
        else:
            rows = self.call('GET', '/master/' + kind + '?' + urllib.parse.urlencode({'companyId': COMPANY, 'query': code}))['items']
            if any(row['id'] == code for row in rows): return
        self.call('POST', '/master/' + kind, {'id': code, 'companyId': COMPANY, 'name': name, 'data': data, 'reason': '本地合成演示资料，不代表真实财务数据'})
    def upload(self, dataset, rows, folder):
        template = self.call('GET', '/templates/' + dataset + '-v1')
        destination = folder / (dataset + '-synthetic-v1.xlsx')
        if not destination.exists():
            workbook = load_workbook(io.BytesIO(self.call('GET', '/templates/' + dataset + '-v1/download', raw=True)))
            sheet = workbook['数据']
            if sheet.max_row > 1: sheet.delete_rows(2, sheet.max_row - 1)
            fields = [field['key'] for field in template['fields']]
            for values in rows: sheet.append([values.get(key) for key in fields])
            workbook.save(destination);destination.chmod(0o600)
        boundary = 'FTSSyntheticBoundary0123456789'
        data = bytearray()
        for key, value in {'templateId': dataset + '-v1', 'templateVersion': '1', 'companyId': COMPANY}.items():
            data.extend(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode())
        data.extend(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{destination.name}"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n'.encode())
        data.extend(destination.read_bytes());data.extend(f'\r\n--{boundary}--\r\n'.encode())
        batch = self.call('POST', '/imports', bytes(data), headers={'Content-Type': 'multipart/form-data; boundary=' + boundary, 'Idempotency-Key': 'fts-synthetic-v1-' + dataset})
        deadline = time.monotonic() + 60
        while batch['status'] in {'QUEUED', 'PARSING', 'VALIDATING'}:
            if time.monotonic() > deadline: raise TimeoutError('Import still running: ' + batch['id'])
            time.sleep(.25);batch = self.call('GET', '/imports/' + batch['id'])
        if batch['status'] == 'READY': batch = self.call('POST', '/imports/' + batch['id'] + '/apply', {'expectedRevision': batch['expectedRevision']})
        if batch['status'] != 'APPLIED':
            issues = self.call('GET', '/imports/' + batch['id'] + '/issues')
            raise RuntimeError(json.dumps({'batch': batch, 'issues': issues}, ensure_ascii=False))
        return {'dataset': dataset, 'batchId': batch['id'], 'status': batch['status']}

def demo_expense_rows(common):
    return [
        dict(
            common,
            period=period,
            accountCode='6601',
            accountName='6601\\管理费用\\职工薪酬\\合成管理费用',
            accountLevel1='管理费用',
            departmentId=department,
            departmentName='合成研发部' if department == 'D1' else '合成运营部',
            costBehavior='固定',
            amount=str(amount),
            originalAmount=str(amount),
            specialName='合成专题',
        )
        for period, department, amount in [('2026-11', 'D1', 10), ('2026-11', 'D2', 5), ('2026-12', 'D1', 20), ('2026-12', 'D2', 10)]
    ]


def demo_revenue_rows(common):
    project_names = dict(DEMO_PROJECTS)
    rows = []
    for period, multiplier in [('2026-11', 1), ('2026-12', 2)]:
        for category, account, project, amount in [('收入', '6001', 'GMA01', 100), ('收入', '6001', 'GMB01', 50), ('成本', '6401', 'GMA01', 90)]:
            rows.append(
                dict(
                    common,
                    period=period,
                    category=category,
                    accountCode=account,
                    projectId=project,
                    projectName=project_names[project],
                    counterpartyId='C1',
                    counterpartyName='合成客户',
                    amount=str(amount * multiplier),
                    originalAmount=str(amount * multiplier),
                    customerRegion='合成区域',
                )
            )
    return rows


def main():
    parser = argparse.ArgumentParser();parser.add_argument('--base', default='http://127.0.0.1:8080');parser.add_argument('--secret', type=Path, default=ROOT / '.runtime/demo-admin-secret.txt');args = parser.parse_args()
    folder = ROOT / '.runtime/demo-data';folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    api = Api(args.base, args.secret)
    api.master('companies', COMPANY, '合成演示公司 · 非真实财务', {'active': True})
    for code, name in [('6001', '合成营业收入'), ('6401', '合成营业成本'), ('6601', '合成管理费用'), ('6111', '合成投资收益')]:
        api.master('accounts', code, name, {'active': True, 'parentId': None, 'leafFlag': True})
    masters = [('projects', code, name) for code, name in DEMO_PROJECTS] + [
        ('departments', 'D1', '合成研发部'),
        ('departments', 'D2', '合成运营部'),
        ('counterparties', 'C1', '合成客户'),
        ('counterparties', 'I1', '合成投资标的甲'),
        ('counterparties', 'I2', '合成投资标的乙'),
        ('funds', 'F1', '合成基金'),
    ]
    for kind, code, name in masters:
        api.master(kind, code, name, {'active': True})
    for key, config in {
        'revenue-classification': {'revenueCategories': ['收入'], 'costCategories': ['成本'], 'revenueSign': 1, 'costSign': 1},
        'cost-source': {'dataset': 'revenue_cost'},
        'investment-pnl': {'accountCodes': ['6111'], 'sign': 1},
        'monthly-requirements': {'requiredDatasets': ['revenue_cost', 'expense', 'investment_position', 'fund_position', 'investment_pnl'], 'requiredRules': ['revenue-classification', 'cost-source', 'investment-pnl']},
    }.items(): api.master('rules', key, '合成演示 · ' + key, dict(status='ACTIVE', **config))
    common = {'companyId': COMPANY, 'reportingCompanyId': COMPANY, 'ledger': 'SYNTHETIC', 'currency': 'CNY', 'amountCurrency': 'CNY', 'unit': '元', 'fxRate': '1'}
    revenue = demo_revenue_rows(common)
    expense = demo_expense_rows(common)
    holdings = [dict(common, asOfDate='2026-12-15', investeeId=code, investeeName=name, category='合成股权', carryingValue=amount) for code, name, amount in [('I1', '合成投资标的甲', '75'), ('I2', '合成投资标的乙', '25')]]
    funds = [dict(common, asOfDate='2026-12-15', fundId='F1', fundName='合成基金', carryingValue='40', investmentCost='35')]
    pnl = [dict(common, period='2026-12', accountCode='6111', accountName='合成投资收益', amount='5', originalAmount='5')]
    batches = [api.upload(dataset, rows, folder) for dataset, rows in [('revenue_cost', revenue), ('expense', expense), ('investment_position', holdings), ('fund_position', funds), ('investment_pnl', pnl)]]
    evidence = {'companyId': COMPANY, 'label': 'Synthetic demo only', 'batches': batches}
    (folder / 'seed-result.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2))
    print(json.dumps(evidence, ensure_ascii=False, indent=2))

if __name__ == '__main__': main()
