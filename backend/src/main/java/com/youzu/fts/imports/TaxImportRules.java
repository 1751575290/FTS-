package com.youzu.fts.imports;

import com.youzu.fts.datasets.DatasetCatalog.Definition;
import com.youzu.fts.datasets.TaxMetrics;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Structural validation only, never tax-policy calculations. */
final class TaxImportRules {
    static void validate(Definition definition,Map<String,Object> values,Set<String> seen,
                         List<ImportValidation.Issue> issues,String sheet,int row) {
        if(definition.id().equals("tax_observation")) {
            String report=String.valueOf(values.get("report")),metric=String.valueOf(values.get("metric"));
            if(TaxMetrics.kind(report,metric)==TaxMetrics.UNKNOWN)
                ImportValidation.issue(issues,"TAX_METRIC_MISMATCH",sheet,row,4,"metric","指标键",metric,
                    "指标不属于所选税务专题","按固定税务专题和指标键填写，不能静默归类");
        }
        if(definition.id().equals("tax_case") && ImportValidation.present(values.get("caseId"))) {
            String identity=List.of(String.valueOf(values.get("companyId")),String.valueOf(values.get("period")),String.valueOf(values.get("caseId"))).toString();
            if(!seen.add("tax-case|"+identity))
                ImportValidation.issue(issues,"DUPLICATE_TAX_CASE",sheet,row,3,"caseId","事项编号",String.valueOf(values.get("caseId")),
                    "同一公司和报告期间的事项编号重复","每个事项保留一条当月状态；处理记录保留在来源证据");
        }
    }
}
