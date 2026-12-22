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
        if(query.dimensionOrder()!=null && (!module.equals("revenue") || !Set.of("asc","desc").contains(query.dimensionOrder())))
            throw new ApiException(400,"INVALID_DIMENSION_ORDER","金额排序仅支持收入成本分析的升序或降序");
        access.requireModule(module);
        if(query.periodMode()!=null && (!module.equals("revenue") || !Set.of("latest-year","selected").contains(query.periodMode())))
            throw new ApiException(400,"INVALID_PERIOD_MODE","不支持的默认期间模式");
        var selected=query.metricIds()==null || query.metricIds().isEmpty()?METRICS.get(module):query.metricIds();
        if(query.dimensionSort()!=null && (!module.equals("revenue") || !Set.of("none","value","change","changeRate","dimension").contains(query.dimensionSort()) || query.dimensionSortMetric()==null || !selected.contains(query.dimensionSortMetric())))
            throw new ApiException(400,"INVALID_DIMENSION_SORT","排序字段或排序指标无效");
        if(query.dimensionSort()==null && query.dimensionSortMetric()!=null)throw new ApiException(400,"INVALID_DIMENSION_SORT","排序指标需同时指定排序字段");
        if(selected.size()>12 || selected.stream().anyMatch(m->m==null || !METRICS.get(module).contains(m))) throw new ApiException(400,"INVALID_METRIC","不支持的指标");
        if(query.versionIds()!=null && ((module.equals("expense") && selected.contains("expenseRatio")) || (module.equals("investment") && selected.stream().map(m->m.equals("fundCarryingValue")?"fund":m.equals("investmentPnl")?"pnl":"position").distinct().count()>1)))
            throw new ApiException(400,"MULTI_DATASET_FIXED_SCOPE","固定源版本仅支持单数据集分析；跨数据集指标请使用发布快照");
        String comparison=query.comparison()==null?"none":query.comparison();
        if(!Set.of("none","previous-period","previous-year").contains(comparison)) throw new ApiException(400,"INVALID_COMPARISON","不支持的比较方式");
        String primary=switch(module) {
            case "revenue"->"revenue_cost";case "expense"->"expense";
            default->selected.stream().allMatch("fundCarryingValue"::equals)?"fund_position":selected.stream().allMatch("investmentPnl"::equals)?"investment_pnl":"investment_position";
        };
        var selection=reader.validate(access.currentUser().id(),primary,query.data());
        String latestMonth=null;
        if("latest-year".equals(query.periodMode()) && query.periodFrom()==null && query.periodTo()==null && query.releaseId()==null && query.versionIds()==null) {
            latestMonth=reader.latestPeriod(access.currentUser().id(),primary,query.data());
            if(latestMonth!=null) query=query.withPeriods(YearMonth.parse(latestMonth).withMonth(1).toString(),latestMonth);
        }
        if(module.equals("revenue") && comparison.equals("previous-period") && !singleMonth(query)) comparison="previous-year";
        String dimension=query.dimension()==null?switch(module) { case "revenue"->"projectName";case "expense"->"departmentName";default->primary.equals("investment_pnl")?"accountName":primary.equals("fund_position")?"fundName":"category"; }:query.dimension();
        if(!(module.equals("revenue") && Set.of("projectRegion","none").contains(dimension)) && Set.of("decimal","integer").contains(catalog.dataset(primary).field(dimension).path("type").asText())) throw new ApiException(400,"INVALID_DIMENSION","请选择非数值维度");
        LocalDate asOf=asOf(query);
        if(query.expandedProjects()!=null && (!module.equals("revenue") || !dimension.equals("projectName") || query.expandedProjects().size()>20 || query.expandedProjects().stream().anyMatch(code->code==null || code.isBlank() || code.length()>5) || new HashSet<>(query.expandedProjects()).size()!=query.expandedProjects().size()))
            throw new ApiException(400,"INVALID_PROJECT_EXPANSION","项目展开仅支持合并地区维度下最多20个不同项目编码");
        var context=new AnalyticsContext(access.currentUser().id(),query.data(),selection.companyIds(),dimension,asOf,reader,catalog,rules);
        context.dimensionAscending="asc".equals(query.dimensionOrder());
        context.projectCodes=module.equals("revenue");
        context.completeRanking=query.dimensionSort()!=null;
        var metrics=calculate(module,context,new LinkedHashSet<>(selected));
        metrics.forEach(metric->{metric.periodDimension=dimension.equals("period");metric.dimensionAscending=context.dimensionAscending;});
        var cardQuery=latestMonth==null?query:query.withPeriods(latestMonth,latestMonth);
        var cardContext=latestMonth==null?context:new AnalyticsContext(context.owner,cardQuery.data(),context.companies,dimension,asOf(cardQuery),reader,catalog,rules);
        cardContext.projectCodes=context.projectCodes;
        var cardMetrics=latestMonth==null?metrics:calculate(module,cardContext,new LinkedHashSet<>(selected));
        AnalyticsContext previous=null;
        var cardSources=new LinkedHashMap<String,Object>();
        String companyCoverageNotice=null;
        if(module.equals("revenue")) {
            // An unbounded pinned query still reports why its comparisons are unavailable.
            boolean unboundedPin=cardQuery.versionIds()!=null && cardQuery.periodFrom()==null && cardQuery.periodTo()==null;
            var modes=singleMonth(cardQuery)||unboundedPin?List.of("previous-year","previous-period"):List.of("previous-year");
            for(var mode:modes) {
                var baseline=compare(module,cardQuery,cardContext,cardMetrics,mode,new LinkedHashSet<>(selected),latestMonth==null && mode.equals(comparison));
                var provenance=new LinkedHashMap<String,Object>();
                provenance.put("sourceVersions",baseline==null?List.of():List.copyOf(baseline.sourceVersions.values()));
                provenance.put("ruleVersions",baseline==null?List.of():List.copyOf(baseline.ruleVersions.values()));
                if(baseline!=null) {
                    if(mode.equals("previous-period"))companyCoverageNotice=baseline.companyCoverageNotice;
                    provenance.put("scope",Map.of("periodFrom",baseline.query.periodFrom(),"periodTo",baseline.query.periodTo()));
                    provenance.put("currentScope",Map.of("periodFrom",cardContext.query.periodFrom(),"periodTo",cardContext.query.periodTo()));
                    provenance.put("currentSourceVersions",List.copyOf(cardContext.sourceVersions.values()));
                    provenance.put("currentRuleVersions",List.copyOf(cardContext.ruleVersions.values()));
                }
                cardSources.put(mode,provenance);
                if(mode.equals(comparison)) {
                    previous=latestMonth==null?baseline:compare(module,query,context,metrics,mode,new LinkedHashSet<>(selected),true);
                }
            }
        } else {
            previous=compare(module,query,context,metrics,comparison,new LinkedHashSet<>(selected),true);
        }
        var result=new LinkedHashMap<String,Object>();var scope=new LinkedHashMap<String,Object>();
        scope.put("companyIds",context.companies);scope.put("periodFrom",query.periodFrom());scope.put("periodTo",query.periodTo());scope.put("asOfDate",asOf==null?null:asOf.toString());scope.put("releaseId",query.releaseId());scope.put("dimension",dimension);
        result.put("scope",scope);result.put("version",fingerprint(context));
        if(companyCoverageNotice!=null)result.put("companyCoverageNotice",companyCoverageNotice);
        var reasons=metrics.stream().flatMap(m->m.reasons.stream()).distinct().toList();
        String readiness=metrics.stream().allMatch(m->m.status().equals("READY"))?"READY":metrics.stream().allMatch(m->m.status().equals("NO_DATA"))?"NO_DATA":"PENDING";
        result.put("readiness",Map.of("status",readiness,"reasons",reasons,"groupsTruncated",context.truncated,"missingCoverage",List.copyOf(context.missingCoverage.values())));
        result.put("metrics",cardMetrics.stream().map(MetricResult::response).toList());
        if(module.equals("revenue")) {
            result.put("cardComparisonSources",cardSources);
            if(dimension.equals("period") && selected.containsAll(METRICS.get("revenue")))
                result.put("cardProjects",revenue.cardProjects(cardContext,cardMetrics));
            var metricScope=new LinkedHashMap<String,Object>(scope);
            metricScope.put("periodFrom",cardQuery.periodFrom());metricScope.put("periodTo",cardQuery.periodTo());
            metricScope.put("asOfDate",cardContext.asOfDate==null?null:cardContext.asOfDate.toString());
            result.put("metricScope",metricScope);result.put("metricVersion",fingerprint(cardContext));
            result.put("metricSourceVersions",List.copyOf(cardContext.sourceVersions.values()));
            result.put("metricRuleVersions",List.copyOf(cardContext.ruleVersions.values()));
        }
        var series=metrics.stream().flatMap(m->m.rows(m.trend,true).stream()).toList();
        boolean seriesTruncated=false;
        if(module.equals("revenue") && query.dimensionSort()!=null) {
            var orderedSeries=RevenueOrdering.chronological(series);series=orderedSeries.rows();seriesTruncated=orderedSeries.truncated();
        }
        result.put("series",series);
        var table=metrics.stream().flatMap(m->m.rows(m.dimensions,true).stream()).toList();
        if(module.equals("revenue") && Set.of("projectName","projectRegion").contains(dimension))
            RevenueDimensions.describe(table,dimension.equals("projectName"),reader.projectLabels(context.owner,query.data(),dimension.equals("projectName")));
        boolean displayTruncated=false;
        if(module.equals("revenue") && query.dimensionSort()!=null) {
            var ordered=RevenueOrdering.apply(table,query);table=ordered.rows();displayTruncated=ordered.truncated()||seriesTruncated;
            result.put("readiness",Map.of("status",readiness,"reasons",reasons,"groupsTruncated",context.truncated||displayTruncated,"missingCoverage",List.copyOf(context.missingCoverage.values())));
        }
        if(module.equals("revenue") && dimension.equals("projectName") && !table.isEmpty()) {
            var counts=reader.projectChildCounts(context.owner,query.data(),context.projectIncomeRules,context.projectCostRules);
            for(var row:table) {
                var key=new AggregateReader.ProjectKey((String)row.get("projectGroup"),(String)row.get("currency"),(String)row.get("sourceUnit"));
                var count=counts.get(key);
                row.put("projectChildCount",count==null?0:count.forMetric((String)row.get("metric")));
            }
        }
        result.put("breakdowns",table);result.put("table",table);
        if(module.equals("revenue") && Set.of("projectName","projectRegion").contains(dimension)) {
            var profit=metrics.stream().filter(metric->metric.key.equals("grossProfit")).findFirst();
            boolean complete=!context.truncated && !displayTruncated && profit.isPresent() && Set.of("READY","MIXED_CURRENCY").contains(profit.get().status());
            result.put("lossProjectsStatus",complete?"READY":"PENDING");
            result.put("lossProjects",complete?table.stream().filter(row->row.get("metric").equals("grossProfit") && row.get("value")!=null && new BigDecimal((String)row.get("value")).signum()<0).toList():List.of());
        }
        result.put("sourceVersions",List.copyOf(context.sourceVersions.values()));result.put("ruleVersions",List.copyOf(context.ruleVersions.values()));
        if(module.equals("revenue") && previous!=null && previous.baselineIssue!=null)result.put("comparisonNotice",previous.baselineIssue);
        result.put("comparisonSourceVersions",previous==null?List.of():List.copyOf(previous.sourceVersions.values()));
        result.put("comparisonRuleVersions",previous==null?List.of():List.copyOf(previous.ruleVersions.values()));
        if(previous!=null) result.put("comparisonScope",Map.of("periodFrom",previous.query.periodFrom(),"periodTo",previous.query.periodTo()));
        if(query.expandedProjects()!=null && !query.expandedProjects().isEmpty()) {
            var childFilters=new ArrayList<>(query.data().filters());
            childFilters.add(new DataQuery.Filter("projectGroup","in",query.expandedProjects()));
            var childQuery=new AnalyticsQuery(query.companyIds(),query.periodFrom(),query.periodTo(),query.currency(),query.releaseId(),childFilters,query.sort(),query.page(),query.pageSize(),selected,"projectRegion",comparison,query.asOfDate(),query.versionIds(),query.dimensionOrder(),"selected",query.dimensionSort(),query.dimensionSortMetric(),null);
            var children=query(module,childQuery);
            if(children.get("companyCoverageNotice") instanceof String notice && !notice.equals(companyCoverageNotice)) {
                var prefix=companyCoverageNotice==null?"":companyCoverageNotice+"。";
                result.put("companyCoverageNotice",prefix+"展开项目（"+String.join("、",query.expandedProjects())+"）"+notice);
            }
            @SuppressWarnings("unchecked") var childRows=(List<Map<String,Object>>)children.get("table");
            // Child contribution shares keep the complete parent query denominator.
            for(var row:childRows) {
                var metric=metrics.stream().filter(m->m.key.equals(row.get("metric"))).findFirst().orElseThrow();
                var total=metric.totals.get(new MetricResult.Key(null,(String)row.get("currency"),(String)row.get("sourceUnit")));
                if(!metric.ratio && total!=null && row.get("value")!=null && metric.reasons.isEmpty() && total.missing()==0) {
                    var share=FinancialMath.percent(new BigDecimal((String)row.get("value")),total.amount());
                    row.put("share",MetricResult.decimal(share));row.put("shareStatus",share==null?"UNDEFINED":"READY");
                } else {row.remove("share");row.remove("shareStatus");}
            }
            result.put("projectChildren",childRows);
            result.put("projectChildrenTruncated",((Map<?,?>)children.get("readiness")).get("groupsTruncated"));
        }
        return result;
    }
    private List<MetricResult> calculate(String module,AnalyticsContext context,Set<String> selected) {
        List<MetricResult> results;
        if(module.equals("revenue")) results=revenue.calculate(context,true);
        else if(module.equals("investment")) results=investment.calculate(context,selected);
        else {
            var expense=new MetricResult("expense","费用总额","当前授权筛选范围内的费用金额；不自动归并到营业成本。",List.of("expense"),false);
            expense.add(context.read("expense","amount",context.dimension,context.data(null,List.of())),1);
            if(!selected.contains("expenseRatio")) { context.checkCoverage(expense);return List.of(expense); }
            var denominator=new MetricResult("revenue","营业收入","已确认收入分母。",List.of("revenue_cost"),false);
            var accounts=Set.of("accountCode","accountName","accountLevel1");
            if(context.query.filters().stream().anyMatch(filter->accounts.contains(filter.field())))
                denominator.reasons.add("费用科目筛选无法映射到营业收入，请移除科目筛选后查看费用率");
            else if(access.currentUser().modules().contains("revenue")) {
                denominator=revenue.calculate(context,false).getFirst();
                if(!ExpenseCoverage.hasIncomePartitions(context))
                    denominator.reasons.add("部分费用公司、账簿或月份缺少对应收入数据，费用率暂不计算");
            }
            else denominator.reasons.add("缺少收入模块权限，费用率分母不可读取");
            var rate=MetricResult.derive("expenseRatio","费用率","费用总额÷相同公司、期间、币种及可映射筛选范围的已确认营业收入×100%。",expense,denominator,true);
            if(accounts.contains(context.dimension)) {
                rate.dimensions.clear();
                rate.dimensionNotice="费用科目与收入科目没有对应关系，仅展示综合费用率和期间趋势。";
            } else if(context.dimensionFor("revenue_cost",null)==null) rate.dimensionShare(expense,denominator);
            if(context.truncated) rate.suppressDerivedCharts();
            results=List.of(expense,rate);
        }
        var visible=results.stream().filter(m->selected.contains(m.key)).toList();
        if(module.equals("revenue") && context.dimension.equals("none"))visible.forEach(MetricResult::wholeScope);
        visible.forEach(context::checkCoverage);
        return visible;
    }
    private static boolean singleMonth(AnalyticsQuery query) { return query.periodFrom()!=null && query.periodFrom().equals(query.periodTo()); }
    private AnalyticsContext compare(String module,AnalyticsQuery query,AnalyticsContext current,List<MetricResult> metrics,String mode,Set<String> selected,boolean chartComparison) {
        if(mode.equals("none")) return null;
        if(query.releaseId()!=null || query.versionIds()!=null || query.periodFrom()==null || query.periodTo()==null) {
            metrics.forEach(m->{
                Map<String,Object> pending=Map.of("status","PENDING","reason",query.releaseId()!=null || query.versionIds()!=null?"固定版本比较需指定可比版本范围":"比较需指定完整期间");
                if(module.equals("revenue")) m.comparisons.put(mode,pending);
                if(chartComparison) m.comparison=pending;
            });return null;
        }
        YearMonth from=YearMonth.parse(query.periodFrom()),to=YearMonth.parse(query.periodTo());
        long shift=mode.equals("previous-year")?12:module.equals("revenue")?1:ChronoUnit.MONTHS.between(from,to)+1;
        var previousData=new DataQuery(current.companies,from.minusMonths(shift).toString(),to.minusMonths(shift).toString(),query.currency(),null,query.filters(),List.of(),1,50);
        var previous=new AnalyticsContext(current.owner,previousData,current.companies,current.dimension,current.asOfDate==null?null:current.asOfDate.minusMonths(shift),reader,catalog,rules);
        previous.dimensionAscending=current.dimensionAscending;
        previous.projectCodes=current.projectCodes;
        previous.completeRanking=current.completeRanking;
        var prior=calculate(module,previous,selected);
        if(module.equals("revenue")) {
            if(mode.equals("previous-period") && singleMonth(query))
                previous.companyCoverageNotice=RevenueBaseline.companyDifference(current,previous);
            if(previous.companyCoverageNotice==null)previous.baselineIssue=RevenueBaseline.issue(current,previous);
        }
        for(var metric:metrics) {
            var old=prior.stream().filter(m->m.key.equals(metric.key)).findFirst().orElseThrow();
            var comparison=comparisonValue(metric,old,previous);
            if(module.equals("revenue")) {
                var cardValue=new LinkedHashMap<>(comparison);
                cardValue.put("currentValue",MetricResult.decimal(metric.value()));
                cardValue.put("currentPeriodFrom",current.query.periodFrom());cardValue.put("currentPeriodTo",current.query.periodTo());
                cardValue.put("currentVersion",fingerprint(current));
                metric.comparisons.put(mode,cardValue);
            }
            if(chartComparison) metric.comparison=comparison;
            if(module.equals("revenue") && chartComparison) {
                metric.prior=previous.baselineIssue==null?old:null;
                metric.periodShift=shift;metric.periodDimension=current.dimension.equals("period");
                metric.comparisonTruncated=current.truncated || previous.truncated;
            }
        }
        return previous;
    }
    private Map<String,Object> comparisonValue(MetricResult metric,MetricResult old,AnalyticsContext previous) {
        var value=new LinkedHashMap<String,Object>();
        boolean compatible=previous.baselineIssue==null && metric.value()!=null && old.value()!=null && metric.totals.keySet().equals(old.totals.keySet());
        value.put("status",compatible?"READY":"PENDING");value.put("value",MetricResult.decimal(compatible?old.value():null));
        BigDecimal change=compatible?metric.value().subtract(old.value()):null;
        value.put("change",MetricResult.decimal(change));value.put("changeRate",MetricResult.decimal(compatible?FinancialMath.percent(change,old.value().abs()):null));
        value.put("periodFrom",previous.query.periodFrom());value.put("periodTo",previous.query.periodTo());value.put("version",fingerprint(previous));
        if(!compatible) {
            String period=previous.query.periodFrom().equals(previous.query.periodTo())?previous.query.periodFrom():previous.query.periodFrom()+"～"+previous.query.periodTo();
            value.put("reason",previous.baselineIssue!=null?previous.baselineIssue:previous.sourceVersions.isEmpty()?"缺少 "+period+" 基期数据":"本期或基期数据、单位或规则尚不可比");
        }
        return value;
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
