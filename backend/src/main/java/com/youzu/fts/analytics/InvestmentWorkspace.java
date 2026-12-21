package com.youzu.fts.analytics;

import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.datasets.*;
import com.youzu.fts.datasets.InvestmentReader.Holding;
import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;

@RestController
public class InvestmentWorkspace {
    private final AccessPolicy access;
    private final AggregateReader aggregates;
    private final InvestmentReader reader;

    public InvestmentWorkspace(AccessPolicy access, AggregateReader aggregates, InvestmentReader reader) {
        this.access=access;
        this.aggregates=aggregates;
        this.reader=reader;
    }
    public record Request(DataQuery scope,LocalDate asOfDate,String dataset) {}
    private record Unit(String currency,String unit) {}

    @PostMapping("/api/analytics/investment/workspace")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Map<String,Object> query(@RequestBody Request request) {
        access.requireModule("investment");
        var owner=access.currentUser().id();
        String dataset=Objects.requireNonNullElse(request.dataset(),"investment_position");
        DataQuery q=Objects.requireNonNullElseGet(request.scope(),DataQuery::empty);
        if(!Set.of("investment_position","fund_position","fund_project").contains(dataset) ||
           q.periodFrom()!=null || q.periodTo()!=null || q.revenueSource()!=null)
            throw new ApiException(400,"INVALID_INVESTMENT_SNAPSHOT","请选择投资快照数据集和截止日");
        var scope=aggregates.validate(owner,dataset,q);
        var cutoff=request.asOfDate()!=null?request.asOfDate():scope.partitions().stream()
            .map(p->LocalDate.parse(p.get("asOfDate").toString())).max(LocalDate::compareTo).orElse(null);
        var pinned=aggregates.snapshot(owner,dataset,q,cutoff==null?LocalDate.of(1,1,1):cutoff);
        var groups=reader.read(owner,dataset,pinned).stream().collect(Collectors.groupingBy(r->new Unit(r.currency(),r.unit())));
        var ordered=groups.entrySet().stream().sorted(Map.Entry.comparingByKey(
            Comparator.comparing(Unit::currency).thenComparing(Unit::unit))).map(e->InvestmentBreakdown.build(e.getValue())).toList();
        var result=new LinkedHashMap<String,Object>();
        result.put("asOfDate",cutoff);
        result.put("query",pinned);
        result.put("dataset",dataset);
        result.put("groups",ordered);
        return result;
    }
}
