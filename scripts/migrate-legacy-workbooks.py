#!/usr/bin/env python3
"""Preserve a legacy workbook and emit deterministic, provisional JSONL datasets.

No formula evaluation, entity guessing, financial summation, or source writes.
Run with --help. Private output directories are forbidden inside Git checkouts.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import posixpath
import re
import shutil
from collections import Counter
from contextlib import ExitStack
from decimal import Decimal, InvalidOperation
from pathlib import Path
from zipfile import ZipFile
import xml.etree.ElementTree as ET

from openpyxl.styles.numbers import BUILTIN_FORMATS
from openpyxl.utils.cell import column_index_from_string, get_column_letter, range_boundaries

NS = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
REL_NS = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
TEMPLATE_DIR = Path(__file__).resolve().parents[1] / 'backend/src/main/resources/templates'
SOURCE_KINDS = ('expense', 'revenue_cost', 'account_chart', 'investment_detail', 'fund_overview', 'fund_external')
MAX_EXPANDED_BYTES = 512 * 1024 * 1024
MAX_ROWS = 200_000
MAX_COLUMNS = 256
MAX_DECIMAL_PRECISION = 38
MAX_DECIMAL_SCALE = 18
MAX_DECIMAL_INTEGER_DIGITS = 38
MAX_EXCEL_CELL_UNITS = 32_767


def json_line(stream, item):
    stream.write(json.dumps(item, ensure_ascii=False, separators=(',', ':')) + '\n')


def is_present(value):
    return value is not None and value != ''


def exceeds_excel_cell_limit(text):
    units = 0
    for char in text:
        units += 2 if ord(char) > 0xFFFF else 1
        if units > MAX_EXCEL_CELL_UNITS:
            return True
    return False


def canonical_header(value):
    # Only blank representation differs; spelling, spaces and positions are fixed.
    return '' if value is None else str(value)


def sha256_file(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


class XlsxSource:
    """Stream worksheet XML to preserve exact numeric lexemes and formula caches."""

    def __init__(self, path):
        self.archive = ZipFile(path)
        if sum(info.file_size for info in self.archive.infolist()) > MAX_EXPANDED_BYTES:
            raise ValueError('Workbook exceeds expanded-size limit')
        names = set(self.archive.namelist())
        self.shared = []
        if 'xl/sharedStrings.xml' in names:
            root = ET.fromstring(self.archive.read('xl/sharedStrings.xml'))
            self.shared = [''.join(si.itertext()) for si in root]
        self.formats = dict(BUILTIN_FORMATS)
        self.styles = [0]
        if 'xl/styles.xml' in names:
            root = ET.fromstring(self.archive.read('xl/styles.xml'))
            for item in root.findall('s:numFmts/s:numFmt', NS):
                self.formats[int(item.attrib['numFmtId'])] = item.attrib['formatCode']
            self.styles = [int(x.attrib.get('numFmtId', 0)) for x in root.findall('s:cellXfs/s:xf', NS)]
        rels = self.relationships('xl/workbook.xml')
        workbook = ET.fromstring(self.archive.read('xl/workbook.xml'))
        self.sheets = []
        for ordinal, sheet in enumerate(workbook.findall('s:sheets/s:sheet', NS), 1):
            target = rels[sheet.attrib[REL_NS]]['target']
            merged, hyperlinks, comments, width = self.sheet_metadata(target)
            self.sheets.append({'ordinal': ordinal, 'name': sheet.attrib['name'], 'path': target,
                                'state': sheet.attrib.get('state', 'visible'), 'merged': merged,
                                'hyperlinks': hyperlinks, 'comments': comments, 'width': width})
        self.xls_formula_limitation = False

    def relationships(self, part):
        parent, basename = posixpath.split(part)
        path = posixpath.join(parent, '_rels', basename + '.rels')
        if path not in self.archive.namelist():
            return {}
        result = {}
        for rel in ET.fromstring(self.archive.read(path)):
            target = rel.attrib['Target']
            external = rel.attrib.get('TargetMode') == 'External'
            if not external:
                target = target.lstrip('/') if target.startswith('/') else posixpath.normpath(posixpath.join(parent, target))
            result[rel.attrib['Id']] = {'target': target, 'external': external, 'type': rel.attrib.get('Type', '')}
        return result

    def sheet_metadata(self, part):
        merged, hyperlinks, comments = [], {}, {}
        width = 0
        rels = self.relationships(part)
        with self.archive.open(part) as stream:
            for _, node in ET.iterparse(stream, events=('end',)):
                tag = node.tag.rsplit('}', 1)[-1]
                if tag == 'dimension':
                    _, _, width, _ = range_boundaries(node.attrib.get('ref', 'A1'))
                elif tag == 'mergeCell':
                    merged.append((node.attrib['ref'], range_boundaries(node.attrib['ref'])))
                elif tag == 'hyperlink':
                    relation = rels.get(node.attrib.get(REL_NS), {})
                    hyperlinks[node.attrib['ref']] = relation.get('target', node.attrib.get('location'))
                elif tag == 'row':
                    node.clear()
        for rel in rels.values():
            if rel['type'].endswith('/comments') and not rel['external']:
                root = ET.fromstring(self.archive.read(rel['target']))
                for item in root.findall('s:commentList/s:comment', NS):
                    comments[item.attrib['ref']] = ''.join(item.find('s:text', NS).itertext())
        if width > MAX_COLUMNS:
            raise ValueError('Workbook exceeds column limit')
        return merged, hyperlinks, comments, width

    def rows(self, sheet):
        with self.archive.open(sheet['path']) as stream:
            for _, node in ET.iterparse(stream, events=('end',)):
                if node.tag != f"{{{NS['s']}}}row":
                    continue
                row = int(node.attrib['r'])
                if row > MAX_ROWS:
                    raise ValueError('Workbook exceeds row limit')
                cells = []
                for c in node.findall('s:c', NS):
                    address = c.attrib['r']
                    column = column_index_from_string(re.match(r'[A-Z]+', address).group())
                    if column > MAX_COLUMNS:
                        raise ValueError('Workbook exceeds column limit')
                    typ = c.attrib.get('t', 'n')
                    raw = c.findtext('s:v', default=None, namespaces=NS)
                    formula_element = c.find('s:f', NS)
                    value = raw
                    if typ == 's':
                        value = self.shared[int(raw)] if raw is not None else None
                    elif typ == 'inlineStr':
                        inline = c.find('s:is', NS)
                        value = ''.join(inline.itertext()) if inline is not None else None
                    elif typ == 'b':
                        value = raw == '1' if raw is not None else None
                    formula = '=' + (formula_element.text or '') if formula_element is not None else None
                    style = int(c.attrib.get('s', 0))
                    number_format = self.formats.get(self.styles[style], 'General') if style < len(self.styles) else 'General'
                    cell = {'column': column, 'address': address, 'cellType': typ, 'rawValue': raw,
                            'value': value, 'formula': formula, 'cachedValue': value if formula is not None else None,
                            'numberFormat': number_format}
                    if formula_element is not None and formula_element.attrib:
                        cell['formulaAttributes'] = dict(formula_element.attrib)
                    for merged_range, (left, top, right, bottom) in sheet['merged']:
                        if left <= column <= right and top <= row <= bottom:
                            cell['mergedRange'] = merged_range
                            cell['mergeAnchor'] = f'{get_column_letter(left)}{top}'
                            break
                    if address in sheet['comments']:
                        cell['comment'] = sheet['comments'][address]
                    if address in sheet['hyperlinks']:
                        cell['hyperlink'] = sheet['hyperlinks'][address]
                    cells.append(cell)
                yield row, cells
                node.clear()

    def close(self):
        self.archive.close()


class XlsSource:
    """BIFF values via xlrd; the original byte-identical copy is the formula evidence."""

    def __init__(self, path):
        try:
            import xlrd
        except ImportError as exc:
            raise ValueError('XLS needs xlrd==2.0.2 in an isolated environment; XLSX does not') from exc
        self.book = xlrd.open_workbook(str(path), formatting_info=True, on_demand=True)
        self.sheets = [{'ordinal': i + 1, 'name': sheet.name, 'width': sheet.ncols,
                        'state': 'visible', 'merged': [], 'sheet': sheet}
                       for i, sheet in enumerate(self.book.sheets())]
        self.xls_formula_limitation = True

    def rows(self, sheet):
        source = sheet['sheet']
        if source.nrows > MAX_ROWS or source.ncols > MAX_COLUMNS:
            raise ValueError('Workbook exceeds row/column limit')
        for row in range(source.nrows):
            cells = []
            for column in range(source.ncols):
                cell = source.cell(row, column)
                value = cell.value
                if cell.ctype in (2, 3):
                    value = format(Decimal(str(value)), 'f')
                    if value.endswith('.0'):
                        value = value[:-2]
                elif cell.ctype in (0, 6):
                    value = None
                fmt = self.book.xf_list[cell.xf_index].format_key
                cells.append({'column': column + 1, 'address': f'{get_column_letter(column+1)}{row+1}',
                              'cellType': f'biff:{cell.ctype}', 'rawValue': value, 'value': value,
                              'formula': None, 'cachedValue': None,
                              'formulaAvailability': 'ORIGINAL_BIFF_ONLY',
                              'numberFormat': self.book.format_map[fmt].format_str})
            yield row + 1, cells

    def close(self):
        self.book.release_resources()


class Migration:
    def __init__(self, source_path, kind, output, context):
        self.path, self.kind, self.output, self.context = source_path, kind, output, context
        self.manifests = {m['dataset']: m for m in (json.loads(p.read_text()) for p in TEMPLATE_DIR.glob('*.json'))}
        self.layouts = {}
        for manifest in self.manifests.values():
            for layout in manifest['sourceLayouts']:
                if layout['workbookRole'] == kind:
                    self.layouts.setdefault(layout['sheetOrdinal'], layout)
        self.counts, self.row_kinds = Counter(), Counter()
        self.errors = self.warnings = self.captured = self.observed = 0
        self.coverage = []
        self.streams = {}
        self.stack = ExitStack()
        self.evidence = self.open_output('evidence.jsonl')
        self.issues = self.open_output('issues.jsonl')
        self.source_hash = sha256_file(source_path)
        self.account_codes, self.account_parents = set(), []

    def open_output(self, name):
        stream = self.stack.enter_context((self.output / name).open('w', encoding='utf-8'))
        (self.output / name).chmod(0o600)
        return stream

    def issue(self, code, sheet, row, field, message, column=None, severity='ERROR'):
        self.errors += severity == 'ERROR'
        self.warnings += severity == 'WARNING'
        json_line(self.issues, {'severity': severity, 'code': code, 'sheetOrdinal': sheet['ordinal'],
                               'sheet': sheet['name'], 'row': row, 'column': column, 'field': field,
                               'message': message, 'suggestion': '确认源值或提供明确、版本化的迁移配置后重新转换。'})

    def settings(self, sheet):
        settings = dict(self.context.get('defaults', {}))
        settings.update(self.context.get('sheets', {}).get(str(sheet['ordinal']), {}))
        return settings

    def map_id(self, raw, mapping_key, sheet, row, field):
        mappings = dict(self.context.get(mapping_key, {}))
        mappings.update(self.settings(sheet).get(mapping_key, {}))
        if is_present(raw) and str(raw) in mappings:
            return mappings[str(raw)]
        if not is_present(raw):
            return None
        self.issue('EXACT_MAPPING_REQUIRED', sheet, row, field, '原始名称或编码没有经过确认的精确映射。')
        return None

    def period(self, raw, sheet, row, field='period', year=None):
        if not is_present(raw):
            return None
        value = str(raw).strip()
        match = re.fullmatch(r'(\d{4})[-./年]([0-9]{1,2})月?', value)
        if match:
            year, month = int(match[1]), int(match[2])
        elif re.fullmatch(r'\d{6}', value):
            year, month = int(value[:4]), int(value[4:])
        elif re.fullmatch(r'\d{1,2}(?:\.0)?月?', value):
            month = int(float(value.removesuffix('月')))
            if year is None:
                self.issue('PERIOD_YEAR_REQUIRED', sheet, row, field, '只提供月份，必须明确业务年份；文件名不作为年份依据。')
                return None
            year = int(year)
        else:
            self.issue('INVALID_PERIOD', sheet, row, field, '期间格式必须明确到年和月。')
            return None
        if not 1 <= month <= 12 or not 1900 <= int(year) <= 9999:
            self.issue('INVALID_PERIOD', sheet, row, field, '会计期间年月无效。')
            return None
        return f'{int(year):04}-{month:02}'

    def decimal(self, raw, sheet, row, field):
        if not is_present(raw):
            return None
        try:
            value = Decimal(str(raw))
            if not value.is_finite():
                raise InvalidOperation
            _, digits, exponent = value.as_tuple()
            precision = len(digits)
            scale = max(-exponent, 0)
            integer_digits = max(precision + exponent, 0)
            if (precision > MAX_DECIMAL_PRECISION or scale > MAX_DECIMAL_SCALE
                    or integer_digits > MAX_DECIMAL_INTEGER_DIGITS):
                self.issue('DECIMAL_LIMIT', sheet, row, field, '十进制精度最多38位、小数最多18位、展开后整数最多38位；原值保留，不舍入或截断。')
                return None
            return format(value, 'f')
        except (InvalidOperation, ValueError):
            self.issue('INVALID_DECIMAL', sheet, row, field, '金额或比率必须是明确十进制值；原始混合单位文本已保留。')
            return None

    def normalize(self, dataset, values, sheet, row):
        settings = self.settings(sheet)
        result = {}
        for field in self.manifests[dataset]['fields']:
            key = field['key']
            value = values.get(key)
            if not is_present(value) and field.get('derived'):
                value = settings.get(key)
            if 'sourceConstant' in field:
                if is_present(value) and value != field['sourceConstant']:
                    self.issue('SOURCE_CONSTANT_CONFLICT', sheet, row, key, '明确的源表头币种与填报币种冲突，不能覆盖。')
                value = field['sourceConstant']
            if key == 'companyId' and is_present(values.get(key)):
                value = self.map_id(values[key], 'companyMappings', sheet, row, key)
            if field['type'] == 'decimal':
                value = self.decimal(value, sheet, row, key)
            elif field['type'] == 'period' and is_present(value):
                value = self.period(value, sheet, row, key, self.context.get('periodYear'))
            elif field['type'] == 'integer' and is_present(value):
                try:
                    number = Decimal(str(value))
                    if number != number.to_integral_value():
                        raise ValueError
                    value = int(number)
                except (ValueError, InvalidOperation):
                    self.issue('INVALID_INTEGER', sheet, row, key, '要求整数。')
                    value = None
            elif is_present(value):
                value = str(value)
            else:
                value = None
            if isinstance(value, str) and exceeds_excel_cell_limit(value):
                self.issue('UNSUPPORTED_CELL_OUTPUT', sheet, row, key,
                           '文本超过Excel单元格32767个UTF-16单元限制；完整值保留在JSON和证据中，标准数据单元格留空并标注，不能正式入库。',
                           field.get('sourceColumn'))
            conditional_required = field.get('requiredWhenPresent') and is_present(values.get(field['requiredWhenPresent']))
            if (field.get('required') or conditional_required) and not is_present(value):
                self.issue('REQUIRED_CONTEXT', sheet, row, key, '必填值或明确的分区/口径未提供。', field.get('sourceColumn'))
            if value is not None and field.get('allowedValues') and value not in field['allowedValues']:
                self.issue('UNSUPPORTED_VALUE', sheet, row, key, '值不在固定模板允许的值域中；原始文本保留。')
            if key == 'asOfDate' and value is not None:
                try:
                    from datetime import date
                    date.fromisoformat(value)
                except ValueError:
                    self.issue('INVALID_DATE', sheet, row, key, '快照日期必须为有效YYYY-MM-DD。')
            result[key] = value
        code, display = result.get('accountCode'), result.get('accountName')
        if code and display and re.match(r'^\d+\\', display) and display.split('\\')[0] != code:
            self.issue('ACCOUNT_CODE_CONFLICT', sheet, row, 'accountCode', '科目编码与显示路径首段不一致；两者均保留且不自动纠正。')
        return result

    def emit(self, dataset, values, sheet, row, source_rows=None):
        normalized = self.normalize(dataset, values, sheet, row)
        if dataset not in self.streams:
            self.streams[dataset] = self.open_output(dataset + '.jsonl')
        json_line(self.streams[dataset], {'dataset': dataset, 'templateId': dataset + '-v1', 'templateVersion': 1,
                                        'rowKind': 'FACT', 'values': normalized,
                                        'sourceRef': {'sourceSha256': self.source_hash, 'sheetOrdinal': sheet['ordinal'],
                                                      'sheet': sheet['name'], 'row': row, 'relatedRows': source_rows or [row]},
                                        'normalizationRuleVersion': 'legacy-v1'})
        self.counts[dataset] += 1

    def classify(self, layout, values, cells, row, headers):
        if row in layout.get('headerRows', [1]):
            return 'HEADER'
        signature = layout.get('headerSignature', [])
        if signature and all(canonical_header(values.get(c['key'])) == canonical_header(h)
                             for c, h in zip(layout['columns'], signature)):
            return 'HEADER'
        if not any(is_present(c['value']) or c['formula'] or c.get('comment') for c in cells):
            return 'BLANK'
        if any(re.match(r'^(?:合计|小计|总计)(?:$|[（(\s])', str(values.get(key, '')))
               for key in ('period', 'category', 'projectName', 'fundName', 'accountCode')):
            return 'SUBTOTAL'
        if self.kind == 'expense' and not is_present(values.get('period')):
            identities = ('companyId', 'companyName', 'accountCode', 'accountName',
                          'departmentId', 'projectId', 'counterpartyId')
            if any(is_present(values.get(k)) for k in identities):
                return 'FACT'
            return 'SUBTOTAL' if any(is_present(values.get(k)) for k in ('amount', 'originalAmount')) else 'NOTE'
        if self.kind == 'fund_external':
            # Repeated headers may omit only the decorative first two cells.
            if values.get('projectName') == '被投企业简称':
                return 'HEADER'
            if not is_present(values.get('investmentDateText')) and not is_present(values.get('roundName')) and not is_present(values.get('projectName')):
                return 'SUBTOTAL' if any(is_present(values.get(k)) for k in ('investmentCost', 'heldValue', 'totalEquityValue')) else 'NOTE'
        return 'FACT'

    def handle_facts(self, sheet, row, values, layout, state):
        if self.kind in ('expense', 'revenue_cost'):
            self.emit(self.kind, values, sheet, row)
        elif self.kind == 'account_chart':
            code = str(values.get('accountCode') or '')
            if not re.fullmatch(r'(?:\d{4}|\d{6}|\d{8}|\d{10}|\d{12})', code):
                self.issue('ACCOUNT_CODE_LENGTH', sheet, row, 'accountCode', '科目编码必须为4/6/8/10/12位文本。')
            if code in self.account_codes:
                self.issue('DUPLICATE_ACCOUNT_CODE', sheet, row, 'accountCode', '科目编码重复。')
            self.account_codes.add(code)
            values['parentAccountCode'] = code[:-2] if len(code) > 4 else None
            values['accountLevel'] = (len(code) - 4) // 2 + 1
            self.account_parents.append((values['parentAccountCode'], row, sheet))
            self.emit('account_chart', values, sheet, row)
        elif self.kind == 'investment_detail':
            dataset = {1: 'investment_position', 2: 'investment_pnl', 3: 'investment_balance'}[sheet['ordinal']]
            if sheet['ordinal'] == 1:
                values['investeeId'] = self.map_id(values.get('investeeName'), 'investeeMappings', sheet, row, 'investeeId')
                explicit_date = self.settings(sheet).get('asOfDate')
                header_date = state.get('headerAsOfDate')
                if explicit_date and header_date and explicit_date != header_date:
                    self.issue('AS_OF_DATE_CONFLICT', sheet, row, 'asOfDate', '上下文快照日期与原表头明确日期不一致；保留表头日期并阻断。')
                values['asOfDate'] = header_date or explicit_date
                self.emit(dataset, values, sheet, row)
                for group in (1, 2):
                    prefix = f'financial{group}'
                    if not any(is_present(values.get(prefix + suffix)) for suffix in ('Month', 'Cash', 'NetAssets', 'Revenue', 'NetProfit')):
                        continue
                    group_year = self.context.get('periodGroupYears', {}).get(str(group))
                    period = self.period(values.get(prefix + 'Month'), sheet, row, 'period', group_year)
                    derived = dict(investeeName=values.get('investeeName'), investeeId=values['investeeId'],
                                   sourceMonth=values.get(prefix + 'Month'), period=period, periodGroup=group,
                                   cash=values.get(prefix+'Cash'), netAssets=values.get(prefix+'NetAssets'),
                                   revenue=values.get(prefix+'Revenue'), netProfit=values.get(prefix+'NetProfit'))
                    self.emit('investee_financial', derived, sheet, row)
            else:
                account = str(values.get('accountName') or '')
                match = re.match(r'^(\d+)\\', account)
                values['accountCode'] = match[1] if match else None
                self.emit(dataset, values, sheet, row)
        elif self.kind == 'fund_overview':
            if is_present(values.get('fundName')):
                state['fundName'] = values['fundName']
                state['fundId'] = self.map_id(values['fundName'], 'fundMappings', sheet, row, 'fundId')
                values['fundId'] = state['fundId']
                self.emit('fund_master', values, sheet, row)
                position = dict(values)
                for raw_key, normalized in [('investmentCostText','investmentCost'), ('carryingValueText','carryingValue'), ('dpiText','dpi'), ('ownershipRatioText','ownershipRatio'), ('annualProfitImpactText','annualProfitImpact')]:
                    raw = values.get(raw_key)
                    # Explicit context permits bare decimals. Mixed units stay unresolved.
                    if is_present(raw) and re.fullmatch(r'[+-]?\d+(?:\.\d+)?', str(raw)):
                        position[normalized] = raw
                    elif is_present(raw):
                        self.issue('MIXED_UNIT_TEXT', sheet, row, normalized, '金额含单位/币种文本；需明确字段口径，保留原文。')
                self.emit('fund_position', position, sheet, row)
            if is_present(values.get('projectName')):
                project = {k: v for k, v in values.items() if k in [c['key'] for c in layout['columns'] if c['column'] >= 18]}
                project['fundId'] = state.get('fundId')
                project['projectId'] = self.map_id(values['projectName'], 'projectMappings', sheet, row, 'projectId')
                self.emit('fund_project', project, sheet, row)
        elif self.kind == 'fund_external':
            direct_project = is_present(values.get('projectName'))
            if direct_project:
                state['projectName'] = values['projectName']
                state['projectId'] = self.map_id(values['projectName'], 'projectMappings', sheet, row, 'projectId')
                state['projectRow'] = row
            else:
                # Identity is carried only through the explicitly merged project range.
                valid_merge = any(left == 3 and top == state.get('projectRow') and top <= row <= bottom
                                  for _, (left, top, right, bottom) in sheet['merged'])
                if not valid_merge:
                    self.issue('ORPHAN_ROUND', sheet, row, 'projectName', '轮次行不在已确认项目的合并范围内。')
                    return
                values['projectName'] = state.get('projectName')
            values['projectId'] = state.get('projectId')
            values['fundId'] = self.settings(sheet).get('fundId')
            explicit_round = layout.get('roundColumn') is not None
            if direct_project:
                project_values = dict(values)
                if explicit_round:
                    # Descriptive anchor is not a project-level amount.
                    for field in self.manifests['fund_project']['fields']:
                        if field['type'] == 'decimal':
                            project_values[field['key']] = None
                self.emit('fund_project', project_values, sheet, row)
            if explicit_round:
                has_identity = is_present(values.get('roundName')) or is_present(values.get('investmentDateText'))
                has_financial_value = any(is_present(values.get(field['key']))
                                          for field in self.manifests['fund_round']['fields'] if field['type'] == 'decimal')
                if has_identity or has_financial_value:
                    if not has_identity:
                        self.issue('INCOMPLETE_ROUND_IDENTITY', sheet, row, 'roundName', '已提供轮次页金额但缺少投资日期和轮次名称；保留不完整轮次候选并阻断。')
                    self.emit('fund_round', values, sheet, row, [state.get('projectRow'), row])
            elif not explicit_round and direct_project and any(is_present(values.get(k)) for k in ('heldValue', 'latestValuation', 'totalEquityValue')):
                self.emit('fund_valuation', values, sheet, row)

    def process_sheet(self, source, sheet):
        layout = self.layouts.get(sheet['ordinal'])
        if not layout:
            known_supplemental = self.kind == 'revenue_cost' and sheet['ordinal'] in set(range(1, 17)) - {6}
            width = sheet['width']
            layout = {'columns': [{'column': i, 'key': f'sourceC{i:02}', 'header': None} for i in range(1, width+1)],
                      'headerRows': [], 'headerSignature': []}
            if not known_supplemental:
                self.issue('UNKNOWN_SHEET', sheet, 0, None, '工作表位置不在固定迁移清单中，全部原始数据已保留。')
            evidence_only = True
        else:
            evidence_only = False
        by_column = {c['column']: c for c in layout['columns']}
        headers, state = {}, {}
        physical_width = sheet['width']
        nonempty, formula_count, rows_count, extras = Counter(), Counter(), 0, set()
        required_header_rows = set(layout.get('headerRows', []))
        last_header = max(required_header_rows or {0})
        header_checked = not required_header_rows
        header_valid = not required_header_rows

        def finalize_headers():
            nonlocal header_checked, header_valid
            if header_checked:
                return
            header_checked = True
            missing = required_header_rows - headers.keys()
            if missing:
                for missing_row in sorted(missing):
                    self.issue('MISSING_HEADER', sheet, missing_row, None, '缺失固定多行表头中的必需行，停止该页事实转换。')
                header_valid = False
                return
            header_valid = True
            for col, spec in by_column.items():
                actual = headers.get(1, {}).get(col)
                if self.kind == 'fund_overview' and 24 <= col <= 26:
                    parent = headers.get(1, {}).get(24)
                    actual = f'{parent} / {headers.get(2, {}).get(col)}'
                if canonical_header(actual) != canonical_header(spec.get('header')):
                    header_valid = False
                    self.issue('HEADER_MISMATCH', sheet, last_header, spec['key'], '固定原始表头或列位置不匹配，停止该页事实转换。', col)
            if header_valid and self.kind == 'investment_detail' and sheet['ordinal'] == 1:
                match = re.fullmatch(r'账面价值\((\d{4})\.(\d{2})\.(\d{2})\)', str(headers.get(1, {}).get(6)))
                if match:
                    state['headerAsOfDate'] = '-'.join(match.groups())

        for row, cells in source.rows(sheet):
            rows_count += 1
            values = {}
            for cell in cells:
                column = cell['column']
                physical_width = max(physical_width, column)
                spec = by_column.get(column)
                cell['field'] = spec['key'] if spec else f'sourceC{column:02}'
                cell['header'] = spec.get('header') if spec else None
                values[cell['field']] = cell['value']
                present = is_present(cell['value']) or cell['formula'] is not None or bool(cell.get('comment'))
                if present:
                    nonempty[column] += 1
                    self.observed += 1
                    self.captured += 1
                if cell['formula'] is not None:
                    formula_count[column] += 1
                if column not in by_column and present and column not in extras:
                    extras.add(column)
                    self.issue('UNMAPPED_COLUMN', sheet, row, cell['field'], '额外列有提供内容，已按列号保存；需修订固定映射。', column)
            if row in required_header_rows:
                headers[row] = {c['column']: c['value'] for c in cells}
            if row >= last_header:
                finalize_headers()
            kind = 'SUPPLEMENTAL_EVIDENCE' if evidence_only else self.classify(layout, values, cells, row, headers)
            self.row_kinds[kind] += 1
            json_line(self.evidence, {'sourceSha256': self.source_hash, 'sheetOrdinal': sheet['ordinal'],
                                      'sheet': sheet['name'], 'sheetState': sheet['state'], 'row': row,
                                      'rowKind': kind, 'cells': cells})
            if kind == 'FACT' and header_valid:
                for cell in cells:
                    if cell['cellType'] == 'e':
                        definitions = [field for manifest in self.manifests.values() for field in manifest['fields']
                                       if field['key'] == cell['field']]
                        critical = any(f['required'] or f['type'] == 'decimal' for f in definitions)
                        self.issue('SOURCE_CELL_ERROR', sheet, row, cell['field'], '源单元格为Excel错误值，保留错误证据且规范化值为空。',
                                   cell['column'], 'ERROR' if critical else 'WARNING')
                        values[cell['field']] = None
                    if cell['field'] == 'period' and cell['cellType'] == 'n' and re.fullmatch(r'\d{4}\.\d', str(cell['value'])):
                        self.issue('AMBIGUOUS_NUMERIC_PERIOD', sheet, row, 'period', '小数月份丢失尾零后含义不唯一，请明确YYYY-MM期间。', cell['column'])
                        values['period'] = None
                    if cell['formula'] is not None and not is_present(cell['cachedValue']):
                        self.issue('FORMULA_CACHE_MISSING', sheet, row, cell['field'], '公式只作证据，不执行；缓存值缺失。', cell['column'])
                self.handle_facts(sheet, row, values, layout, state)
        finalize_headers()
        self.coverage.append({'sheetOrdinal': sheet['ordinal'], 'sheet': sheet['name'], 'state': sheet['state'],
                              'physicalColumnCount': physical_width, 'rowCount': rows_count,
                              'headerValid': header_valid, 'evidenceOnly': evidence_only,
                              'columns': [{'column': i, 'key': by_column.get(i, {}).get('key', f'sourceC{i:02}'),
                                           'header': by_column.get(i, {}).get('header'),
                                           'nonEmptyCells': nonempty[i], 'formulaCells': formula_count[i],
                                           'disposition': 'SOURCE_AND_PROJECTION' if i in by_column and not evidence_only else 'SOURCE_EVIDENCE'}
                                          for i in range(1, physical_width+1)]})

    def run(self):
        source = XlsSource(self.path) if self.path.suffix.lower() == '.xls' else XlsxSource(self.path)
        try:
            if source.xls_formula_limitation:
                self.issue('BIFF_FORMULA_INDEX_UNAVAILABLE', source.sheets[0], 0, None,
                           'XLS公式字节保留在原件副本，xlrd仅提取缓存值；转换结果须使用支持BIFF公式取证的运行时复核。')
            for sheet in source.sheets:
                self.process_sheet(source, sheet)
            for parent, row, sheet in self.account_parents:
                if parent and parent not in self.account_codes:
                    self.issue('MISSING_ACCOUNT_PARENT', sheet, row, 'parentAccountCode', '上级科目编码未在同一参考集中提供。')
            summary = {'sourceSha256': self.source_hash, 'sourceKind': self.kind,
                       'sourceUnchanged': self.source_hash == sha256_file(self.path),
                       'facts': dict(self.counts), 'rowKinds': dict(self.row_kinds),
                       'errors': self.errors, 'warnings': self.warnings,
                       'status': 'INVALID' if self.errors else 'PROVISIONAL',
                       'activation': 'NEVER_BY_MIGRATION', 'ruleVersion': 'legacy-v1'}
            if not summary['sourceUnchanged']:
                raise RuntimeError('Source changed during migration')
            coverage = {'sourceSha256': self.source_hash, 'sheets': self.coverage,
                        'observedNonEmptyCells': self.observed, 'capturedNonEmptyCells': self.captured,
                        'lostNonEmptyCells': self.observed - self.captured}
            for name, value in [('summary.json', summary), ('coverage.json', coverage)]:
                with self.open_output(name) as stream:
                    json.dump(value, stream, ensure_ascii=False, indent=2)
                    stream.write('\n')
            return summary
        finally:
            source.close()
            self.stack.close()


def write_standard_workbooks(output, summary):
    """Produce uploadable fixed templates while keeping legacy evidence inspectable.

    Formula-like strings are forced to text. Lineage supplied by this offline tool
    is an unverified claim until a server verifies the original source/hash.
    """
    from openpyxl import Workbook
    from openpyxl.cell import WriteOnlyCell
    from openpyxl.comments import Comment
    from openpyxl.styles import Font, PatternFill, Alignment

    def append_text(sheet, values, header=False, allow_unsupported=False):
        cells = []
        for value in values:
            text = None if value is None else str(value)
            unsupported = text is not None and exceeds_excel_cell_limit(text)
            if unsupported and not allow_unsupported:
                raise ValueError('Unsupported Excel output cell length; full source remains in preserved evidence')
            cell = WriteOnlyCell(sheet, value=None if unsupported else text)
            cell.data_type = 's'
            if unsupported:
                cell.comment = Comment('超出Excel文本长度限制。完整原值见隐藏来源证据及JSON；已记录阻断问题，未截断值。', 'FTS')
            cell.font = Font(name='Arial', size=10, bold=header)
            cell.alignment = Alignment(vertical='center')
            if header:
                cell.fill = PatternFill('solid', fgColor='F2F2F2')
            cells.append(cell)
        sheet.append(cells)

    outputs = []
    for dataset, count in summary['facts'].items():
        if not count:
            continue
        manifest = json.loads((TEMPLATE_DIR / (dataset + '-v1.json')).read_text())
        workbook = Workbook(write_only=True)
        instructions = workbook.create_sheet('说明')
        append_text(instructions, [manifest['name'] + ' v1'], header=True)
        for note in manifest['instructions']:
            append_text(instructions, [note])
        append_text(instructions, ['这是待校验的迁移候选数据；更正后仍需服务端验证及显式应用。'])
        append_text(instructions, ['原始来源链接为未验证元数据，需原件哈希核验后才能称为已验证溯源。'])
        append_text(instructions, ['超长文本的数据单元格留空并附批注，完整内容保留在来源证据中；此类问题必须更正。'])
        instructions.column_dimensions['A'].width = 100
        data = workbook.create_sheet('数据')
        data.freeze_panes = 'A2'
        keys = manifest['layout']['headerSignature']
        append_text(data, keys, header=True)
        for column in range(1, len(keys) + 1):
            data.column_dimensions[get_column_letter(column)].width = 20
        lineage = workbook.create_sheet('_fts_lineage')
        lineage.sheet_state = 'hidden'
        append_text(lineage, ['dataRow', 'sourceSha256', 'sourceSheetOrdinal', 'sourceSheet', 'sourceRow',
                              'relatedRows', 'ruleVersion', 'evidenceId'], header=True)
        with (output / (dataset + '.jsonl')).open() as records:
            for data_row, line in enumerate(records, 2):
                record = json.loads(line)
                append_text(data, [record['values'].get(key) for key in keys], allow_unsupported=True)
                ref = record['sourceRef']
                append_text(lineage, [data_row, ref['sourceSha256'], ref['sheetOrdinal'], ref['sheet'], ref['row'],
                                      json.dumps(ref['relatedRows']), record['normalizationRuleVersion'],
                                      f"{ref['sheetOrdinal']}:{ref['row']}"])
        data.auto_filter.ref = f'A1:{get_column_letter(len(keys))}{count+1}'
        metadata = workbook.create_sheet('_fts_metadata')
        metadata.sheet_state = 'hidden'
        for pair in [('templateId', manifest['id']), ('templateVersion', manifest['version']),
                     ('sourceSha256', summary['sourceSha256']), ('normalizationRuleVersion', summary['ruleVersion']),
                     ('lineageTrust', 'UNVERIFIED_IMPORT_METADATA'), ('migrationStatus', summary['status'])]:
            append_text(metadata, pair)
        evidence = workbook.create_sheet('_fts_evidence')
        evidence.sheet_state = 'hidden'
        append_text(evidence, ['sourceSheetOrdinal', 'sourceSheet', 'sourceRow', 'rowKind',
                               'chunkIndex', 'chunkCount', 'evidenceJson'], header=True)
        with (output / 'evidence.jsonl').open() as records:
            for line in records:
                record = json.loads(line)
                # Excel's cell limit is 32,767 characters. UTF-16 code units are
                # bounded too, so astral Unicode cannot silently truncate text.
                pieces, piece, length = [], [], 0
                for char in line.rstrip('\n'):
                    size = 2 if ord(char) > 0xFFFF else 1
                    if length + size > 30_000:
                        pieces.append(''.join(piece))
                        piece, length = [], 0
                    piece.append(char)
                    length += size
                pieces.append(''.join(piece))
                for index, piece in enumerate(pieces, 1):
                    append_text(evidence, [record['sheetOrdinal'], record['sheet'], record['row'], record['rowKind'],
                                          index, len(pieces), piece])
        example = workbook.create_sheet('示例')
        append_text(example, ['此页保留供合成示例使用，不导入；迁移数据位于数据页。'])
        append_text(example, keys, header=True)
        target = output / (manifest['id'] + '.xlsx')
        workbook.save(target)
        target.chmod(0o600)
        outputs.append(target.name)
    return outputs


def migrate(input_path, source_kind, output_dir, context=None):
    """Emit immutable source copy, normalized JSONL, full evidence and discrepancies."""
    source, output = Path(input_path).resolve(), Path(output_dir).resolve()
    if source_kind not in SOURCE_KINDS:
        raise ValueError('Unknown fixed source kind')
    if source.suffix.lower() not in ('.xls', '.xlsx'):
        raise ValueError('Only fixed XLS/XLSX workbooks are supported')
    if output == source or any((p / '.git').exists() for p in [output, *output.parents]):
        raise ValueError('Private outputs must be outside Git and separate from the source')
    if output.exists() and any(output.iterdir()):
        raise ValueError('Output directory must be new or empty; previous derivatives are immutable')
    output.mkdir(parents=True, exist_ok=True)
    output.chmod(0o700)
    original = output / ('source-original' + source.suffix.lower())
    shutil.copyfile(source, original)
    original.chmod(0o400)
    if sha256_file(source) != sha256_file(original):
        raise RuntimeError('Source copy hash mismatch')
    summary = Migration(source, source_kind, output, context or {}).run()
    summary['standardWorkbooks'] = write_standard_workbooks(output, summary)
    summary['lineageTrust'] = 'UNVERIFIED_IMPORT_METADATA'
    with (output / 'summary.json').open('w') as stream:
        json.dump(summary, stream, ensure_ascii=False, indent=2)
        stream.write('\n')
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', required=True, type=Path)
    parser.add_argument('--source-kind', required=True, choices=SOURCE_KINDS)
    parser.add_argument('--output-dir', required=True, type=Path)
    parser.add_argument('--context', type=Path, help='Private explicit mappings and period/unit context JSON')
    args = parser.parse_args()
    context = json.loads(args.context.read_text()) if args.context else {}
    summary = migrate(args.input, args.source_kind, args.output_dir, context)
    print(json.dumps(summary, ensure_ascii=False))
    return 2 if summary['errors'] else 0


if __name__ == '__main__':
    raise SystemExit(main())
