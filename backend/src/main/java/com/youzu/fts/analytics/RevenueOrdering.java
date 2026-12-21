package com.youzu.fts.analytics;

import java.math.BigDecimal;
import java.util.*;

/** Ranks completed metric rows, then applies the same group selection to all metrics. */
final class RevenueOrdering {
    private record Key(String identity,String currency,String unit) {}
    record Result(List<Map<String,Object>> rows,boolean truncated) {}
    private static Key key(Map<String,Object> row) {
        return new Key((String)row.getOrDefault("dimensionKey",row.get("dimension")),(String)row.get("currency"),(String)row.get("sourceUnit"));
    }
    static Result apply(List<Map<String,Object>> rows,AnalyticsQuery query) {
        var groups=new LinkedHashMap<Key,Map<String,Object>>();
        for(var row:rows) {
            var candidate=new LinkedHashMap<>(row);candidate.put("value",null);candidate.put("status","PENDING");candidate.remove("comparison");
            groups.putIfAbsent(key(row),candidate);
            if(row.get("metric").equals(query.dimensionSortMetric()))groups.put(key(row),row);
        }
        var candidates=groups.values();
        boolean asc="asc".equals(query.dimensionOrder());
        Comparator<String> text=Comparator.nullsLast(Comparator.naturalOrder());
        Comparator<Map<String,Object>> tie=Comparator.comparing((Map<String,Object> r)->(String)r.getOrDefault("dimensionKey",r.get("dimension")),text)
            .thenComparing(r->(String)r.get("currency"),text).thenComparing(r->(String)r.get("sourceUnit"),text);
        Comparator<Map<String,Object>> order;
        if("none".equals(query.dimensionSort()) || "period".equals(query.dimension()) || "none".equals(query.dimension()))order=tie;
        else if("dimension".equals(query.dimensionSort()))order=Comparator.comparing((Map<String,Object> r)->(String)r.get("dimension"),Comparator.nullsLast(asc?Comparator.<String>naturalOrder():Comparator.<String>reverseOrder())).thenComparing(tie);
        else order=Comparator.comparing((Map<String,Object> r)->sortValue(r,query.dimensionSort()),Comparator.nullsLast(asc?Comparator.<BigDecimal>naturalOrder():Comparator.<BigDecimal>reverseOrder())).thenComparing(tie);
        var ordered=candidates.stream().sorted(order).toList();
        var positions=new LinkedHashMap<Key,Integer>();
        ordered.stream().limit(200).forEach(r->positions.putIfAbsent(key(r),positions.size()));
        return new Result(rows.stream().filter(r->positions.containsKey(key(r))).sorted(Comparator.comparingInt(r->positions.get(key(r)))).toList(),ordered.size()>200);
    }
    static Result chronological(List<Map<String,Object>> rows) {
        Comparator<String> text=Comparator.nullsLast(Comparator.naturalOrder());
        var keys=rows.stream().map(RevenueOrdering::key).distinct().sorted(Comparator.comparing(Key::identity,text).thenComparing(Key::currency,text).thenComparing(Key::unit,text)).toList();
        var positions=new LinkedHashMap<Key,Integer>();keys.stream().limit(200).forEach(k->positions.put(k,positions.size()));
        return new Result(rows.stream().filter(r->positions.containsKey(key(r))).sorted(Comparator.comparingInt(r->positions.get(key(r)))).toList(),keys.size()>200);
    }
    private static BigDecimal sortValue(Map<String,Object> row,String mode) {
        Object value=null;
        if("value".equals(mode)) {if("READY".equals(row.get("status")))value=row.get("value");}
        else if(row.get("comparison") instanceof Map<?,?> comparison && "READY".equals(comparison.get("status")))value=comparison.get(mode);
        return value instanceof String number?new BigDecimal(number):null;
    }
}
