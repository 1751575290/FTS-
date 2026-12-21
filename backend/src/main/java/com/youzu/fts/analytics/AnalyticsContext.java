package com.youzu.fts.analytics;

import com.youzu.fts.datasets.*;
import java.time.LocalDate;
import java.util.*;

final class AnalyticsContext {
    final UUID owner;
    final DataQuery query;
    final List<String> companies;
    final String dimension;
    final LocalDate asOfDate;
    final AggregateReader reader;
    final DatasetCatalog catalog;
    final AnalyticsRules rules;
    final Map<String,Map<String,Object>> sourceVersions=new LinkedHashMap<>(),ruleVersions=new LinkedHashMap<>();
    final Map<String,QueryScope.Selection> readScopes=new LinkedHashMap<>();
    final Map<String,Map<String,String>> missingCoverage=new LinkedHashMap<>();
    String baselineIssue;
    String companyCoverageNotice;
    private Map<AggregateReader.RevenueUnit,Set<String>> revenueMonths;
    Map<AggregateReader.RevenueUnit,Set<String>> revenueMonths() {
        if(revenueMonths==null)revenueMonths=reader.revenueMonths(owner,query);
        return revenueMonths;
    }
    boolean truncated;
    boolean dimensionAscending;
    boolean completeRanking;
    boolean projectCodes;
    List<AggregateReader.CompanyClassification> projectIncomeRules=List.of(),projectCostRules=List.of();
    AnalyticsContext(UUID owner,DataQuery query,List<String> companies,String dimension,LocalDate asOfDate,AggregateReader reader,DatasetCatalog catalog,AnalyticsRules rules) {
        this.owner=owner;this.query=query;this.companies=companies;this.dimension=dimension;this.asOfDate=asOfDate;this.reader=reader;this.catalog=catalog;this.rules=rules;
    }
    DataQuery data(String company,List<DataQuery.Filter> additional) {
        var filters=new ArrayList<>(query.filters());filters.addAll(additional);
        return new DataQuery(company==null?companies:List.of(company),query.periodFrom(),query.periodTo(),query.currency(),query.releaseId(),filters,List.of(),1,50,query.versionIds());
    }
    boolean filtersFit(String dataset) {
        var keys=new HashSet<String>();for(var field:catalog.dataset(dataset).fields()) keys.add(field.path("key").asText());
        if(dataset.equals("revenue_cost"))keys.addAll(List.of("projectGroup","projectCode"));
        return query.filters().stream().allMatch(f->f!=null && keys.contains(f.field()));
    }
    String dimensionFor(String dataset,String fallback) {
        if(projectCodes && dataset.equals("revenue_cost") && dimension.equals("projectName"))return "projectGroup";
        if(dataset.equals("revenue_cost") && dimension.equals("projectRegion")) return dimension;
        for(var field:catalog.dataset(dataset).fields()) if(field.path("key").asText().equals(dimension)) return dimension;
        return fallback;
    }
    AggregateReader.Result read(String dataset,String field,String dimension,DataQuery data) {
        return remember(reader.read(owner,dataset,data,field,dimension));
    }
    AggregateReader.Result classified(String dataset,String field,String dimension,List<AggregateReader.CompanyClassification> classifications) {
        var result=reader.readClassified(owner,dataset,data(null,List.of()),field,dimension,classifications,dimensionAscending,completeRanking?10000:200);
        if(this.dimension.equals("none"))result=new AggregateReader.Result(result.scope(),result.totals(),List.of(),List.of(),false);
        return remember(result);
    }
    private AggregateReader.Result remember(AggregateReader.Result result) {
        truncated|=result.truncated();readScopes.put(result.scope().dataset(),result.scope());
        for(var p:result.scope().partitions()) sourceVersions.put(p.get("versionId").toString(),p);
        return result;
    }
    void checkCoverage(MetricResult metric) {
        if(query.periodFrom()==null || query.periodTo()==null) return;
        for(String dataset:metric.datasets) {
            var scope=readScopes.get(dataset);
            if(scope==null || !catalog.dataset(dataset).manifest().path("partitionFields").toString().contains("\"period\"")) continue;
            for(String company:companies) {
                var requirements=rule(company,"monthly-requirements");
                if(!rules.textList(requirements,"requiredDatasets").contains(dataset)) continue;
                var present=new HashSet<String>();
                for(var p:scope.partitions()) if(company.equals(p.get("companyId")) && p.get("period")!=null) present.add(p.get("period").toString());
                var from=java.time.YearMonth.parse(query.periodFrom());var to=java.time.YearMonth.parse(query.periodTo());
                if(java.time.temporal.ChronoUnit.MONTHS.between(from,to)>1200) throw new com.youzu.fts.common.ApiException(400,"PERIOD_RANGE_LIMIT","统计期间最多为100年");
                for(var month=from;!month.isAfter(to);month=month.plusMonths(1)) if(!present.contains(month.toString())) {
                    var gap=Map.of("companyId",company,"dataset",dataset,"period",month.toString());
                    missingCoverage.put(company+"|"+dataset+"|"+month,gap);
                    String detail=company+"："+month+" 必需数据集 "+dataset+" 尚未维护，不能作为完整期间统计";
                    metric.reasons.add(detail);
                    if(dataset.equals("revenue_cost")) metric.coverageGaps.put(detail,month.toString());
                }
            }
        }
    }
    AnalyticsRules.Rule rule(String company,String key) {
        var rule=rules.find(company,key,query.releaseId());if(rule!=null) ruleVersions.put(rule.id().toString(),rule.reference());return rule;
    }
}
