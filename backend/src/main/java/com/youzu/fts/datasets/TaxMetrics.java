package com.youzu.fts.datasets;

import java.util.Map;

/** Source dimensions of the fixed tax observation template. No tax computation. */
public enum TaxMetrics {
    AMOUNT, PERCENT, ITEMS, UNKNOWN;

    private static final Map<String,Map<String,TaxMetrics>> REPORTS=Map.ofEntries(
        Map.entry("invoice",Map.of("quota",AMOUNT,"used",AMOUNT,"remaining",AMOUNT,"utilization",PERCENT)),
        Map.entry("payments",Map.of("inflow",AMOUNT,"outflow",AMOUNT,"accrued",AMOUNT)),
        Map.entry("regions",Map.of("shanghai",AMOUNT,"domestic",AMOUNT,"overseas",AMOUNT)),
        Map.entry("tax-types",Map.of("tax-0",AMOUNT,"tax-1",AMOUNT,"tax-2",AMOUNT,"tax-3",AMOUNT,
            "tax-4",AMOUNT,"tax-5",AMOUNT)),
        Map.entry("research",Map.of("staffRatio",PERCENT,"expenseRatio",PERCENT,"researchExpense",AMOUNT)),
        Map.entry("adjustments",Map.of("profit",AMOUNT,"adjustment",AMOUNT,"adjustedIncome",AMOUNT,
            "lossUsed",AMOUNT,"taxPayable",AMOUNT)),
        Map.entry("advertising",Map.of("revenue",AMOUNT,"advertising",AMOUNT,"remaining",AMOUNT,
            "currentRatio",PERCENT,"previousRatio",PERCENT,"carryforward",AMOUNT,"adjustment",AMOUNT)),
        Map.entry("entertainment",Map.of("expense",AMOUNT,"revenue",AMOUNT,"limit",AMOUNT,"adjustment",AMOUNT)),
        Map.entry("loss",Map.of("lossByYear",AMOUNT,"available",AMOUNT,"expiring",AMOUNT,"profit",AMOUNT)),
        Map.entry("risk-overview",Map.of("riskCount",ITEMS,"completed",ITEMS,"completion",PERCENT)),
        Map.entry("risk-details",Map.of("categoryCount",ITEMS)));

    public static TaxMetrics kind(String report,String metric) {
        if(report==null || metric==null) return UNKNOWN;
        return REPORTS.getOrDefault(report,Map.of()).getOrDefault(metric,UNKNOWN);
    }
}
