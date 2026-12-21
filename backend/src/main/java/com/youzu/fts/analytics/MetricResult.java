package com.youzu.fts.analytics;

import com.youzu.fts.datasets.AggregateReader;
import java.math.BigDecimal;
import java.util.*;

final class MetricResult {
    record Key(String dimension,String currency,String unit) {}
    record Value(BigDecimal amount,long count,long missing) {}
    final String key,label,definition;
    final List<String> datasets;
    final boolean ratio;
    final Map<Key,Value> totals=new LinkedHashMap<>(),dimensions=new LinkedHashMap<>(),trend=new LinkedHashMap<>();
    final Set<String> reasons=new LinkedHashSet<>();
    Map<String,Object> comparison=new LinkedHashMap<>(Map.of("status","NOT_REQUESTED"));
    final Map<String,Map<String,Object>> comparisons=new LinkedHashMap<>();
    final Map<String,String> coverageGaps=new HashMap<>();
    String dimensionNotice;
    MetricResult prior;
    long periodShift;
    boolean periodDimension;
    boolean dimensionAscending;
    boolean comparisonTruncated;
    MetricResult(String key,String label,String definition,List<String> datasets,boolean ratio) {
        this.key=key;this.label=label;this.definition=definition;this.datasets=datasets;this.ratio=ratio;
    }
    void add(AggregateReader.Result result,int sign) {
        add(totals,result.totals(),sign);add(dimensions,result.dimensions(),sign);add(trend,result.trend(),sign);
    }
    void wholeScope() {
        dimensions.clear();trend.clear();
        // Use the derived totals, preserving missing-pair and zero-denominator states.
        totals.forEach((key,value)->dimensions.put(new Key("所选范围",key.currency(),key.unit()),value));
    }
    private static void add(Map<Key,Value> target,List<AggregateReader.Group> groups,int sign) {
        for(var group:groups) {
            var key=new Key(group.dimension(),group.currency(),group.unit());
            var value=new Value(group.value()==null?null:group.value().multiply(BigDecimal.valueOf(sign)),group.count(),group.missing());
            target.merge(key,value,(a,b)->new Value(add(a.amount(),b.amount()),a.count()+b.count(),a.missing()+b.missing()));
        }
    }
    private static BigDecimal add(BigDecimal a,BigDecimal b) { return a==null?b:b==null?a:a.add(b); }
    static MetricResult derive(String key,String label,String definition,MetricResult left,MetricResult right,boolean ratio) {
        var result=new MetricResult(key,label,definition,java.util.stream.Stream.concat(left.datasets.stream(),right.datasets.stream()).distinct().toList(),ratio);
        result.reasons.addAll(left.reasons);result.reasons.addAll(right.reasons);
        if(left.totals.isEmpty() || right.totals.isEmpty()) result.reasons.add("指标所需的分子或分母数据尚未齐备");
        derive(result.totals,left.totals,right.totals,ratio,true);derive(result.dimensions,left.dimensions,right.dimensions,ratio,false);derive(result.trend,left.trend,right.trend,ratio,true);
        return result;
    }
    private static void derive(Map<Key,Value> target,Map<Key,Value> left,Map<Key,Value> right,boolean ratio,boolean requirePair) {
        var keys=new LinkedHashSet<>(left.keySet());keys.addAll(right.keySet());
        for(var key:keys) {
            var a=left.get(key);var b=right.get(key);
            BigDecimal x=a==null?BigDecimal.ZERO:a.amount(),y=b==null?BigDecimal.ZERO:b.amount();
            boolean absent=requirePair && (a==null || b==null);
            target.put(key,new Value(absent?null:ratio?FinancialMath.percent(x,y):FinancialMath.difference(x,y),(a==null?0:a.count())+(b==null?0:b.count()),(a==null?0:a.missing())+(b==null?0:b.missing())+(absent?1:0)));
        }
    }
    void suppressDerivedCharts() {
        dimensions.replaceAll((k,v)->new Value(null,v.count(),v.missing()+1));
        trend.replaceAll((k,v)->new Value(null,v.count(),v.missing()+1));
    }
    void dimensionShare(MetricResult numerator,MetricResult denominator) {
        dimensions.clear();
        for(var entry:numerator.dimensions.entrySet()) {
            var key=entry.getKey();var a=entry.getValue();var b=denominator.totals.get(new Key(null,key.currency(),key.unit()));
            dimensions.put(key,new Value(b==null?null:FinancialMath.percent(a.amount(),b.amount()),a.count(),a.missing()+(b==null?1:b.missing())));
        }
    }
    String status() {
        if(!reasons.isEmpty() || totals.entrySet().stream().anyMatch(e->invalid(e.getKey(),e.getValue()))) return "PENDING";
        if(totals.isEmpty()) return "NO_DATA";
        if(totals.size()>1) return "MIXED_CURRENCY";
        return totals.values().iterator().next().amount()==null?"UNDEFINED":"READY";
    }
    private boolean invalid(Key key,Value value) { return value.missing()>0 || key.currency()==null || key.currency().isBlank() || key.unit()==null || key.unit().isBlank(); }
    private String groupStatus(Key key,Value value) { return groupStatus(key,value,false); }
    private String groupStatus(Key key,Value value,boolean monthly) {
        if(invalid(key,value)) return "PENDING";
        // A gap in another required month invalidates the range total, not a complete month.
        if(!reasons.isEmpty() && !(monthly && coverageGaps.keySet().containsAll(reasons)
                && !coverageGaps.containsValue(key.dimension()))) return "PENDING";
        return value.amount()==null?"UNDEFINED":"READY";
    }
    BigDecimal value() { return status().equals("READY")?totals.values().iterator().next().amount():null; }
    Map<String,Object> response() {
        var result=new LinkedHashMap<String,Object>();result.put("key",key);result.put("label",label);result.put("value",decimal(value()));
        Key only=totals.size()==1?totals.keySet().iterator().next():null;
        result.put("currency",only==null?null:only.currency());result.put("unit",ratio?"%":only==null?null:only.unit());
        result.put("status",status());result.put("definition",definition);result.put("sourceDatasets",datasets);
        if(dimensionNotice!=null) result.put("dimensionNotice",dimensionNotice);
        result.put("groups",rows(totals,false));result.put("reasons",List.copyOf(reasons));result.put("comparison",comparison);
        if(!comparisons.isEmpty()) result.put("comparisons",comparisons);
        return result;
    }
    List<Map<String,Object>> rows(Map<Key,Value> data,boolean withDimension) {
        var result=new ArrayList<Map<String,Object>>();
        Comparator<Map.Entry<Key,Value>> order=Comparator.comparing(e->String.valueOf(e.getKey().dimension())+e.getKey().currency()+e.getKey().unit());
        if(data==dimensions && !periodDimension && (key.equals("revenue") || key.equals("cost")))
            order=Comparator.<Map.Entry<Key,Value>,BigDecimal>comparing(e->e.getValue().amount(),Comparator.nullsLast(dimensionAscending?Comparator.<BigDecimal>naturalOrder():Comparator.<BigDecimal>reverseOrder())).thenComparing(order);
        data.entrySet().stream().sorted(order).forEach(entry->{
            var group=entry.getKey();var value=entry.getValue();var item=new LinkedHashMap<String,Object>();
            item.put("currency",group.currency());item.put("unit",ratio?"%":group.unit());boolean monthly=data==trend || (data==dimensions && periodDimension);
            String status=groupStatus(group,value,monthly);
            item.put("status",status);
            item.put("sourceUnit",group.unit());
            item.put("value",status.equals("READY")?decimal(value.amount()):null);
            if(withDimension) { item.put("metric",key);item.put("dimension",group.dimension()); }
            if(withDimension && (key.equals("revenue") || key.equals("cost") || key.equals("grossProfit"))) {
                var total=totals.get(new Key(null,group.currency(),group.unit()));
                boolean complete=status.equals("READY") && total!=null && groupStatus(group,total).equals("READY");
                BigDecimal share=complete
                    ?FinancialMath.percent(value.amount(),total.amount()):null;
                item.put("share",decimal(share));
                item.put("shareStatus",share!=null?"READY":complete && total.amount()!=null && total.amount().signum()==0?"UNDEFINED":"PENDING");
            }
            if(withDimension) item.put("comparison",rowComparison(group,value,data==trend));
            result.add(item);
        });return result;
    }
    private Map<String,Object> rowComparison(Key group,Value value,boolean series) {
        if(comparison.get("status").equals("NOT_REQUESTED")) return Map.of("status","NOT_REQUESTED");
        String priorDimension=group.dimension();
        if(priorDimension!=null && (series || periodDimension) && prior!=null)
            priorDimension=java.time.YearMonth.parse(priorDimension).minusMonths(periodShift).toString();
        var priorKey=new Key(priorDimension,group.currency(),group.unit());
        var old=prior==null?null:(series?prior.trend:prior.dimensions).get(priorKey);
        boolean ready=prior!=null && !comparisonTruncated && old!=null && groupStatus(group,value,series || periodDimension).equals("READY") && prior.groupStatus(priorKey,old,series || periodDimension).equals("READY");
        var result=new LinkedHashMap<String,Object>();
        result.put("status",ready?"READY":"PENDING");
        result.put("dimension",priorDimension);
        result.put("value",decimal(ready?old.amount():null));
        BigDecimal change=ready?value.amount().subtract(old.amount()):null;
        result.put("change",decimal(change));
        result.put("changeRate",decimal(ready?FinancialMath.percent(change,old.amount().abs()):null));
        return result;
    }
    static String decimal(BigDecimal value) { return value==null?null:value.toPlainString(); }
}
