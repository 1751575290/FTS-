"""Synthetic-only workbook fixtures. No private workbook content is used."""
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import xml.etree.ElementTree as ET
from openpyxl import Workbook

ROOT = Path(__file__).resolve().parents[2]
TEMPLATES = ROOT / 'backend/src/main/resources/templates'

def manifest(dataset):
    return json.loads((TEMPLATES / f'{dataset}-v1.json').read_text())

def rewrite_sheet_xml(path, sheet_number, change):
    """Patch malformed/edge XLSX inputs without an author's silent string truncation."""
    with ZipFile(path) as source:
        entries = {name: source.read(name) for name in source.namelist()}
    part = f'xl/worksheets/sheet{sheet_number}.xml'
    root = ET.fromstring(entries[part])
    change(root, {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'})
    entries[part] = ET.tostring(root)
    with ZipFile(path, 'w', ZIP_DEFLATED) as target:
        for name, data in entries.items():
            target.writestr(name, data)
    return path

def make_fund_overview(path):
    workbook = Workbook()
    sheet = workbook.active
    first = list(manifest('fund_position')['sourceLayouts'][0]['headerSignature'])
    first[23:26] = ['最近一轮融资', None, None]
    sheet.append(first)
    sheet.append([None]*23+['时间','Stage','投后估值'])
    sheet.append(['Synthetic category','Synthetic fund',None,None,None,None,None,None,'10.10',None,'20.20'])
    workbook.save(path)
    return path

def make_external(path):
    workbook = Workbook()
    workbook.remove(workbook.active)
    for layout in manifest('fund_round')['sourceLayouts']:
        sheet = workbook.create_sheet(f'Synthetic Fund {layout["sheetOrdinal"]}')
        sheet.append(layout['headerSignature'])
    sheet = workbook.worksheets[6]
    sheet.append(['synthetic fund note', '1', 'Synthetic Project', 'Synthetic Industry', None, '持有', '2025-01-10', '10.10', '1.01', 'Seed', '10', '1.11', '11.10', '0', None, 'Synthetic description', 'Synthetic memo'])
    sheet.append([None, None, None, None, None, None, '2025-03-20', '20.20', '2.02', 'Series A', '10', '2.22', '22.20'])
    sheet.append([None, None, None, None, None, None, None, '30.30', None, None, None, None, '33.30'])
    sheet.merge_cells('C2:C4')
    sheet.merge_cells('D2:D4')
    sheet.merge_cells('N2:N4')
    # An exact repeated header is evidence; it cannot become a project or round.
    sheet.append(manifest('fund_round')['sourceLayouts'][6]['headerSignature'])
    workbook.save(path)
    return path

def make_investment(path):
    workbook = Workbook()
    workbook.remove(workbook.active)
    for dataset in ['investment_position', 'investment_pnl', 'investment_balance']:
        layout = manifest(dataset)['sourceLayouts'][0]
        sheet = workbook.create_sheet(f'Synthetic {dataset}')
        sheet.append(layout['headerSignature'])
    workbook.worksheets[0].append(['合计（合成）', None, None, None, None, '99.99'])
    workbook.worksheets[0].append(['Synthetic', 'Synthetic account', 'Synthetic ledger', 'Synthetic investee', '0.1', '-10.10', None, None, None, None, None, '12', '=1+999', '4.40', '5.50', '-6.60', '11', '7.70', '8.80', '9.90', '0', None, 'N', None])
    workbook.worksheets[1].append(['12', 'Synthetic ledger', '6001\\Synthetic account', 'Synthetic party', '借', '0', '0', '1.25', '0', '1.25', '贷', '-1.25', '-1.25', 'CNY', '1', '-1.25'])
    workbook.save(path)
    # Add a stored cache without executing the formula. Real files can contain one.
    ns = {'x': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
    with ZipFile(path) as source:
        entries = {name: source.read(name) for name in source.namelist()}
    root = ET.fromstring(entries['xl/worksheets/sheet1.xml'])
    cell = root.find(".//x:c[@r='M3']", ns)
    cell.find('x:v', ns).text = '3'
    entries['xl/worksheets/sheet1.xml'] = ET.tostring(root)
    with ZipFile(path, 'w', ZIP_DEFLATED) as target:
        for name, data in entries.items():
            target.writestr(name, data)
    return path

def make_expense(path, extra=False, header_override=None):
    workbook = Workbook()
    sheet = workbook.active
    headers = manifest('expense')['sourceLayouts'][0]['headerSignature']
    if header_override is not None:
        headers[header_override[0]] = header_override[1]
    sheet.append(headers + ([None] if extra else []))
    row = ['2025.12','SOURCE-001','Synthetic company','660201','660202\\Synthetic account',None,None,None,None,None,None,'N',None,None,None,None,'Synthetic type',None,None,None,None,None,None,None,'CNY','1','0.10','0.10','Fixed']
    sheet.append(row + (['supplemental evidence'] if extra else []))
    workbook.save(path)
    return path

def context():
    return {'defaults': {'companyId':'SYNTHETIC-COMPANY','reportingCompanyId':'SYNTHETIC-COMPANY','ledger':'SYNTHETIC-LEDGER','unit':'元','currency':'CNY','asOfDate':'2025-12-31','referenceSetId':'SYNTHETIC-REF'}, 'companyMappings': {'SOURCE-001':'SYNTHETIC-COMPANY'}, 'sheets': {'7': {'fundId':'SYNTHETIC-FUND','projectMappings': {'Synthetic Project':'SYNTHETIC-PROJECT'}}}, 'investeeMappings': {'Synthetic investee':'SYNTHETIC-INVESTEE'}, 'periodGroupYears': {'1':2025,'2':2024}, 'periodYear':2025}
