#!/usr/bin/env python3
"""Synthetic API benchmark. Run only against the isolated loopback scale instance."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import importlib.util
import io
import json
import math
from pathlib import Path
import statistics
import subprocess
import threading
import time
import urllib.parse
from openpyxl import Workbook, load_workbook

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('fts_demo_api', ROOT / 'scripts/seed-demo.py')
DEMO = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(DEMO)
COMPANY = 'FTS_SCALE'

def ensure_master(api, kind, code, data):
    if kind == 'companies':
        if code in api.call('GET', '/auth/me')['companyIds']:
            return
    else:
        rows = api.call('GET', '/master/' + kind + '?' + urllib.parse.urlencode({'companyId': COMPANY, 'query': code}))['items']
        if any(row['id'] == code for row in rows):
            return
    api.call('POST', '/master/' + kind, {'id': code, 'companyId': COMPANY, 'name': '性能合成测试 · ' + code,
             'data': data, 'reason': '隔离性能测试，全部为合成数据'})

def percentile(values, p):
    return sorted(values)[max(0, math.ceil(len(values) * p) - 1)]

def generate(template, fields, path, month, count):
    source = load_workbook(io.BytesIO(template), read_only=True)
    result = Workbook(write_only=True)
    for original in source:
        sheet = result.create_sheet(original.title)
        sheet.sheet_state = original.sheet_state
        if original.title != '数据':
            for row in original.iter_rows(values_only=True):
                sheet.append(row)
            continue
        sheet.append(fields)
        for i in range(count):
            values = {'companyId': COMPANY, 'companyName': '性能合成数据 · 非真实财务', 'period': month,
                      'ledger': 'SCALE', 'currency': 'CNY', 'amountCurrency': 'CNY', 'unit': '元', 'fxRate': '1',
                      'accountCode': '6001' if i % 2 == 0 else '6401', 'category': '收入' if i % 2 == 0 else '成本',
                      'amount': str(Decimal(10000 + i) / 100), 'originalAmount': str(Decimal(10000 + i) / 100),
                      'projectName': '合成项目%02d' % ((i // 2) % 20), 'customerRegion': '合成区域%02d' % (i % 5)}
            sheet.append([values.get(key) for key in fields])
    result.save(path)
    path.chmod(0o600)
    source.close()

def import_file(api, path, month, timeout):
    boundary = 'FTSScaleBoundary20261216'
    parts = []
    for key, value in {'templateId': 'revenue_cost-v1', 'templateVersion': '1', 'companyId': COMPANY}.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode())
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{path.name}"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n'.encode())
    parts.extend([path.read_bytes(), f'\r\n--{boundary}--\r\n'.encode()])
    started = time.perf_counter()
    batch = api.call('POST', '/imports', b''.join(parts), headers={'Content-Type': 'multipart/form-data; boundary=' + boundary,
                     'Idempotency-Key': f'scale-v1-{month}-{path.stat().st_size}'})
    newly_queued = batch['status'] in {'QUEUED', 'PARSING', 'VALIDATING'}
    while batch['status'] in {'QUEUED', 'PARSING', 'VALIDATING'}:
        if time.perf_counter() - started > timeout:
            raise TimeoutError('Scale import timed out: ' + batch['id'])
        time.sleep(.5)
        batch = api.call('GET', '/imports/' + batch['id'])
    validation = time.perf_counter() - started
    if batch['status'] not in {'READY', 'APPLIED'}:
        raise RuntimeError(json.dumps({'batch': batch, 'issues': api.call('GET', '/imports/' + batch['id'] + '/issues')}, ensure_ascii=False))
    apply_started = time.perf_counter()
    if batch['status'] == 'READY':
        batch = api.call('POST', '/imports/' + batch['id'] + '/apply', {'expectedRevision': batch['expectedRevision']})
    return {'month': month, 'batchId': batch['id'], 'rows': batch['totalRows'], 'fileBytes': path.stat().st_size,
            'validationSeconds': round(validation, 3) if newly_queued else None,
            'applySeconds': round(time.perf_counter() - apply_started, 3), 'status': batch['status']}

def memory_sampler(pid, stop, samples):
    if not pid:
        return
    while not stop.is_set():
        value = subprocess.run(['ps', '-o', 'rss=', '-p', str(pid)], text=True, capture_output=True)
        if value.returncode == 0 and value.stdout.strip():
            samples.append(int(value.stdout.strip()))
        stop.wait(.5)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--base', default='http://127.0.0.1:8081')
    parser.add_argument('--secret', type=Path, default=ROOT / '.runtime/scale-admin-secret.txt')
    parser.add_argument('--rows', type=int, default=100000)
    parser.add_argument('--months', type=int, default=10)
    parser.add_argument('--concurrency', type=int, default=10)
    parser.add_argument('--requests-per-user', type=int, default=10)
    parser.add_argument('--timeout', type=int, default=900)
    parser.add_argument('--api-pid', type=int)
    parser.add_argument('--query-only', action='store_true', help='Reuse existing applied synthetic facts')
    parser.add_argument('--export', action='store_true', help='Also verify a complete asynchronous XLSX export')
    parser.add_argument('--output', type=Path, help='Separate result file for a comparison run')
    args = parser.parse_args()
    if urllib.parse.urlparse(args.base).port != 8081:
        parser.error('Use the isolated scale server on loopback port 8081')
    if not 1 <= args.months <= 12 or not 1 <= args.rows <= 100000 or not 1 <= args.concurrency <= 20:
        parser.error('Allowed: 1–12 months, 1–100000 rows, 1–20 users')
    folder = ROOT / '.runtime/scale-data'
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    api = DEMO.Api(args.base, args.secret)
    ensure_master(api, 'companies', COMPANY, {'active': True})
    for code in ['6001', '6401']:
        ensure_master(api, 'accounts', code, {'active': True, 'leafFlag': True})
    for code, data in {'revenue-classification': {'revenueCategories': ['收入'], 'costCategories': ['成本'], 'revenueSign': 1, 'costSign': 1},
                       'cost-source': {'dataset': 'revenue_cost'}}.items():
        ensure_master(api, 'rules', code, dict(status='ACTIVE', **data))
    template = api.call('GET', '/templates/revenue_cost-v1/download', raw=True)
    fields = [field['key'] for field in api.call('GET', '/templates/revenue_cost-v1')['fields']]
    samples = []
    stop = threading.Event()
    monitor = threading.Thread(target=memory_sampler, args=(args.api_pid, stop, samples), daemon=True)
    monitor.start()
    result = {'synthetic': True, 'rowsPerImport': args.rows, 'months': args.months,
              'concurrentUsers': args.concurrency, 'imports': [], 'source': 'normal authenticated HTTP APIs'}
    output = args.output or folder / 'benchmark-result.json'
    def persist():
        output.write_text(json.dumps(result, ensure_ascii=False, indent=2))
    try:
        for month_number in ([] if args.query_only else range(1, args.months + 1)):
            month = f'2026-{month_number:02d}'
            path = folder / f'synthetic-{month}-{args.rows}.xlsx'
            if not path.exists():
                generate(template, fields, path, month, args.rows)
            item = import_file(api, path, month, args.timeout)
            if item['rows'] != args.rows:
                raise AssertionError('Imported row count mismatch')
            result['imports'].append(item)
            persist()
            print(json.dumps(item), flush=True)
        scope = {'companyIds': [COMPANY], 'periodFrom': '2026-01', 'periodTo': f'2026-{args.months:02d}', 'currency': 'CNY'}
        total_rows = args.rows * args.months
        detail = api.call('POST', '/datasets/revenue_cost/query', dict(scope, pageSize=50))
        expected = Decimal(args.months) * (Decimal(args.rows * 10000) + Decimal(args.rows * (args.rows - 1)) / 2) / 100
        assert detail['total'] == total_rows and Decimal(detail['totals']['amount']) == expected
        count = (args.rows + 1) // 2
        expected_revenue = Decimal(args.months * (count * 10000 + count * (count - 1))) / 100
        analysis = api.call('POST', '/analytics/revenue/query', dict(scope, dimension='projectName'))
        assert Decimal(next(m['value'] for m in analysis['metrics'] if m['key'] == 'revenue')) == expected_revenue
        def user_workload(index):
            client = DEMO.Api(args.base, args.secret)
            durations = {'detail': [], 'dashboard': []}
            for i in range(args.requests_per_user):
                for name, route, body in [('detail', '/datasets/revenue_cost/query', dict(scope, page=1 + (index + i) % 10, pageSize=50)),
                                         ('dashboard', '/analytics/revenue/query', dict(scope, dimension='projectName'))]:
                    start = time.perf_counter()
                    response = client.call('POST', route, body)
                    durations[name].append(time.perf_counter() - start)
                    if name == 'detail':
                        assert response['total'] == total_rows and Decimal(response['totals']['amount']) == expected
                    else:
                        assert Decimal(next(m['value'] for m in response['metrics'] if m['key'] == 'revenue')) == expected_revenue
            return durations
        durations = {'detail': [], 'dashboard': []}
        with ThreadPoolExecutor(max_workers=args.concurrency) as pool:
            for user_result in pool.map(user_workload, range(args.concurrency)):
                for key, values in user_result.items():
                    durations[key].extend(values)
        result['verifiedRows'] = total_rows
        result['verifiedAmount'] = str(expected)
        result['queries'] = {key: {'requests': len(values), 'p50Seconds': round(statistics.median(values), 3),
                                 'p95Seconds': round(percentile(values, .95), 3), 'maxSeconds': round(max(values), 3)}
                             for key, values in durations.items()}
        result['queryTargetsMet'] = result['queries']['detail']['p95Seconds'] <= 2 and result['queries']['dashboard']['p95Seconds'] <= 3
        if args.export:
            started = time.perf_counter()
            export = api.call('POST', '/exports', {'dataset': 'revenue_cost', 'query': dict(scope, pageSize=1)})
            while export['status'] in {'QUEUED', 'RUNNING'}:
                if time.perf_counter() - started > args.timeout:
                    raise TimeoutError('Scale export timed out: ' + export['id'])
                time.sleep(.5)
                export = api.call('GET', '/exports/' + export['id'])
            assert export['status'] == 'READY' and export['totalRows'] == total_rows, export
            ready_seconds = time.perf_counter() - started
            payload = api.call('GET', '/exports/' + export['id'] + '/download', raw=True)
            workbook = load_workbook(io.BytesIO(payload), read_only=True)
            row_stream = workbook['数据'].values
            column = next(row_stream).index('amount')
            exported_rows = 0
            exported_amount = Decimal(0)
            for row in row_stream:
                exported_rows += 1
                exported_amount += Decimal(row[column])
            workbook.close()
            assert exported_rows == total_rows and exported_amount == expected
            result['export'] = {'jobId': export['id'], 'verifiedRows': exported_rows,
                                'verifiedAmount': str(exported_amount), 'bytes': len(payload),
                                'readySeconds': round(ready_seconds, 3),
                                'totalIncludingDownloadAndAuditSeconds': round(time.perf_counter() - started, 3)}
    finally:
        stop.set()
        monitor.join(timeout=2)
        result['apiPeakRssMiB'] = round(max(samples) / 1024, 1) if samples else None
        persist()
    print(json.dumps(result, ensure_ascii=False, indent=2))

if __name__ == '__main__':
    main()
