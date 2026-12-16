package com.youzu.fts.analytics;

import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.datasets.*;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AnalyticsService {
    private static final Map<String,List<String>> METRICS=Map.of(
        "revenue",List.of("revenue","cost","grossProfit","grossMargin"),
        "expense",List.of("expense","expenseRatio"),
        "investment",List.of("carryingValue","fundCarryingValue","investmentPnl","topConcentration"));
    private final AccessPolicy access;
    private final DatasetCatalog catalog;
    private final AggregateReader reader;
    private final AnalyticsRules rules;
    private final RevenueAnalytics revenue;
    private final InvestmentAnalytics investment;
    public AnalyticsService(AccessPolicy access,DatasetCatalog catalog,AggregateReader reader,AnalyticsRules rules,RevenueAnalytics revenue,InvestmentAnalytics investment) {
        this.access=access;this.catalog=catalog;this.reader=reader;this.rules=rules;this.revenue=revenue;this.investment=investment;
    }
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Map<String,Object> query(String module,AnalyticsQuery query) {
        if(!METRICS.containsKey(module)) throw new ApiException(404,"ANALYTICS_NOT_FOUND","分析模块不存在");
        access.requireModule(module);
        var selected=query.metricIds()==null || query.metricIds().isEmpty()?METRICS.get(module):query.metricIds();
        if(selected.size()>12 || selected.stream().anyMatch(m->m==null || !METRICS.get(module).contains(m))) throw new ApiException(400,"INVALID_METRIC","不支持的指标");
        String comparison=query.comparison()==null?"none":query.comparison();
        if(!Set.of("none","previous-period","previous-year").contains(comparison)) throw new ApiException(400,"INVALID_COMPARISON","不支持的比较方式");
        String primary=switch(module) {
            case "revenue"->"revenue_cost";case "expense"->"expense";
            default->selected.stream().allMatch("fundCarryingValue"::equals)?"fund_position":selected.stream().allMatch("investmentPnl"::equals)?"investment_pnl":"investment_position";
        };
        var selection=reader.validate(access.currentUser().id(),primary,query.data());
        String dimension=query.dimension()==null?switch(module) { case "revenue"->"projectName";case "expense"->"departmentName";default->primary.equals("investment_pnl")?"accountName":primary.equals("fund_position")?"fundName":"category"; }:query.dimension();
        if(Set.of("decimal","integer").contains(catalog.dataset(primary).field(dimension).path("type").asText())) throw new ApiException(400,"INVALID_DIMENSION","请选择非数值维度");
        LocalDate asOf=asOf(query);
        var context=new AnalyticsContext(access.currentUser().id(),query.data(),selection.companyIds(),dimension,asOf,reader,catalog,rules);
        var metrics=calculate(module,context,new LinkedHashSet<>(selected));
        compare(module,query,context,metrics,comparison,new LinkedHashSet<>(selected));
        var result=new LinkedHashMap<String,Object>();var scope=new LinkedHashMap<String,Object>();
        scope.put("companyIds",context.companies);scope.put("periodFrom",query.periodFrom());scope.put("periodTo",query.periodTo());scope.put("asOfDate",asOf==null?null:asOf.toString());scope.put("releaseId",query.releaseId());scope.put("dimension",dimension);
        result.put("scope",scope);result.put("version",fingerprint(context));
        var reasons=metrics.stream().flatMap(m->m.reasons.stream()).distinct().toList();
        String readiness=metrics.stream().allMatch(m->m.status().equals("READY"))?"READY":metrics.stream().allMatch(m->m.status().equals("NO_DATA"))?"NO_DATA":"PENDING";
        result.put("readiness",Map.of("status",readiness,"reasons",reasons,"groupsTruncated",context.truncated,"missingCoverage",List.copyOf(context.missingCoverage.values())));
        result.put("metrics",metrics.stream().map(MetricResult::response).toList());
        result.put("series",metrics.stream().flatMap(m->m.rows(m.trend,true).stream()).toList());
        var table=metrics.stream().flatMap(m->m.rows(m.dimensions,true).stream()).toList();result.put("breakdowns",table);result.put("table",table);
        result.put("sourceVersions",List.copyOf(context.sourceVersions.values()));result.put("ruleVersions",List.copyOf(context.ruleVersions.values()));
        return result;
    }
    private List<MetricResult> calculate(String module,AnalyticsContext context,Set<String> selected) {
        List<MetricResult> results;
        if(module.equals("revenue")) results=revenue.calculate(context,true);
        else if(module.equals("investment")) results=investment.calculate(context,selected);
        else {
            var expense=new MetricResult("expense","费用总额","当前授权筛选范围内的费用金额；不自动归并到营业成本。",List.of("expense"),false);
            expense.add(context.read("expense","amount",context.dimension,context.data(null,List.of())),1);
            var denominator=new MetricResult("revenue","营业收入","已确认收入分母。",List.of("revenue_cost"),false);
            if(access.currentUser().modules().contains("revenue")) denominator=revenue.calculate(context,false).getFirst();
            else denominator.reasons.add("缺少收入模块权限，费用率分母不可读取");
            var rate=MetricResult.derive("expenseRatio","费用率","费用总额÷相同公司、期间、币种及可映射筛选范围的已确认营业收入×100%。",expense,denominator,true);
            if(context.dimensionFor("revenue_cost",null)==null) rate.dimensionShare(expense,denominator);
            if(context.truncated) rate.suppressDerivedCharts();
            results=List.of(expense,rate);
        }
        var visible=results.stream().filter(m->selected.contains(m.key)).toList();
        visible.forEach(context::checkCoverage);
        return visible;
    }
    private void compare(String module,AnalyticsQuery query,AnalyticsContext current,List<MetricResult> metrics,String mode,Set<String> selected) {
        if(mode.equals("none")) return;
        if(query.releaseId()!=null || query.periodFrom()==null || query.periodTo()==null) {
            metrics.forEach(m->m.comparison=Map.of("status","PENDING","reason",query.releaseId()!=null?"历史比较需指定可比发布版本":"比较需指定完整期间"));return;
        }
        YearMonth from=YearMonth.parse(query.periodFrom()),to=YearMonth.parse(query.periodTo());
        long shift=mode.equals("previous-year")?12:ChronoUnit.MONTHS.between(from,to)+1;
        var previousData=new DataQuery(current.companies,from.minusMonths(shift).toString(),to.minusMonths(shift).toString(),query.currency(),null,query.filters(),List.of(),1,50);
        var previous=new AnalyticsContext(current.owner,previousData,current.companies,current.dimension,current.asOfDate==null?null:current.asOfDate.minusMonths(shift),reader,catalog,rules);
        var prior=calculate(module,previous,selected);
        for(var metric:metrics) {
            var old=prior.stream().filter(m->m.key.equals(metric.key)).findFirst().orElseThrow();var value=new LinkedHashMap<String,Object>();
            boolean compatible=metric.value()!=null && old.value()!=null && metric.totals.keySet().equals(old.totals.keySet());
            value.put("status",compatible?"READY":"PENDING");value.put("value",MetricResult.decimal(compatible?old.value():null));
            BigDecimal change=compatible?metric.value().subtract(old.value()):null;
            value.put("change",MetricResult.decimal(change));value.put("changeRate",MetricResult.decimal(compatible?FinancialMath.percent(change,old.value().abs()):null));
            value.put("periodFrom",previousData.periodFrom());value.put("periodTo",previousData.periodTo());value.put("version",fingerprint(previous));
            metric.comparison=value;
        }
        // Comparison provenance has a separate fingerprint and is returned separately from current data versions.
    }
    private LocalDate asOf(AnalyticsQuery query) {
        try { return query.asOfDate()!=null?LocalDate.parse(query.asOfDate()):query.periodTo()==null?null:YearMonth.parse(query.periodTo()).atEndOfMonth(); }
        catch(java.time.DateTimeException error) { throw new ApiException(400,"INVALID_AS_OF_DATE","快照日期格式无效"); }
    }
    private String fingerprint(AnalyticsContext context) {
        String identity=context.sourceVersions.keySet().stream().sorted().toList()+"|"+context.ruleVersions.keySet().stream().sorted().toList();
        try { return HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(identity.getBytes(StandardCharsets.UTF_8))); }
        catch(java.security.NoSuchAlgorithmException error) { throw new IllegalStateException(error); }
    }
}
