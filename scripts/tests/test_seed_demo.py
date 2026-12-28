import importlib.util
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / 'seed-demo.py'
SPEC = importlib.util.spec_from_file_location('seed_demo', SCRIPT)
seed_demo = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(seed_demo)


class SeedDemoTest(unittest.TestCase):
    def test_revenue_rows_keep_projects_in_separate_backend_groups(self):
        common = {'companyId': 'FTS_DEMO', 'currency': 'CNY', 'unit': '元'}
        rows = seed_demo.demo_revenue_rows(common)
        self.assertEqual({'GMA01', 'GMB01'}, {row['projectId'] for row in rows})
        self.assertEqual({'合成项目甲', '合成项目乙'}, {row['projectName'] for row in rows})
        self.assertEqual({'GMA01', 'GMB01'}, {row['projectId'][:5] for row in rows})
        self.assertEqual('450', str(sum(int(row['amount']) for row in rows if row['category'] == '收入')))

    def test_expense_rows_have_classification_path_for_dashboard(self):
        common = {'companyId': 'FTS_DEMO', 'currency': 'CNY', 'unit': '元'}
        rows = seed_demo.demo_expense_rows(common)
        self.assertEqual(4, len(rows))
        self.assertEqual({'管理费用'}, {row['accountLevel1'] for row in rows})
        self.assertTrue(all(row['accountName'].startswith('6601\\管理费用\\职工薪酬\\') for row in rows))
        self.assertEqual({'固定'}, {row['costBehavior'] for row in rows})
        self.assertEqual('45', str(sum(int(row['amount']) for row in rows)))


if __name__ == '__main__':
    unittest.main()
