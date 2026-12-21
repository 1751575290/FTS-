package com.youzu.fts.analytics;

import java.time.YearMonth;
import java.util.*;

/** Validate source coverage before comparing any grouping, including expanded projects. */
final class RevenueBaseline {
    static String companyDifference(AnalyticsContext current,AnalyticsContext prior) {
        var now=current.revenueMonths().keySet();
        var before=prior.revenueMonths().keySet();
        if(now.isEmpty() || before.isEmpty())return null;
        var a=new TreeSet<String>();
        var b=new TreeSet<String>();
        now.forEach(k->a.add(k.company()));
        before.forEach(k->b.add(k.company()));
        if(a.equals(b))return null;
        // A change of ledger or monetary unit within a continuing company is still blocking.
        if(now.stream().anyMatch(k->b.contains(k.company()) && !before.contains(k))
                || before.stream().anyMatch(k->a.contains(k.company()) && !now.contains(k)))return null;
        return "环比公司覆盖不同，按各月实际合计计算。"+current.query.periodFrom()+" 覆盖 "+a.size()+" 家，"
                +prior.query.periodFrom()+" 覆盖 "+b.size()+" 家"+only(a,b,"仅本期")+only(b,a,"仅基期");
    }
    private static String only(Set<String> a,Set<String> b,String label) {
        var ids=a.stream().filter(id->!b.contains(id)).toList();
        return ids.isEmpty()?"":"，"+label+" "+String.join("、",ids.stream().limit(5).toList())+(ids.size()>5?" 等":"");
    }
    static String issue(AnalyticsContext current,AnalyticsContext prior) {
        var from=YearMonth.parse(prior.query.periodFrom());
        var to=YearMonth.parse(prior.query.periodTo());
        var base=prior.revenueMonths();
        if(base.isEmpty())return "缺少 "+from+(from.equals(to)?"":"～"+to)+" 基期数据";
        var required=current.revenueMonths().keySet();
        if(!required.containsAll(base.keySet()))return "本期与基期的公司、账簿、币种或单位不一致";
        var missing=new ArrayList<String>();
        if(from.equals(to) && base.size()<required.size()) {
            var absent=required.stream().filter(key->!base.containsKey(key))
                    .map(k->k.company()+" / "+k.ledger()+" / "+k.currency()+" / "+k.unit()).sorted().toList();
            return from+" 基期仅覆盖 "+base.size()+"/"+required.size()+" 组，缺失范围："+String.join("、",absent.stream().limit(5).toList())+(absent.size()>5?" 等":"");
        }
        for(var month=from;!month.isAfter(to);month=month.plusMonths(1)) {
            var period=month.toString();
            if(required.stream().anyMatch(key->!base.getOrDefault(key,Set.of()).contains(period))) {
                missing.add(period);
                if(missing.size()==3)break;
            }
        }
        return missing.isEmpty()?null:"基期数据不完整，缺少 "+String.join("、",missing)+(missing.size()==3?" 等月份":"");
    }
}
