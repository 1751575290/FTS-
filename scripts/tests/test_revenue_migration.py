"""Synthetic revenue normalization checks; source evidence must remain unchanged."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from zipfile import ZipFile
import xml.etree.ElementTree as ET

from openpyxl import Workbook, load_workbook
from synthetic_workbooks import manifest

spec = importlib.util.spec_from_file_location('legacy', Path(__file__).resolve().parents[1] / 'migrate-legacy-workbooks.py')
legacy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(legacy)


class RevenueMigration(unittest.TestCase):
    def test_missing_company_stays_blocking_despite_present_name_and_keeps_source_evidence(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            workbook = Workbook()
            for index in range(5):
                workbook.create_sheet(f'Supplement {index}')
            sheet = workbook.worksheets[5]
            sheet.append(manifest('revenue_cost')['sourceLayouts'][0]['headerSignature'])
            common = ['202512', '6001', None, 'Synthetic company', '6001', 'Synthetic revenue', None, None,
                      None, None, None, None, None, None, None, 'USD', 'USD', '10.01', '70.07', '7', None, None, None]
            sheet.append(common)
            sheet.append(common[:2] + ['EXISTING'] + common[3:])
            source = root / 'source.xlsx'
            workbook.save(source)
            settings = {'defaults': {'ledger': 'CONFIRMED', 'unit': '元'},
                        'companyMappings': {'EXISTING': 'EXISTING'}}
            out = root / 'out'
            result = legacy.migrate(source, 'revenue_cost', out, settings)
            records = [json.loads(line) for line in (out / 'revenue_cost.jsonl').read_text(encoding='utf-8').splitlines()]
            self.assertEqual([None, 'EXISTING'], [r['values']['companyId'] for r in records])
            self.assertEqual('70.07', records[0]['values']['amount'])
            evidence = [json.loads(line) for line in (out / 'evidence.jsonl').read_text(encoding='utf-8').splitlines()]
            original = next(r for r in evidence if r['sheetOrdinal'] == 6 and r['row'] == 2)
            self.assertFalse(any(c['column'] == 3 and c['value'] for c in original['cells']))
            self.assertEqual(1, result['errors'])
            self.assertEqual('INVALID', result['status'])

    def test_generated_helper_does_not_contain_unrecognized_example_rows(self):
        # The server only allows its exact example layout or no example sheet.
        # An explanatory row in the example tab made every legacy upload INVALID.
        from synthetic_workbooks import make_expense, context
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            legacy.migrate(make_expense(root / 'source.xlsx'), 'expense', root / 'out', context())
            workbook = load_workbook(root / 'out/expense-v1.xlsx', read_only=True)
            try:
                self.assertNotIn('示例', workbook.sheetnames)
            finally:
                workbook.close()
            with ZipFile(root / 'out/expense-v1.xlsx') as archive:
                metadata = ET.fromstring(archive.read('xl/workbook.xml'))
                self.assertEqual([], metadata.findall('.//{*}definedName'),
                                 'Fixed-template importer rejects formula-bearing named ranges')


if __name__ == '__main__':
    unittest.main()
