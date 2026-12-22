package com.youzu.fts.analytics;

import com.youzu.fts.datasets.*;
import java.time.YearMonth;
import java.util.*;

final class ExpenseCoverage {
    private record Partition(Object company,Object ledger,Object period) {
        Partition(Map<String,Object> row) { this(row.get("companyId"),row.get("ledger"),row.get("period")); }
    }
    static boolean hasIncomePartitions(AnalyticsContext context) {
        var income=context.readScopes.get("revenue_cost");
        if(income==null)return false;
        var available=relevant(context.query,income).stream().map(Partition::new).collect(java.util.stream.Collectors.toSet());
        return relevant(context.query,context.readScopes.get("expense")).stream().map(Partition::new).allMatch(available::contains);
    }
    static List<Map<String,Object>> relevant(DataQuery q,QueryScope.Selection scope) {
        return scope.partitions().stream().filter(p->q.filters().stream().filter(f->f.field().equals("ledger")).allMatch(f->
            f.operator().equals("eq")?Objects.equals(f.value(),p.get("ledger")):!f.operator().equals("in") || ((Collection<?>)f.value()).contains(p.get("ledger")))).toList();
    }
    static boolean complete(DataQuery q,QueryScope.Selection scope) {
        if(q.periodFrom()==null || q.periodTo()==null)return false;
        var partitions=relevant(q,scope);
        for(String company:q.companyIds()) {
            var ledgers=partitions.stream().filter(p->company.equals(p.get("companyId"))).map(p->p.get("ledger")).distinct().toList();
            if(ledgers.isEmpty())return false;
            for(var ledger:ledgers)for(var month=YearMonth.parse(q.periodFrom());!month.isAfter(YearMonth.parse(q.periodTo()));month=month.plusMonths(1)) {
                String period=month.toString();
                if(partitions.stream().noneMatch(p->company.equals(p.get("companyId")) && Objects.equals(ledger,p.get("ledger")) && period.equals(p.get("period"))))return false;
            }
        }
        return true;
    }
    static boolean comparable(DataQuery current,QueryScope.Selection a,DataQuery previous,QueryScope.Selection b) {
        if(!complete(current,a) || !complete(previous,b))return false;
        var keysA=relevant(current,a).stream().map(p->List.of(p.get("companyId"),p.get("ledger"))).collect(java.util.stream.Collectors.toSet());
        var keysB=relevant(previous,b).stream().map(p->List.of(p.get("companyId"),p.get("ledger"))).collect(java.util.stream.Collectors.toSet());
        return keysA.equals(keysB);
    }
}
