package com.youzu.fts.analytics;

import com.youzu.fts.datasets.InvestmentReader.Holding;
import java.math.BigDecimal;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;
import static com.youzu.fts.analytics.MetricResult.decimal;
import static com.youzu.fts.analytics.FinancialMath.percent;

final class InvestmentBreakdown {
    private record Account(String name) {}
    private record Asset(String account,String category) {}
    private record Project(String company,String id) {}
    private record Amount<T>(T key,List<Holding> rows,BigDecimal amount) {}
    private static BigDecimal sum(List<Holding> rows,Function<Holding,BigDecimal> field) {
        return rows.stream().map(field).filter(Objects::nonNull).reduce(BigDecimal::add).orElse(null);
    }
    private static <T> List<Amount<T>> group(List<Holding> rows,Function<Holding,T> by,Function<Holding,BigDecimal> field) {
        return rows.stream().collect(Collectors.groupingBy(by)).entrySet().stream()
            .map(e->new Amount<>(e.getKey(),e.getValue(),sum(e.getValue(),field)))
            .sorted(Comparator.<Amount<T>,BigDecimal>comparing(Amount::amount,Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing(a->a.key().toString())).toList();
    }
    private static Map<String,Object> point(String label,String id,String account,BigDecimal amount,BigDecimal base) {
        var p=new LinkedHashMap<String,Object>();
        p.put("label",label);p.put("id",id);p.put("account",account);
        p.put("value",decimal(amount));p.put("share",decimal(percent(amount,base)));
        return p;
    }
    private static String name(Amount<Project> p) {
        return p.rows().stream().map(Holding::name).filter(Objects::nonNull).sorted().findFirst().orElse(p.key().id());
    }
    private static List<String> flags(List<Holding> rows,Function<Holding,String> field) {
        return rows.stream().map(field).filter(Objects::nonNull).filter(s->!s.isBlank()).distinct().sorted().toList();
    }
    static Map<String,Object> build(List<Holding> rows) {
        var board=new LinkedHashMap<String,Object>();
        var dates=flags(rows,Holding::date);
        boolean singleYear=dates.stream().map(s->s.substring(0,4)).distinct().count()==1;
        var total=sum(rows,Holding::amount);
        long missing=rows.stream().filter(r->r.amount()==null).count();
        var base=total!=null && total.signum()>0 && rows.stream().noneMatch(r->r.amount()!=null && r.amount().signum()<0)?total:null;
        board.put("dates",dates);board.put("currency",rows.getFirst().currency());board.put("unit",rows.getFirst().unit());
        board.put("count",rows.size());board.put("missing",missing);board.put("total",decimal(total));
        board.put("profit",singleYear?decimal(sum(rows,Holding::profit)):null);
        board.put("missingProfit",rows.stream().filter(r->r.profit()==null).count());
        board.put("loss",singleYear?decimal(sum(rows,Holding::loss)):null);
        board.put("missingLoss",rows.stream().filter(r->r.loss()==null).count());
        board.put("accumulated",decimal(sum(rows,Holding::accumulated)));
        board.put("missingCost",rows.stream().filter(r->r.cost()==null).count());
        board.put("cost",decimal(sum(rows,Holding::cost)));
        var accounts=group(rows,r->new Account(r.account()),Holding::amount);
        var assets=group(rows,r->new Asset(r.account(),r.asset()),Holding::amount);
        board.put("accounts",accounts.stream().map(a->point(a.key().name(),null,a.key().name(),a.amount(),base)).toList());
        var byAccount=assets.stream().collect(Collectors.groupingBy(a->new Account(a.key().account())));
        board.put("assets",accounts.stream().flatMap(a->byAccount.get(a.key()).stream())
            .map(a->point(a.key().category(),null,a.key().account(),a.amount(),base)).toList());

        var projects=new ArrayList<Map<String,Object>>();
        var running=BigDecimal.ZERO;
        for(var project:group(rows,r->new Project(r.company(),r.id()),Holding::amount)) {
            var members=project.rows();
            var p=point(name(project),project.key().id(),null,project.amount(),base);
            if(project.amount()!=null)running=running.add(project.amount());
            p.put("company",project.key().company());
            p.put("cumulative",project.amount()==null?null:decimal(percent(running,base)));
            p.put("missing",members.stream().filter(r->r.amount()==null).count());
            p.put("cost",decimal(sum(members,Holding::cost)));
            p.put("dpi",members.size()==1?decimal(members.getFirst().dpi()):null);
            p.put("profit",singleYear?decimal(sum(members,Holding::profit)):null);
            p.put("cashRisk",flags(members,Holding::cashRisk));
            p.put("revenueRisk",flags(members,Holding::revenueRisk));
            p.put("assetRisk",flags(members,Holding::assetRisk));
            projects.add(p);
        }
        board.put("projects",projects);
        var profits=singleYear?group(rows,r->new Account(r.account()),Holding::profit):List.<Amount<Account>>of();
        var profitBase=profits.stream().map(Amount::amount).filter(Objects::nonNull).map(BigDecimal::abs).reduce(BigDecimal.ZERO,BigDecimal::add);
        board.put("profits",profits.stream().map(a->{
            var p=point(a.key().name(),null,a.key().name(),a.amount(),profitBase);
            p.put("income",decimal(sum(a.rows(),Holding::income)));
            p.put("fair",decimal(sum(a.rows(),Holding::fair)));
            p.put("loss",decimal(sum(a.rows(),Holding::loss)));
            return p;
        }).toList());
        var losses=singleYear?group(rows,r->new Project(r.company(),r.id()),Holding::loss).stream()
            .filter(a->a.amount()!=null && a.amount().signum()!=0)
            .sorted(Comparator.<Amount<Project>,BigDecimal>comparing(a->a.amount().abs()).reversed()).toList():List.<Amount<Project>>of();
        var lossBase=losses.stream().map(a->a.amount().abs()).reduce(BigDecimal.ZERO,BigDecimal::add);
        board.put("losses",losses.stream().limit(10).map(a->{
            var p=point(name(a),a.key().id(),null,a.amount(),lossBase);
            p.put("company",a.key().company());
            p.put("share",decimal(percent(a.amount().abs(),lossBase)));
            return p;
        }).toList());
        return board;
    }
}
