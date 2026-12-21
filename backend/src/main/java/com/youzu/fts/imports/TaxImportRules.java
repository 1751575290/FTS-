package com.youzu.fts.imports;

import com.youzu.fts.datasets.DatasetCatalog.Definition;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Structural validation only, never tax-policy calculations. */
final class TaxImportRules {
    private static final Map<String,Set<String>> METRICS=Map.ofEntries(
        Map.entry("invoice",Set.of("quota","used","remaining","utilization")),
        Map.entry("payments",Set.of("inflow","outflow","accrued")),
        Map.entry("regions",Set.of("shanghai","domestic","overseas")),
        Map.entry("tax-types",Set.of("tax-0","tax-1","tax-2","tax-3","tax-4","tax-5")),
        Map.entry("research",Set.of("staffRatio","expenseRatio","researchExpense")),
        Map.entry("adjustments",Set.of("profit","adjustment","adjustedIncome","lossUsed","taxPayable")),
        Map.entry("advertising",Set.of("revenue","advertising","remaining","currentRatio","previousRatio","carryforward","adjustment")),
        Map.entry("entertainment",Set.of("expense","revenue","limit","adjustment")),
        Map.entry("loss",Set.of("lossByYear","available","expiring","profit")),
        Map.entry("risk-overview",Set.of("riskCount","completed","completion")),
        Map.entry("risk-details",Set.of("categoryCount")));
    static void validate(Definition definition,Map<String,Object> values,Set<String> seen,
                         List<ImportValidation.Issue> issues,String sheet,int row) {
        if(definition.id().equals("tax_observation")) {
            String report=String.valueOf(values.get("report")),metric=String.valueOf(values.get("metric"));
            if(!METRICS.getOrDefault(report,Set.of()).contains(metric))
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
