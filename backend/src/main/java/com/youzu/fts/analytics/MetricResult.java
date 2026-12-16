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
    MetricResult(String key,String label,String definition,List<String> datasets,boolean ratio) {
        this.key=key;this.label=label;this.definition=definition;this.datasets=datasets;this.ratio=ratio;
    }
    void add(AggregateReader.Result result,int sign) {
        add(totals,result.totals(),sign);add(dimensions,result.dimensions(),sign);add(trend,result.trend(),sign);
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
    private String groupStatus(Key key,Value value) {
        if(!reasons.isEmpty() || invalid(key,value)) return "PENDING";
        return value.amount()==null?"UNDEFINED":"READY";
    }
    BigDecimal value() { return status().equals("READY")?totals.values().iterator().next().amount():null; }
    Map<String,Object> response() {
        var result=new LinkedHashMap<String,Object>();result.put("key",key);result.put("label",label);result.put("value",decimal(value()));
        Key only=totals.size()==1?totals.keySet().iterator().next():null;
        result.put("currency",only==null?null:only.currency());result.put("unit",ratio?"%":only==null?null:only.unit());
        result.put("status",status());result.put("definition",definition);result.put("sourceDatasets",datasets);
        result.put("groups",rows(totals,false));result.put("reasons",List.copyOf(reasons));result.put("comparison",comparison);
        return result;
    }
    List<Map<String,Object>> rows(Map<Key,Value> data,boolean withDimension) {
        var result=new ArrayList<Map<String,Object>>();
        data.entrySet().stream().sorted(Comparator.comparing(e->String.valueOf(e.getKey().dimension())+e.getKey().currency()+e.getKey().unit())).forEach(entry->{
            var group=entry.getKey();var value=entry.getValue();var item=new LinkedHashMap<String,Object>();
            item.put("currency",group.currency());item.put("unit",ratio?"%":group.unit());item.put("status",groupStatus(group,value));
            item.put("sourceUnit",group.unit());
            item.put("value",groupStatus(group,value).equals("READY")?decimal(value.amount()):null);
            if(withDimension) { item.put("metric",key);item.put("dimension",group.dimension()); }
            result.add(item);
        });return result;
    }
    static String decimal(BigDecimal value) { return value==null?null:value.toPlainString(); }
}
