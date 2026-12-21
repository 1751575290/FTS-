package com.youzu.fts.analytics;

import com.youzu.fts.datasets.DataQuery;
import com.youzu.fts.datasets.AggregateReader.CompanyClassification;
import java.util.*;
import org.springframework.stereotype.Component;

@Component
public class RevenueAnalytics {
    Map<String,Object> cardProjects(AnalyticsContext cards, List<MetricResult> metrics) {
        var income=metrics.stream().filter(m->m.key.equals("revenue")).findFirst().orElseThrow();
        if(!income.status().equals("READY")) return Map.of("status",income.status(),"rows",List.of());
        var projects=new AnalyticsContext(cards.owner,cards.query,cards.companies,"projectName",
                cards.asOfDate,cards.reader,cards.catalog,cards.rules);
        projects.projectCodes=cards.projectCodes;
        var results=calculate(projects,true);
        if(projects.truncated) return Map.of("status","TRUNCATED","rows",List.of());
        var revenue=results.get(0);
        var cost=results.get(1);
        var profit=results.get(2);
        var rows=revenue.rows(revenue.dimensions,true).stream().limit(5).toList();
        for(var row:rows) {
            var key=new MetricResult.Key((String)row.get("dimension"),(String)row.get("currency"),(String)row.get("sourceUnit"));
            boolean present=cost.dimensions.containsKey(key);
            var value=profit.dimensions.get(key);
            row.put("costPresent",present);
            row.put("profit",present && profit.status().equals("READY") && value!=null && value.missing()==0
                    ?MetricResult.decimal(value.amount()):null);
        }
        // Match cost and profit by the raw group code before replacing it with the display name.
        RevenueDimensions.describe(rows,true,cards.reader.projectLabels(cards.owner,cards.query,true));
        return Map.of("status","READY","rows",rows,"count",revenue.dimensions.size());
    }

    List<MetricResult> calculate(AnalyticsContext context,boolean includeCost) {
        var revenue=new MetricResult("revenue","营业收入","按各公司已确认收入分类和金额方向汇总；不包含未分类行。",List.of("revenue_cost"),false);
        var cost=new MetricResult("cost","营业成本","仅采用已确认 revenue_cost 成本来源，避免与费用数据重复。",List.of("revenue_cost"),false);
        var revenueSelections=new ArrayList<CompanyClassification>();var costSelections=new ArrayList<CompanyClassification>();
        if(!context.filtersFit("revenue_cost")) {
            revenue.reasons.add("当前筛选字段不能映射到收入分母，需调整到共同统计范围");cost.reasons.addAll(revenue.reasons);
        } else for(String company:classificationCompanies(context,includeCost)) {
            var rule=context.rule(company,"revenue-classification");
            var revenues=context.rules.textList(rule,"revenueCategories");var costs=context.rules.textList(rule,"costCategories");
            if(rule==null || !rule.active() || !context.rules.configurationIssues("revenue-classification",rule.configuration()).isEmpty()) {
                revenue.reasons.add(company+"：收入/成本分类或金额方向尚未确认");cost.reasons.add(company+"：收入/成本分类或金额方向尚未确认");continue;
            }
            var known=new ArrayList<>(revenues);known.addAll(costs);
            String classificationField=context.rules.revenueClassificationField(rule.configuration());
            if(context.reader.unclassified(context.owner,"revenue_cost",context.data(null,List.of(new DataQuery.Filter("companyId","eq",company))),classificationField,known)>0) {
                revenue.reasons.add(company+"：存在尚未映射的收入/成本分类");cost.reasons.add(company+"：存在尚未映射的收入/成本分类");
            }
            revenueSelections.add(new CompanyClassification(company,classificationField,revenues,context.rules.sign(rule,"revenueSign")));
            if(includeCost) {
                var source=context.rule(company,"cost-source");
                if(source==null || !source.active() || !source.configuration().path("dataset").asText().equals("revenue_cost")) cost.reasons.add(company+"：成本来源尚未确认");
                costSelections.add(new CompanyClassification(company,classificationField,costs,context.rules.sign(rule,"costSign")));
            }
        }
        if(context.filtersFit("revenue_cost")) {
            String dimension=context.dimensionFor("revenue_cost",null);
            if("projectGroup".equals(dimension)) {
                context.projectIncomeRules=revenueSelections;
                context.projectCostRules=costSelections;
            }
            revenue.add(context.classified("revenue_cost","amount",dimension,revenueSelections),1);
            if(includeCost) cost.add(context.classified("revenue_cost","amount",dimension,costSelections),1);
        }
        if(!includeCost) return List.of(revenue);
        var profit=MetricResult.derive("grossProfit","毛利","营业收入减营业成本；两者须处于相同币种和单位。",revenue,cost,false);
        if(Set.of("projectName","projectRegion").contains(context.dimension)) {
            // A missing project cost is unknown. Keep cost-only rows as unallocated losses.
            profit.dimensions.replaceAll((key,value)->revenue.dimensions.containsKey(key) && !cost.dimensions.containsKey(key)
                    ?new MetricResult.Value(null,value.count(),value.missing()+1):value);
        }
        var margin=MetricResult.derive("grossMargin","毛利率","毛利÷营业收入×100%；营业收入为零时未定义。",profit,revenue,true);
        if(context.truncated) { profit.suppressDerivedCharts();margin.suppressDerivedCharts(); }
        return List.of(revenue,cost,profit,margin);
    }

    private List<String> classificationCompanies(AnalyticsContext context,boolean includeCost) {
        // An expense ratio must retain the numerator's company scope even when income is absent.
        if(!includeCost) return context.companies;
        return context.reader.validate(context.owner,"revenue_cost",context.query).partitionCompanies();
    }
}
