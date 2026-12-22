package com.youzu.fts.analytics;

import com.youzu.fts.datasets.*;
import java.math.BigDecimal;
import java.util.*;

/** Decimal composition and comparisons, with source queries tied to the displayed versions. */
final class ExpenseSections {
    static String key(AggregateReader.Group g) {return Objects.toString(g.dimension(),"\0")+"|"+g.currency()+"|"+g.unit();}
    static Map<String,Object> row(AggregateReader.Group g) {
        var row=new LinkedHashMap<String,Object>();row.put("dimension",g.dimension());row.put("currency",g.currency());row.put("unit",g.unit());
        boolean ready=g.missing()==0 && g.value()!=null && g.currency()!=null && g.unit()!=null;
        row.put("value",ready?MetricResult.decimal(g.value()):null);row.put("status",ready?"READY":"PENDING");row.put("count",g.count());return row;
    }
    static Map<String,Object> compare(AggregateReader.Group current,AggregateReader.Group prior) {
        var result=new LinkedHashMap<String,Object>();boolean ready=current!=null && prior!=null && current.missing()==0 && prior.missing()==0 && current.value()!=null && prior.value()!=null;
        result.put("status",ready?"READY":"NO_DATA");result.put("value",prior!=null && prior.missing()==0?MetricResult.decimal(prior.value()):null);
        var change=ready?current.value().subtract(prior.value()):null;result.put("change",MetricResult.decimal(change));
        result.put("changeRate",MetricResult.decimal(ready?FinancialMath.percent(change,prior.value().abs()):null));return result;
    }
    static List<Map<String,Object>> rows(List<AggregateReader.Group> current,List<AggregateReader.Group> year,List<AggregateReader.Group> month,List<AggregateReader.Group> totals,String order) {
        var values=new LinkedHashMap<String,AggregateReader.Group>();current.forEach(g->values.put(key(g),g));
        var y=new HashMap<String,AggregateReader.Group>();year.forEach(g->y.put(key(g),g));
        var m=new HashMap<String,AggregateReader.Group>();month.forEach(g->m.put(key(g),g));
        var result=new ArrayList<Map<String,Object>>();
        for(var g:current) {
            var item=row(g);item.put("comparisons",Map.of("previous-year",compare(g,y.get(key(g))),"previous-period",compare(g,m.get(key(g)))));
            var total=totals.stream().filter(t->Objects.equals(t.currency(),g.currency()) && Objects.equals(t.unit(),g.unit())).findFirst().orElse(null);
            item.put("share",MetricResult.decimal(total==null || total.missing()>0 || g.missing()>0?null:FinancialMath.percent(g.value(),total.value())));result.add(item);
        }
        // Prior-only groups remain visible; absence is not silently converted to zero.
        var old=new LinkedHashMap<String,AggregateReader.Group>();year.forEach(g->old.put(key(g),g));month.forEach(g->old.putIfAbsent(key(g),g));
        old.forEach((key,g)->{if(!values.containsKey(key)){var item=row(g);item.put("value",null);item.put("status","NO_DATA");item.put("count",0);item.put("comparisons",Map.of("previous-year",compare(null,y.get(key)),"previous-period",compare(null,m.get(key))));result.add(item);}});
        result.sort(rowOrder(order));return result;
    }
    private static Comparator<Map<String,Object>> rowOrder(String order) {
        Comparator<Map<String,Object>> byName=Comparator.comparing(r->Objects.toString(r.get("dimension"),""));
        Comparator<Map<String,Object>> sorter=byName;
        if(!order.equals("none"))sorter=Comparator.<Map<String,Object>,BigDecimal>comparing(r->r.get("value")==null?null:new BigDecimal(r.get("value").toString()),Comparator.nullsLast(order.equals("asc")?Comparator.<BigDecimal>naturalOrder():Comparator.<BigDecimal>reverseOrder())).thenComparing(byName);
        return sorter;
    }
    static List<Map<String,Object>> monthly(List<AggregateReader.MonthlyGroup> groups,String order) {
        return monthly(groups,order,Map.of());
    }
    static List<Map<String,Object>> monthly(List<AggregateReader.MonthlyGroup> groups,String order,
                                           Map<AggregateReader.MonthlyGroup,String> behaviors) {
        record Key(String period,String currency,String unit) {}
        var totals=new HashMap<Key,BigDecimal>();var invalid=new HashSet<Key>();var negative=new HashSet<Key>();
        for(var entry:groups) {
            var g=entry.group();var k=new Key(entry.period(),g.currency(),g.unit());
            if(g.value()!=null){totals.merge(k,g.value(),BigDecimal::add);if(g.value().signum()<0)negative.add(k);}
            if(g.missing()>0 || g.value()==null)invalid.add(k);
        }
        var result=new ArrayList<Map<String,Object>>();
        for(var entry:groups) {
            var g=entry.group();var k=new Key(entry.period(),g.currency(),g.unit());var item=row(g);item.put("period",entry.period());
            if (!behaviors.isEmpty()) item.put("costBehavior",behaviors.get(entry));
            var share=invalid.contains(k)?null:FinancialMath.percent(g.value(),totals.get(k));
            item.put("share",MetricResult.decimal(share));item.put("shareStatus",share==null?"UNDEFINED":negative.contains(k)?"SIGNED":"READY");result.add(item);
        }
        if(!order.equals("none")) {
            result.sort(Comparator.<Map<String,Object>,String>comparing(r->Objects.toString(r.get("period"),""))
                .thenComparing(r->Objects.toString(r.get("currency"),""))
                .thenComparing(r->Objects.toString(r.get("unit"),""))
                .thenComparing(rowOrder(order)));
        }
        return result;
    }
    static DataQuery fixed(DataQuery query,AggregateReader.Result result) {
        return new DataQuery(result.scope().companyIds(),query.periodFrom(),query.periodTo(),query.currency(),query.releaseId(),query.filters(),List.of(),1,50,result.scope().versionIds());
    }
}
