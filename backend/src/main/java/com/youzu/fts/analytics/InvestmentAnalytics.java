package com.youzu.fts.analytics;

import com.youzu.fts.datasets.DataQuery;
import com.youzu.fts.datasets.AggregateReader.CompanyClassification;
import java.util.*;
import org.springframework.stereotype.Component;

@Component
public class InvestmentAnalytics {
    List<MetricResult> calculate(AnalyticsContext context,Set<String> requested) {
        var result=new ArrayList<MetricResult>();
        if(requested.contains("carryingValue") || requested.contains("topConcentration")) {
            var carrying=snapshot(context,"carryingValue","投资账面价值","investment_position");
            if(requested.contains("carryingValue")) result.add(carrying);
            if(requested.contains("topConcentration")) {
                var maximum=new MetricResult("maximum","最大单一标的持仓","按被投资企业编码合并持仓。",List.of("investment_position"),false);
                maximum.reasons.addAll(carrying.reasons);
                if(context.asOfDate!=null && context.filtersFit("investment_position")) {
                    var data=snapshotData(context,"investment_position");
                    var groups=context.reader.maximumGroup(context.owner,"investment_position",data,"carryingValue","investeeId");
                    for(var g:groups) maximum.totals.put(new MetricResult.Key(null,g.currency(),g.unit()),new MetricResult.Value(g.value(),g.count(),g.missing()));
                }
                var concentration=MetricResult.derive("topConcentration","最大持仓集中度","截止日各账簿最近快照，最大被投资企业账面价值÷全部投资持仓；分组表展示各维度持仓占比。负值、缺少标的编码或非正总额待确认。",maximum,carrying,true);
                concentration.dimensionShare(carrying,carrying);concentration.trend.clear();
                if(carrying.totals.values().stream().anyMatch(v->v.amount()!=null && v.amount().signum()<=0)) concentration.reasons.add("总持仓价值必须为正才能计算集中度");
                result.add(concentration);
            }
        }
        if(requested.contains("fundCarryingValue")) result.add(snapshot(context,"fundCarryingValue","基金持仓价值","fund_position"));
        if(requested.contains("investmentPnl")) {
            var pnl=new MetricResult("investmentPnl","投资损益","按确认的互不重叠科目范围和金额方向汇总月度投资损益；不叠加持仓表年度利润。",List.of("investment_pnl"),false);
            var classifications=new ArrayList<CompanyClassification>();
            if(!context.filtersFit("investment_pnl")) pnl.reasons.add("当前筛选字段不适用于投资损益数据集");
            else for(String company:context.companies) {
                var rule=context.rule(company,"investment-pnl");var codes=context.rules.textList(rule,"accountCodes");
                boolean overlapping=codes.stream().anyMatch(a->codes.stream().anyMatch(b->!a.equals(b) && b.startsWith(a)));
                if(codes.isEmpty() || overlapping || context.rules.sign(rule,"sign")==0) { pnl.reasons.add(company+"：投资损益科目范围未确认或存在上下级重叠");continue; }
                classifications.add(new CompanyClassification(company,"accountCode",codes,context.rules.sign(rule,"sign")));
            }
            if(context.filtersFit("investment_pnl")) pnl.add(context.classified("investment_pnl","amount",dimension(context,pnl),classifications),1);
            result.add(pnl);
        }
        return result;
    }
    private String dimension(AnalyticsContext context, MetricResult metric) {
        var field=context.dimensionFor(metric.datasets.getFirst(),null);
        if(field==null) metric.dimensionNotice=metric.label+"不支持当前分组，请单选该指标后选择适用维度。";
        return field;
    }
    private MetricResult snapshot(AnalyticsContext context,String key,String label,String dataset) {
        var metric=new MetricResult(key,label,"截止日各公司/账簿或基金的最近持仓快照；不跨快照日期相加，不与基金项目或投资轮次金额叠加。",List.of(dataset),false);
        if(context.asOfDate==null) metric.reasons.add("请选择明确的快照日期或结束期间");
        else if(!context.filtersFit(dataset)) metric.reasons.add("当前筛选字段不适用于"+label);
        else metric.add(context.read(dataset,"carryingValue",dimension(context,metric),snapshotData(context,dataset)),1);
        return metric;
    }
    private DataQuery snapshotData(AnalyticsContext context,String dataset) { return context.reader.snapshot(context.owner,dataset,context.data(null,List.of()),context.asOfDate); }
}
