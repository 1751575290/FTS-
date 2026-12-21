"""Synthetic checks for preparing a reviewed subset, never partially applying a batch."""
import copy
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('activation', Path(__file__).resolve().parents[1] / 'prepare-revenue-activation.py')
activation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(activation)


class RevenueActivation(unittest.TestCase):
    def test_split_keeps_missing_company_and_raw_reference_without_changing_financial_fields(self):
        records = [
            {'values': {'companyId': company, 'counterpartyId': counterparty,
                        'amount': '-0.100000000000000001', 'originalAmount': '10.01', 'fxRate': '7.123456789012345678',
                        'category': '其他', 'mappedRegion': '合成区域'},
             'sourceRef': {'row': row, 'sourceSha256': 'synthetic-hash'}, 'normalizationRuleVersion': 'synthetic-v1'}
            for row, company, counterparty in [(2, 'A', 'N/A'), (3, None, 'N/A'), (4, 'B', 'C1')]
        ]
        original = copy.deepcopy(records)
        ready, held, corrections = activation.prepare(records)
        self.assertEqual(original, records)
        self.assertEqual([2, 4], [r['sourceRef']['row'] for r in ready])
        self.assertEqual([3], [r['sourceRef']['row'] for r in held])
        self.assertIsNone(held[0]['values']['companyId'])
        self.assertIsNone(ready[0]['values']['counterpartyId'])
        self.assertEqual('C1', ready[1]['values']['counterpartyId'])
        self.assertEqual([2, 3], [r['sourceRef']['row'] for r in corrections])
        for correction in corrections:
            self.assertEqual('counterpartyId', correction['field'])
            self.assertEqual('N/A', correction['sourceValue'])
            self.assertIsNone(correction['normalizedValue'])
        by_row = {r['sourceRef']['row']: r for r in ready + held}
        for source in original:
            result = by_row[source['sourceRef']['row']]
            self.assertEqual(source['sourceRef'], result['sourceRef'])
            for key, value in source['values'].items():
                if key != 'counterpartyId':
                    self.assertEqual(value, result['values'][key])

    def test_unknown_non_sentinel_code_is_not_erased_or_company_invented(self):
        ready, held, corrections = activation.prepare([
            {'values': {'companyId': ' ', 'companyName': 'Synthetic', 'counterpartyId': 'UNKNOWN/1'},
             'sourceRef': {'row': 2}, 'normalizationRuleVersion': 'v1'}
        ])
        self.assertEqual([], ready)
        self.assertEqual('UNKNOWN/1', held[0]['values']['counterpartyId'])
        self.assertEqual(' ', held[0]['values']['companyId'])
        self.assertEqual([], corrections)


if __name__ == '__main__':
    unittest.main()
