"""Behavior tests catch loss, inferred facts, double counting and source mutation."""
import hashlib
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from openpyxl import Workbook
from synthetic_workbooks import make_external, make_investment, make_expense, make_fund_overview, rewrite_sheet_xml, context

SCRIPT = Path(__file__).resolve().parents[1] / 'migrate-legacy-workbooks.py'
spec = importlib.util.spec_from_file_location('legacy', SCRIPT)
legacy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(legacy)

def rows(path):
    return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

class MigrationBehavior(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
    def tearDown(self):
        self.tmp.cleanup()

    def test_two_rounds_and_subtotal_are_two_additive_facts_with_reconciliation(self):
        path = make_external(self.root/'synthetic.xlsx')
        before = hashlib.sha256(path.read_bytes()).hexdigest()
        out = self.root/'out'
        summary = legacy.migrate(path, 'fund_external', out, context())
        self.assertEqual(2, summary['facts'].get('fund_round', 0))
        facts = rows(out/'fund_round.jsonl')
        self.assertEqual(['10.10','20.20'], [r['values']['investmentCost'] for r in facts])
        self.assertEqual(['SYNTHETIC-PROJECT']*2,[r['values']['projectId'] for r in facts])
        self.assertIsNone(facts[1]['values'].get('realizedAmount'))  # no monetary merge fill
        evidence = rows(out/'evidence.jsonl')
        subtotal = next(r for r in evidence if r['sheetOrdinal']==7 and r['row']==4)
        self.assertEqual('SUBTOTAL', subtotal['rowKind'])
        self.assertEqual('30.30', next(c['value'] for c in subtotal['cells'] if c['column']==8))
        self.assertEqual('HEADER', next(r for r in evidence if r['sheetOrdinal']==7 and r['row']==5)['rowKind'])
        self.assertEqual(before, hashlib.sha256(path.read_bytes()).hexdigest())

    def test_duplicate_headers_and_formula_cache_keep_separate_evidence_and_groups(self):
        path = make_investment(self.root/'synthetic.xlsx')
        out = self.root/'out'
        summary = legacy.migrate(path,'investment_detail',out,context())
        self.assertEqual(2,summary['facts'].get('investee_financial',0))
        position = rows(out/'investment_position.jsonl')[0]
        self.assertEqual('3',position['values']['financial1Cash'])
        self.assertEqual('7.70',position['values']['financial2Cash'])
        self.assertEqual(['2025-12','2024-11'],[r['values']['period'] for r in rows(out/'investee_financial.jsonl')])
        source = next(r for r in rows(out/'evidence.jsonl') if r['sheetOrdinal']==1 and r['row']==3)
        formula = next(c for c in source['cells'] if c['column']==13)
        self.assertEqual('=1+999',formula['formula'])  # would be 1000 if executed; stored cache is 3
        self.assertEqual('3',formula['cachedValue'])
        self.assertEqual(12,next(c['column'] for c in source['cells'] if c['field']=='financial1Month'))
        self.assertEqual(17,next(c['column'] for c in source['cells'] if c['field']=='financial2Month'))
        pnl = rows(out/'investment_pnl.jsonl')[0]['values']
        self.assertEqual(('借','贷','-1.25'),(pnl['openingDirection'],pnl['closingDirection'],pnl['amount']))

    def test_filename_year_and_absent_units_are_not_inferred(self):
        path = make_investment(self.root/'synthetic_2099-12-31.xlsx')
        out = self.root/'out'
        result = legacy.migrate(path,'investment_detail',out,{})
        self.assertGreater(result['errors'],0)
        pnl = rows(out/'investment_pnl.jsonl')[0]['values']
        self.assertIsNone(pnl.get('period'))
        self.assertIsNone(pnl.get('unit'))
        issues = rows(out/'issues.jsonl')
        self.assertIn('PERIOD_YEAR_REQUIRED',{i['code'] for i in issues})
        self.assertIn('REQUIRED_CONTEXT',{i['code'] for i in issues})

    def test_extra_unnamed_column_retained_and_blocks_ready(self):
        path = make_expense(self.root/'synthetic.xlsx',extra=True)
        out=self.root/'out'
        result=legacy.migrate(path,'expense',out,context())
        self.assertGreater(result['errors'],0)
        evidence=next(r for r in rows(out/'evidence.jsonl') if r['row']==2)
        self.assertEqual('supplemental evidence',next(c['value'] for c in evidence['cells'] if c['column']==30))
        self.assertIn('UNMAPPED_COLUMN',{i['code'] for i in rows(out/'issues.jsonl')})
        coverage=json.loads((out/'coverage.json').read_text())
        self.assertEqual(30,coverage['sheets'][0]['physicalColumnCount'])
        self.assertEqual(0,coverage['lostNonEmptyCells'])

    def test_header_mismatch_has_evidence_but_no_normalized_facts(self):
        path=make_expense(self.root/'synthetic.xlsx',header_override=(26,'wrong amount header'))
        out=self.root/'out'
        result=legacy.migrate(path,'expense',out,context())
        self.assertGreater(result['errors'],0)
        self.assertEqual(0,result['facts'].get('expense',0))
        self.assertTrue(rows(out/'evidence.jsonl'))
        self.assertIn('HEADER_MISMATCH',{i['code'] for i in rows(out/'issues.jsonl')})

    def test_code_conflict_blocks_without_replacing_either_source(self):
        path=make_expense(self.root/'synthetic.xlsx')
        out=self.root/'out'
        result=legacy.migrate(path,'expense',out,context())
        self.assertGreater(result['errors'],0)
        values=rows(out/'expense.jsonl')[0]['values']
        self.assertEqual('660201',values['accountCode'])
        self.assertEqual('660202\\Synthetic account',values['accountName'])
        self.assertEqual('SYNTHETIC-COMPANY',values['companyId'])
        self.assertIn('ACCOUNT_CODE_CONFLICT',{i['code'] for i in rows(out/'issues.jsonl')})

    def test_fund_block_emits_one_position_without_copying_parent_money_to_projects(self):
        from synthetic_workbooks import manifest
        workbook = Workbook()
        sheet = workbook.active
        layout = manifest('fund_position')['sourceLayouts'][0]
        first = list(layout['headerSignature'])
        first[23:26] = ['最近一轮融资', None, None]
        sheet.append(first)
        sheet.append([None]*23+['时间','Stage','投后估值'])
        parent = ['Synthetic category','Synthetic fund',None,None,None,None,None,None,'10.10',None,'20.20']
        sheet.append(parent+[None]*7+['Synthetic project one'])
        sheet.append([None]*18+['Synthetic project two'])
        for col in ['A','B','I','K']:
            sheet.merge_cells(f'{col}3:{col}4')
        path=self.root/'synthetic.xlsx'
        workbook.save(path)
        config=context()
        config['fundMappings']={'Synthetic fund':'SYNTHETIC-FUND'}
        config['projectMappings']={'Synthetic project one':'P1','Synthetic project two':'P2'}
        out=self.root/'out'
        result=legacy.migrate(path,'fund_overview',out,config)
        self.assertEqual(1,result['facts'].get('fund_position',0))
        self.assertEqual(2,result['facts'].get('fund_project',0))
        positions=rows(out/'fund_position.jsonl')
        self.assertEqual('10.10',positions[0]['values']['investmentCost'])
        self.assertIsNone(positions[0]['values'].get('dpi'))
        self.assertEqual(['P1','P2'],[r['values']['projectId'] for r in rows(out/'fund_project.jsonl')])
        self.assertTrue(all(r['values'].get('investmentCost') is None for r in rows(out/'fund_project.jsonl')))

    def test_account_hierarchy_preserves_leading_zero_and_all_five_levels(self):
        from synthetic_workbooks import manifest
        workbook=Workbook()
        sheet=workbook.active
        sheet.append(manifest('account_chart')['sourceLayouts'][0]['headerSignature'])
        for code in ['0100','010001','01000101','0100010101','010001010101']:
            sheet.append([code,'Synthetic account',code+'\\Synthetic account','资产',None,'借方',None,'是',None])
        path=self.root/'synthetic.xlsx'
        workbook.save(path)
        out=self.root/'out'
        result=legacy.migrate(path,'account_chart',out,context())
        self.assertEqual(5,result['facts'].get('account_chart',0))
        accounts=rows(out/'account_chart.jsonl')
        self.assertEqual('0100',accounts[0]['values']['accountCode'])
        self.assertEqual(('0100010101',5),(accounts[-1]['values']['parentAccountCode'],accounts[-1]['values']['accountLevel']))

    def test_rmb_amount_currency_stays_distinct_from_original_usd_currency(self):
        from openpyxl import load_workbook
        path=make_investment(self.root/'synthetic.xlsx')
        workbook=load_workbook(path)
        workbook.worksheets[1]['N2']='USD'
        workbook.save(path)
        out=self.root/'out'
        legacy.migrate(path,'investment_detail',out,context())
        values=rows(out/'investment_pnl.jsonl')[0]['values']
        self.assertEqual(('USD','CNY'),(values['currency'],values.get('amountCurrency')))

    def test_expense_base_currency_needs_explicit_context_and_preserves_original(self):
        from openpyxl import load_workbook
        path=make_expense(self.root/'synthetic.xlsx')
        workbook=load_workbook(path)
        workbook.active['Y2']='USD'
        workbook.save(path)
        missing=self.root/'missing'
        legacy.migrate(path,'expense',missing,context())
        self.assertIn('amountCurrency',{i['field'] for i in rows(missing/'issues.jsonl') if i['code']=='REQUIRED_CONTEXT'})
        supplied=context()
        supplied['defaults']['amountCurrency']='CNY'
        out=self.root/'confirmed'
        legacy.migrate(path,'expense',out,supplied)
        values=rows(out/'expense.jsonl')[0]['values']
        self.assertEqual(('USD','CNY'),(values['currency'],values.get('amountCurrency')))

    def test_numeric_decimal_period_does_not_guess_january_or_october(self):
        from openpyxl import load_workbook
        path=make_expense(self.root/'synthetic.xlsx')
        workbook=load_workbook(path)
        workbook.active['A2']=2025.1
        workbook.save(path)
        out=self.root/'out'
        legacy.migrate(path,'expense',out,context())
        self.assertIsNone(rows(out/'expense.jsonl')[0]['values']['period'])
        self.assertIn('AMBIGUOUS_NUMERIC_PERIOD',{i['code'] for i in rows(out/'issues.jsonl')})

    def test_blank_period_real_expense_row_is_retained_with_blocking_issue(self):
        from openpyxl import load_workbook
        path=make_expense(self.root/'synthetic.xlsx')
        workbook=load_workbook(path)
        workbook.active['A2']=None
        workbook.save(path)
        out=self.root/'out'
        result=legacy.migrate(path,'expense',out,context())
        self.assertEqual(1,result['facts'].get('expense',0))
        self.assertIsNone(rows(out/'expense.jsonl')[0]['values']['period'])
        self.assertIn('period',{i['field'] for i in rows(out/'issues.jsonl') if i['code']=='REQUIRED_CONTEXT'})

    def test_standard_workbook_exact_headers_preserve_formula_cache_and_legacy_row(self):
        from openpyxl import load_workbook
        from synthetic_workbooks import manifest
        path=make_investment(self.root/'synthetic.xlsx')
        out=self.root/'out'
        legacy.migrate(path,'investment_detail',out,context())
        target=out/'investment_position-v1.xlsx'
        self.assertTrue(target.exists(),'migration must produce a fixed-template upload workbook')
        workbook=load_workbook(target,read_only=True,data_only=False)
        self.assertEqual(manifest('investment_position')['layout']['headerSignature'],list(next(workbook['数据'].values)))
        metadata=dict(workbook['_fts_metadata'].values)
        self.assertEqual(('investment_position-v1','1'),(metadata['templateId'],metadata['templateVersion']))
        self.assertEqual('UNVERIFIED_IMPORT_METADATA',metadata['lineageTrust'])
        lineage=list(workbook['_fts_lineage'].values)
        self.assertEqual(('2','1','3'),(lineage[1][0],lineage[1][2],lineage[1][4]))
        evidence=list(workbook['_fts_evidence'].values)
        chunks=[r for r in evidence[1:] if r[0]=='1' and r[2]=='3']
        source=json.loads(''.join(r[6] for r in sorted(chunks,key=lambda r:int(r[4]))))
        formula=next(c for c in source['cells'] if c['column']==13)
        self.assertEqual(('=1+999','3'),(formula['formula'],formula['cachedValue']))
        data=list(workbook['数据'].iter_rows())
        carrying_index=manifest('investment_position')['layout']['headerSignature'].index('carryingValue')
        self.assertEqual(('s','-10.10'),(data[1][carrying_index].data_type,data[1][carrying_index].value))
        self.assertFalse(any(c.data_type=='f' for s in workbook for row in s for c in row))
        workbook.close()

    def test_source_excel_errors_are_explicit_and_keep_required_optional_severity(self):
        from openpyxl import load_workbook
        from synthetic_workbooks import manifest
        workbook=Workbook()
        for i in range(5):
            if i: workbook.create_sheet(f'Supplement{i}')
        sheet=workbook.create_sheet('Synthetic detail')
        sheet.append(manifest('revenue_cost')['sourceLayouts'][0]['headerSignature'])
        sheet.append(['202512','Synthetic account','SOURCE-001','Synthetic company','6001',None,None,None,None,'UNKNOWN',None,None,None,None,None,'USD','USD','#DIV/0!','1.00','1','#N/A'])
        path=self.root/'synthetic.xlsx'
        workbook.save(path)
        out=self.root/'out'
        legacy.migrate(path,'revenue_cost',out,context())
        issues=[i for i in rows(out/'issues.jsonl') if i['code']=='SOURCE_CELL_ERROR']
        self.assertEqual({'originalAmount':'ERROR','mappedRelationship':'WARNING'},{i['field']:i['severity'] for i in issues})
        raw=next(r for r in rows(out/'evidence.jsonl') if r['sheetOrdinal']==6 and r['row']==2)
        self.assertEqual('#N/A',next(c['value'] for c in raw['cells'] if c['column']==21))
        self.assertIsNone(rows(out/'revenue_cost.jsonl')[0]['values']['mappedRelationship'])

    def test_source_snapshot_date_conflict_is_blocking_and_source_date_survives(self):
        path=make_investment(self.root/'synthetic.xlsx')
        config=context()
        config['defaults']['asOfDate']='2026-12-31'
        out=self.root/'out'
        legacy.migrate(path,'investment_detail',out,config)
        self.assertIn('AS_OF_DATE_CONFLICT',{i['code'] for i in rows(out/'issues.jsonl')})
        self.assertEqual('2025-12-31',rows(out/'investment_position.jsonl')[0]['values']['asOfDate'])

    def test_investee_cash_keeps_cny_and_non_cash_currency_cannot_use_generic_default(self):
        path=make_investment(self.root/'synthetic.xlsx')
        config=context()
        config['defaults']['currency']='USD'
        out=self.root/'out'
        result=legacy.migrate(path,'investment_detail',out,config)
        self.assertGreater(result['errors'],0)
        financial=rows(out/'investee_financial.jsonl')
        self.assertEqual(['CNY','CNY'],[r['values'].get('cashCurrency') for r in financial])
        self.assertEqual(['3','7.70'],[r['values']['cash'] for r in financial])
        self.assertNotIn('currency',financial[0]['values'])
        self.assertIsNone(financial[0]['values'].get('netAssetsCurrency'))
        missing={i['field'] for i in rows(out/'issues.jsonl') if i['code']=='REQUIRED_CONTEXT'}
        self.assertEqual({'netAssetsCurrency','revenueCurrency','netProfitCurrency'},missing)
        from openpyxl import load_workbook
        from synthetic_workbooks import manifest
        workbook=load_workbook(out/'investee_financial-v1.xlsx',read_only=True)
        self.assertEqual(manifest('investee_financial')['layout']['headerSignature'],list(next(workbook['数据'].values)))
        workbook.close()

    def test_metric_cash_currency_conflict_blocks_while_other_metric_currencies_remain_independent(self):
        path=make_investment(self.root/'synthetic.xlsx')
        config=context()
        config['defaults'].update(cashCurrency='USD',netAssetsCurrency='USD',revenueCurrency='EUR',netProfitCurrency='CNY')
        out=self.root/'out'
        result=legacy.migrate(path,'investment_detail',out,config)
        self.assertGreater(result['errors'],0)
        self.assertIn('cashCurrency',{i['field'] for i in rows(out/'issues.jsonl') if i['code']=='SOURCE_CONSTANT_CONFLICT'})
        values=rows(out/'investee_financial.jsonl')[0]['values']
        self.assertEqual(('CNY','USD','EUR','CNY'),tuple(values.get(k) for k in ['cashCurrency','netAssetsCurrency','revenueCurrency','netProfitCurrency']))

    def test_blank_metrics_do_not_require_non_cash_currencies_but_zero_does(self):
        path=make_investment(self.root/'synthetic.xlsx')
        def remove_non_cash(root,ns):
            row=root.find(".//s:row[@r='3']",ns)
            for address in ['N3','O3','P3','S3','T3']:
                row.remove(row.find(f"s:c[@r='{address}']",ns))
        rewrite_sheet_xml(path,1,remove_non_cash)
        out=self.root/'out'
        legacy.migrate(path,'investment_detail',out,context())
        currency_issues=[i for i in rows(out/'issues.jsonl') if i['code']=='REQUIRED_CONTEXT' and i['field'].endswith('Currency')]
        self.assertEqual(['netProfitCurrency'],[i['field'] for i in currency_issues])
        financial=rows(out/'investee_financial.jsonl')
        self.assertIsNone(financial[0]['values']['netProfit'])
        self.assertEqual('0',financial[1]['values']['netProfit'])

    def test_missing_multilevel_header_row_blocks_all_fund_facts(self):
        path=make_fund_overview(self.root/'synthetic.xlsx')
        def remove_header(root,ns):
            data=root.find('s:sheetData',ns)
            data.remove(data.find("s:row[@r='2']",ns))
        rewrite_sheet_xml(path,1,remove_header)
        out=self.root/'out'
        result=legacy.migrate(path,'fund_overview',out,context())
        self.assertEqual({},result['facts'])
        self.assertGreater(result['errors'],0)
        self.assertIn('MISSING_HEADER',{i['code'] for i in rows(out/'issues.jsonl')})
        self.assertTrue(any(r['row']==3 for r in rows(out/'evidence.jsonl')))

    def test_partial_header_at_end_of_sheet_is_still_blocking(self):
        path=make_fund_overview(self.root/'synthetic.xlsx')
        def keep_first_header(root,ns):
            data=root.find('s:sheetData',ns)
            for row in list(data):
                if row.attrib['r']!='1':data.remove(row)
        rewrite_sheet_xml(path,1,keep_first_header)
        out=self.root/'out'
        result=legacy.migrate(path,'fund_overview',out,context())
        self.assertGreater(result['errors'],0)
        self.assertIn('MISSING_HEADER',{i['code'] for i in rows(out/'issues.jsonl')})

    def test_round_with_amount_and_missing_identity_is_retained_and_blocked(self):
        from openpyxl import load_workbook
        path=make_external(self.root/'synthetic.xlsx')
        workbook=load_workbook(path)
        workbook.worksheets[6]['G2']=None
        workbook.worksheets[6]['J2']=None
        workbook.save(path)
        out=self.root/'out'
        result=legacy.migrate(path,'fund_external',out,context())
        self.assertEqual(2,result['facts'].get('fund_round',0))
        self.assertEqual(['10.10','20.20'],[r['values']['investmentCost'] for r in rows(out/'fund_round.jsonl')])
        self.assertIn('INCOMPLETE_ROUND_IDENTITY',{i['code'] for i in rows(out/'issues.jsonl')})
        self.assertEqual('INVALID',result['status'])

    def test_decimal_bounds_reject_before_expansion_without_rounding_or_truncation(self):
        from openpyxl import load_workbook
        cases=[('9'*38,'9'*38),('1E37','1'+'0'*37),('0.123456789012345678','0.123456789012345678'),
               ('9'*39,None),('1E38',None),('1E40000',None),('1E-19',None),('0.1234567890123456789',None),
               ('12345678901234567890.123456789012345678','12345678901234567890.123456789012345678'),
               ('123456789012345678901.123456789012345678',None)]
        for index,(value,expected) in enumerate(cases):
            with self.subTest(value=value):
                path=make_expense(self.root/f'synthetic-{index}.xlsx')
                workbook=load_workbook(path)
                workbook.active['E2']='660201\\Synthetic account'
                workbook.active['AB2']=value
                workbook.save(path)
                config=context();config['defaults']['amountCurrency']='CNY'
                out=self.root/f'out-{index}'
                result=legacy.migrate(path,'expense',out,config)
                self.assertEqual(expected,rows(out/'expense.jsonl')[0]['values']['amount'])
                self.assertEqual('INVALID' if expected is None else 'PROVISIONAL',result['status'])
                if expected is None:
                    self.assertIn('DECIMAL_LIMIT',{i['code'] for i in rows(out/'issues.jsonl')})
                converted=load_workbook(out/'expense-v1.xlsx',read_only=True)
                data=list(converted['数据'].values)
                amount_column=data[0].index('amount')
                self.assertEqual(expected,data[1][amount_column])
                converted.close()
                evidence=next(r for r in rows(out/'evidence.jsonl') if r['row']==2)
                self.assertEqual(value,next(c['value'] for c in evidence['cells'] if c['column']==28))

    def test_overlong_source_text_has_explicit_output_issue_and_full_evidence(self):
        from openpyxl import load_workbook
        path=make_expense(self.root/'synthetic.xlsx')
        original='完整文本'*9000
        def long_company_name(root,ns):
            root.find(".//s:c[@r='C2']/s:is/s:t",ns).text=original
        rewrite_sheet_xml(path,1,long_company_name)
        out=self.root/'out'
        result=legacy.migrate(path,'expense',out,context())
        self.assertEqual('INVALID',result['status'])
        self.assertIn('companyName',{i['field'] for i in rows(out/'issues.jsonl') if i['code']=='UNSUPPORTED_CELL_OUTPUT'})
        self.assertEqual(original,rows(out/'expense.jsonl')[0]['values']['companyName'])
        evidence=next(r for r in rows(out/'evidence.jsonl') if r['row']==2)
        self.assertEqual(original,next(c['value'] for c in evidence['cells'] if c['column']==3))
        converted=load_workbook(out/'expense-v1.xlsx',read_only=True)
        data=list(converted['数据'].values)
        self.assertIsNone(data[1][data[0].index('companyName')])
        chunks=[r for r in list(converted['_fts_evidence'].values)[1:] if r[0]=='1' and r[2]=='2']
        full=json.loads(''.join(r[6] for r in sorted(chunks,key=lambda r:int(r[4]))))
        self.assertEqual(original,next(c['value'] for c in full['cells'] if c['column']==3))
        converted.close()

if __name__=='__main__':unittest.main()
