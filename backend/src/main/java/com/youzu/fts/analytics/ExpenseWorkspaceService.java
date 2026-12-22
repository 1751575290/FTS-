package com.youzu.fts.analytics;

import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.datasets.*;
import java.time.YearMonth;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

@Service
public class ExpenseWorkspaceService {
    static final List<String> CATEGORIES=List.of("销售费用","研发费用","管理费用","财务费用");
    private static final Set<String> DIMENSIONS=Set.of("expenseAccountLevel2","expenseAccountLevel3","accountName","departmentName","counterpartyName","projectName","budgetItemName","specialName","costBehavior","accountLevel1","companyName");
    private final PayrollReader payroll;
    private final AccessPolicy access;private final AggregateReader reader;private final DatasetCatalog catalog;private final AnalyticsRules rules;private final RevenueAnalytics revenue;
    public ExpenseWorkspaceService(AccessPolicy access,AggregateReader reader,DatasetCatalog catalog,AnalyticsRules rules,RevenueAnalytics revenue,PayrollReader payroll) {this.payroll=payroll;this.access=access;this.reader=reader;this.catalog=catalog;this.rules=rules;this.revenue=revenue;}
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Map<String,Object> query(ExpenseQuery request) {
        access.requireModule("expense");
        boolean validDimension=DIMENSIONS.contains(request.dimension()) || ExpenseDepartments.LEVELS.containsKey(request.dimension());
        if(!Set.of("overview","composition","special","behavior").contains(request.view()) || !validDimension || !Set.of("none","asc","desc").contains(request.order()))throw new ApiException(400,"INVALID_EXPENSE_QUERY","费用分析页面、维度或排序无效");
        var owner=access.currentUser().id();var query=request.scope();var selection=reader.validate(owner,"expense",query);
        var categories=new DataQuery.Filter("accountLevel1","in",CATEGORIES);
        String cardMonth=null;
        if(query.periodFrom()==null && query.periodTo()==null && query.releaseId()==null && query.versionIds()==null) {
            boolean overview=request.view().equals("overview");
            var latest=reader.latestPeriod(owner,"expense",overview?filter(query,categories):query);
            if(latest!=null) {
                String year=latest.substring(0,4);
                query=periods(query,year+"-01",overview?year+"-12":latest);
                if(overview)cardMonth=latest;
            }
        }
        if((query.periodFrom()==null)!=(query.periodTo()==null))throw new ApiException(400,"INVALID_EXPENSE_PERIOD","请选择完整月份范围");
        if(query.periodFrom()!=null && java.time.temporal.ChronoUnit.MONTHS.between(YearMonth.parse(query.periodFrom()),YearMonth.parse(query.periodTo()))>119)throw new ApiException(400,"INVALID_EXPENSE_PERIOD","费用分析最多支持十年范围");
        query=new DataQuery(selection.companyIds(),query.periodFrom(),query.periodTo(),query.currency(),query.releaseId(),query.filters(),List.of(),1,50,query.versionIds());
        var expenseQuery=filter(query,categories);
        var metricScope=cardMonth==null?query:periods(query,cardMonth,cardMonth);
        if(request.view().equals("special"))metricScope=specialty(query,request.specialty());
        var cardQuery=filter(metricScope,categories);
        var metrics=new ArrayList<Map<String,Object>>();
        metrics.add(card("expense","期间费用合计",cardQuery));
        for(var category:CATEGORIES)metrics.add(card(category,category,filter(metricScope,new DataQuery.Filter("accountLevel1","eq",category))));
        if(!request.view().equals("composition"))rankShares(metrics);
        var ratio=rate(cardQuery);
        var rate=ratio.metric();
        compareRate(cardQuery,ratio);
        var trend=cardMonth==null || cardMonth.equals(query.periodFrom())?ratio:
                rate(periods(expenseQuery,query.periodFrom(),cardMonth));
        var rateSeries=trend.metric().rows(trend.metric().trend,true);
        var sections=new ArrayList<Map<String,Object>>();
        switch(request.view()) {
            case "overview"->sections.add(section("overview","月度费用构成与费用率",expenseQuery,"accountLevel1",request.order()));
            case "composition"->{for(var category:CATEGORIES)sections.add(section(category,category+"月度构成",filter(query,new DataQuery.Filter("accountLevel1","eq",category)),"expenseAccountLevel2",request.order()));}
            case "special"->sections.add(section("special",request.specialty()+"专项分析",metricScope,request.dimension(),request.order()));
            case "behavior"->{sections.add(section("behavior","固定、变动与未分类成本费用",query,"costBehavior",request.order()));sections.add(section("behavior-detail","成本费用科目分布",query,request.dimension(),request.order()));}
            default->throw new IllegalStateException();
        }
        var result=new LinkedHashMap<String,Object>();result.put("scope",query);result.put("metricScope",metricScope);result.put("metrics",metrics);result.put("rate",rate.response());result.put("rateSeries",rateSeries);result.put("sections",sections);
        if(ratio.denominatorQuery()!=null)result.put("denominatorQuery",ratio.denominatorQuery());
        if(ratio.notice()!=null)result.put("rateCoverageNotice",ratio.notice());
        if(trend!=ratio && trend.notice()!=null)result.put("trendCoverageNotice",trend.notice());
        if(request.view().equals("special") && "职工薪酬".equals(request.specialty()) && request.dimension().equals("companyName"))
            result.put("payroll",payroll.read(owner,metricScope,query.filters().isEmpty()));
        result.put("notes",List.of("期间费用只包含销售、研发、管理、财务费用；专项和成本性态使用全科目范围。","可控成本及异常/跨期规则待补充；缺失字段不填零。"));return result;
    }
    private AggregateReader.Result read(DataQuery q,String dimension) {return reader.readClassified(access.currentUser().id(),"expense",q,"amount",dimension,null,false,10000);}
    private static void rankShares(List<Map<String,Object>> metrics) {
        var total=metrics.getFirst();
        var categories=metrics.subList(1,metrics.size());
        var amount=total.get("value") instanceof String value?new BigDecimal(value):null;
        for(var category:categories) {
            var share=amount!=null && amount.signum()>0 && category.get("value") instanceof String value
                && Objects.equals(category.get("currency"),total.get("currency")) && Objects.equals(category.get("unit"),total.get("unit"))
                ?FinancialMath.percent(new BigDecimal(value),amount):null;
            category.put("share",MetricResult.decimal(share));
        }
        categories.sort(Comparator.comparing(c->c.get("share") instanceof String s?new BigDecimal(s):null,
                Comparator.nullsLast(Comparator.<BigDecimal>reverseOrder())));
    }
    private static final String COVERAGE_WARNING="公司或账簿覆盖不齐，按两月实际金额比较";
    private Map<String,Object> card(String id,String label,DataQuery q) {
        var current=read(q,null);var metric=new MetricResult(id,label,"所选范围内已生效费用金额，保留原表正负值。",List.of("expense"),false);metric.add(current,1);
        for(var mode:List.of("previous-year","previous-period")) {
            var priorQuery=previous(q,mode);var currentForCompare=q;
            if(mode.equals("previous-period") && priorQuery!=null){currentForCompare=periods(q,q.periodTo(),q.periodTo());priorQuery=periods(priorQuery,priorQuery.periodTo(),priorQuery.periodTo());}
            var comparison=new LinkedHashMap<String,Object>(Map.of("status","NO_DATA"));
            if(priorQuery!=null){var c=currentForCompare==q?current:read(currentForCompare,null);var p=read(priorQuery,null);
                boolean covered=ExpenseCoverage.comparable(currentForCompare,c.scope(),priorQuery,p.scope());
                if((covered || mode.equals("previous-period")) && c.totals().size()==1 && p.totals().size()==1 && Objects.equals(c.totals().getFirst().currency(),p.totals().getFirst().currency()) && Objects.equals(c.totals().getFirst().unit(),p.totals().getFirst().unit()))comparison.putAll(ExpenseSections.compare(c.totals().getFirst(),p.totals().getFirst()));
                if(mode.equals("previous-period") && "READY".equals(comparison.get("status"))) {
                    var owner=access.currentUser().id();
                    if(!covered || !reader.expenseSources(owner,currentForCompare,null).equals(reader.expenseSources(owner,priorQuery,null)))
                        comparison.put("reason",COVERAGE_WARNING);
                }
                if(mode.equals("previous-period") && p.totals().isEmpty())comparison.put("reason","缺少 "+priorQuery.periodTo()+" 基期数据");
                comparison.put("periodFrom",priorQuery.periodFrom());comparison.put("periodTo",priorQuery.periodTo());comparison.put("currentPeriodFrom",currentForCompare.periodFrom());comparison.put("currentPeriodTo",currentForCompare.periodTo());
            }
            metric.comparisons.put(mode,comparison);
        }
        var response=metric.response();
        response.put("sourceQuery",ExpenseSections.fixed(q,current));
        return response;
    }
    private record Ratio(MetricResult metric,DataQuery denominatorQuery,String notice) {}
    private void compareRate(DataQuery scope,Ratio selected) {
        for(String mode:List.of("previous-year","previous-period")) {
            var comparison=new LinkedHashMap<String,Object>();
            selected.metric().comparisons.put(mode,comparison);
            comparison.put("status","NO_DATA");
            var current=mode.equals("previous-period") && !Objects.equals(scope.periodFrom(),scope.periodTo())
                    ?periods(scope,scope.periodTo(),scope.periodTo()):scope;
            var base=previous(current,mode);
            if(base==null) {
                comparison.put("reason","无可比期间");
                continue;
            }
            comparison.put("currentPeriodFrom",current.periodFrom());
            comparison.put("currentPeriodTo",current.periodTo());
            comparison.put("periodFrom",base.periodFrom());
            comparison.put("periodTo",base.periodTo());
            var now=current==scope?selected:rate(current);
            if(now.metric().value()==null) {
                comparison.put("reason",rateUnavailable(now,"本期"));
                continue;
            }
            var prior=rate(base);
            if(prior.metric().value()==null) {
                comparison.put("reason",rateUnavailable(prior,"基期"));
                continue;
            }
            if(!now.metric().totals.keySet().equals(prior.metric().totals.keySet())) {
                comparison.put("reason","币种或单位不一致");
                continue;
            }
            comparison.put("status","READY");
            comparison.put("change",MetricResult.decimal(now.metric().value().subtract(prior.metric().value())));
            if(now.notice()!=null || prior.notice()!=null)comparison.put("reason","数据覆盖不完整，按各期实际合计计算");
        }
    }
    private static String rateUnavailable(Ratio ratio,String period) {
        return period+("UNDEFINED".equals(ratio.metric().status())?"营业收入为零":"费用率不可用");
    }
    private Ratio rate(DataQuery q) {
        var versions=new LinkedHashSet<UUID>();
        var classifications=new LinkedHashSet<UUID>();
        String notice=null;
        var sharedFilters=q.filters().stream().filter(f->Set.of("ledger","amountCurrency","unit").contains(f.field())).toList();
        var numerator=new MetricResult("expense","期间费用", "四项期间费用",List.of("expense"),false);var source=read(q,"period");numerator.add(source,1);
        var denominator=new MetricResult("revenue","营业收入","同公司同期间收入",List.of("revenue_cost"),false);
        if(q.versionIds()!=null){denominator.reasons.add("单数据集历史版本未指定可比收入版本，费用率暂不计算");}
        else if(!access.currentUser().modules().contains("revenue")){denominator.reasons.add("缺少收入模块权限，费用率暂不计算");}
        else {
            var owner=access.currentUser().id();
            var common=new DataQuery(q.companyIds(),q.periodFrom(),q.periodTo(),q.currency(),q.releaseId(),sharedFilters,List.of(),1,50);
            var incomeScope=reader.validate(owner,"revenue_cost",common);
            var expensePartitions=ExpenseCoverage.relevant(q,source.scope());
            var incomePartitions=ExpenseCoverage.relevant(common,incomeScope);
            var incomeCompanies=new HashSet<String>();
            var expenseCompanies=new HashSet<String>();
            boolean gap=!ExpenseCoverage.complete(q,source.scope());
            for(String company:q.companyIds()) {
                var expenseLedgers=expensePartitions.stream().filter(p->company.equals(p.get("companyId"))).map(p->p.get("ledger")).distinct().toList();
                var incomeLedgers=incomePartitions.stream().filter(p->company.equals(p.get("companyId"))).map(p->p.get("ledger")).distinct().toList();
                var ledgers=expenseLedgers.isEmpty()?incomeLedgers:expenseLedgers;
                for(var ledger:ledgers) {
                    var ledgerFilter=new DataQuery.Filter("ledger","eq",ledger);
                    var expenses=read(filter(new DataQuery(List.of(company),q.periodFrom(),q.periodTo(),q.currency(),q.releaseId(),q.filters(),List.of(),1,50),ledgerFilter),"period");
                    if(!expenses.totals().isEmpty())expenseCompanies.add(company);
                    if(!incomeLedgers.contains(ledger)){gap=true;continue;}
                    var incomeQuery=filter(new DataQuery(List.of(company),q.periodFrom(),q.periodTo(),q.currency(),q.releaseId(),sharedFilters,List.of(),1,50),ledgerFilter);
                    var context=new AnalyticsContext(owner,incomeQuery,List.of(company),"period",null,reader,catalog,rules);
                    var part=revenue.calculate(context,false).getFirst();
                    if(!part.totals.isEmpty())incomeCompanies.add(company);
                    var months=new HashSet<MetricResult.Key>();
                    for(var m:expenses.trend())months.add(new MetricResult.Key(m.dimension(),m.currency(),m.unit()));
                    if(!months.equals(part.trend.keySet()) || !ExpenseCoverage.complete(incomeQuery,incomeScope))gap=true;
                    if(q.periodFrom()!=null && part.trend.keySet().stream().map(MetricResult.Key::dimension).distinct().count()
                            < java.time.temporal.ChronoUnit.MONTHS.between(YearMonth.parse(q.periodFrom()),YearMonth.parse(q.periodTo()))+1)gap=true;
                    var income=context.readScopes.get("revenue_cost");
                    if(income!=null) {
                        for(var p:ExpenseCoverage.relevant(incomeQuery,income))versions.add((UUID)p.get("versionId"));
                        for(var r:context.ruleVersions.values())
                            if("revenue-classification".equals(r.get("ruleKey")))classifications.add((UUID)r.get("versionId"));
                    }
                    merge(denominator,part);
                }
            }
            if(denominator.totals.isEmpty())denominator.reasons.add("所选范围缺少营业收入，费用率无法计算");
            if(gap || !expenseCompanies.equals(incomeCompanies))
                notice="费用率按实际合计计算。已选 "+q.companyIds().size()+" 家，费用覆盖 "+expenseCompanies.size()+" 家，营业收入覆盖 "+incomeCompanies.size()+" 家，部分公司、账簿或月份数据未齐。";
        }
        var metric=MetricResult.derive("expenseRatio","费用率","四项期间费用÷同公司同期间营业收入；费用专属筛选不改变分母。",numerator,denominator,true);
        if(!metric.status().equals("READY"))return new Ratio(metric,null,null);
        var sourceQuery=new DataQuery(q.companyIds(),q.periodFrom(),q.periodTo(),q.currency(),q.releaseId(),
                sharedFilters,List.of(),1,50,List.copyOf(versions),new DataQuery.RevenueSource("revenue",List.copyOf(classifications)));
        return new Ratio(metric,sourceQuery,notice);
    }
    private Map<String,Object> section(String id,String title,DataQuery q,String dimension,String order) {
        var current=read(q,dimension);var yq=previous(q,"previous-year");var mq=previous(q,"previous-period");
        var year=yq==null?null:read(yq,dimension);var month=mq==null?null:read(mq,dimension);
        var rows=ExpenseSections.rows(current.dimensions(),year==null?List.of():year.dimensions(),month==null?List.of():month.dimensions(),current.totals(),order);
        for(String mode:List.of("previous-year","previous-period")) {
            var prior=mode.equals("previous-year")?year:month;var priorQuery=mode.equals("previous-year")?yq:mq;
            if(prior==null)continue;
            boolean covered=ExpenseCoverage.comparable(q,current.scope(),priorQuery,prior.scope());
            boolean monthly=mode.equals("previous-period") && Objects.equals(q.periodFrom(),q.periodTo());
            if(covered && !monthly)continue;
            var owner=access.currentUser().id();
            var a=covered?reader.expenseSources(owner,q,dimension):Map.of();
            var b=covered?reader.expenseSources(owner,priorQuery,dimension):Map.of();
            for(var row:rows) {
                @SuppressWarnings("unchecked") var comparisons=(Map<String,Map<String,Object>>)row.get("comparisons");
                var comparison=comparisons.get(mode);
                if(monthly) {
                    var bucket=new AggregateReader.ExpenseBucket((String)row.get("dimension"),(String)row.get("currency"),(String)row.get("unit"));
                    if("READY".equals(comparison.get("status")) && (!covered || !Objects.equals(a.get(bucket),b.get(bucket))))
                        comparison.put("reason",COVERAGE_WARNING);
                    continue;
                }
                comparison.put("status","PENDING");comparison.put("change",null);comparison.put("changeRate",null);
                comparison.put("reason","公司、账簿或月份覆盖不完整；保留基期已记录金额供核对");
            }
        }
        var result=new LinkedHashMap<String,Object>();result.put("id",id);result.put("title",title);result.put("dimension",dimension);result.put("query",ExpenseSections.fixed(q,current));
        result.put("rows",rows);result.put("totals",current.totals().stream().map(ExpenseSections::row).toList());result.put("monthly",ExpenseSections.monthly(reader.expenseMonthly(access.currentUser().id(),ExpenseSections.fixed(q,current),dimension),order));
        result.put("sourceVersions",current.scope().partitions());result.put("truncated",current.truncated());
        if ("behavior".equals(id)) {
            var scope = ExpenseSections.fixed(q,current);
            var paired = new ArrayList<AggregateReader.MonthlyGroup>();
            var behaviors = new IdentityHashMap<AggregateReader.MonthlyGroup,String>();
            for (var name : List.of("固定成本","变动成本")) {
                var selected = filter(scope,new DataQuery.Filter("costBehavior","eq",name));
                for (var group : reader.expenseMonthly(access.currentUser().id(),selected,"expenseAccountLevel2")) {
                    paired.add(group);
                    behaviors.put(group,name);
                }
            }
            result.put("pairedMonthly",ExpenseSections.monthly(paired,order,behaviors));
        }
        var comparisons=new LinkedHashMap<String,DataQuery>();if(year!=null)comparisons.put("previous-year",ExpenseSections.fixed(yq,year));if(month!=null)comparisons.put("previous-period",ExpenseSections.fixed(mq,month));result.put("comparisonQueries",comparisons);return result;
    }
    private static void merge(MetricResult total,MetricResult part) {
        total.reasons.addAll(part.reasons);
        mergeValues(total.totals,part.totals);mergeValues(total.dimensions,part.dimensions);mergeValues(total.trend,part.trend);
    }
    private static void mergeValues(Map<MetricResult.Key,MetricResult.Value> target,Map<MetricResult.Key,MetricResult.Value> source) {
        source.forEach((key,value)->target.merge(key,value,(a,b)->new MetricResult.Value(a.amount()==null?b.amount():b.amount()==null?a.amount():a.amount().add(b.amount()),a.count()+b.count(),a.missing()+b.missing())));
    }
    static DataQuery filter(DataQuery q,DataQuery.Filter f) {var filters=new ArrayList<>(q.filters());filters.add(f);return new DataQuery(q.companyIds(),q.periodFrom(),q.periodTo(),q.currency(),q.releaseId(),filters,List.of(),1,50,q.versionIds());}
    static DataQuery periods(DataQuery q,String from,String to){return new DataQuery(q.companyIds(),from,to,q.currency(),q.releaseId(),q.filters(),List.of(),1,50,q.versionIds());}
    static DataQuery previous(DataQuery q,String mode){if(q.periodFrom()==null || q.periodTo()==null || q.versionIds()!=null || q.releaseId()!=null)return null;int shift=mode.equals("previous-year")?12:1;return periods(q,YearMonth.parse(q.periodFrom()).minusMonths(shift).toString(),YearMonth.parse(q.periodTo()).minusMonths(shift).toString());}
    static DataQuery specialty(DataQuery q,String specialty) {
        if(specialty.equals("全部专项"))return q;
        if(specialty.equals("AI工具费用"))return filter(q,new DataQuery.Filter("budgetItemName","eq","项目组AI工具"));
        if(specialty.equals("游戏项目摊销"))return filter(filter(q,new DataQuery.Filter("expenseAccountLevel2","eq","无形资产摊销费")),new DataQuery.Filter("expenseAccountLevel3","eq",specialty));
        if(specialty.equals("折旧摊销"))return filter(q,new DataQuery.Filter("expenseAccountLevel2","in",List.of("固定资产折旧费","无形资产摊销费","使用权资产折旧")));
        if(!Set.of("职工薪酬","外包服务费","中介服务费","业务招待费","差旅费","交通费","办公费","物业租赁费","固定资产折旧费","无形资产摊销费","使用权资产折旧").contains(specialty))throw new ApiException(400,"INVALID_EXPENSE_SPECIALTY","不支持的费用专项");
        return filter(q,new DataQuery.Filter("expenseAccountLevel2","eq",specialty));
    }
}
