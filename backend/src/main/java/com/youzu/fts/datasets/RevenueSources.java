package com.youzu.fts.datasets;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.analytics.AnalyticsRules;
import com.youzu.fts.analytics.AnalyticsRules.Rule;
import com.youzu.fts.analytics.FinancialMath;
import com.youzu.fts.common.ApiException;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

/** All classification keys and signs come from saved rules. The client can only name the versions. */
@Component
final class RevenueSources {
    private static final String CLASSIFICATION="revenue-classification", COST="cost-source";
    private static final Set<String> METRICS=Set.of("revenue","cost","grossProfit","grossMargin");
    private final AnalyticsRules rules;
    private final NamedParameterJdbcTemplate jdbc;
    private final ObjectMapper mapper;

    RevenueSources(AnalyticsRules rules,NamedParameterJdbcTemplate jdbc,ObjectMapper mapper) {
        this.rules=rules;this.jdbc=jdbc;this.mapper=mapper;
    }

    // One entry per exact company + category (or account code). The validated lists are disjoint.
    // Bind one JSON parameter to avoid the PostgreSQL parameter limit for many-company selections.
    record Entry(String company,boolean by_account,String code,boolean income,int factor) {}
    static final String JOIN="""
         JOIN jsonb_to_recordset(CAST(:classifications AS jsonb))
              AS src(company text,by_account boolean,code text,income boolean,factor int)
           ON d.company_id=src.company
          AND (CASE WHEN src.by_account THEN d.account_code ELSE d.category END)=src.code
        """;
    static final String PROJECTION=",src.income AS is_income,d.amount*src.factor AS contribution";

    String classifications(QueryScope.Selection scope,DataQuery query) {
        var source=query.revenueSource();
        var ids=source.ruleVersionIds();
        if(!scope.dataset().equals("revenue_cost") || source.metric()==null || !METRICS.contains(source.metric())
            || (query.versionIds()==null && query.releaseId()==null) || ids==null || ids.isEmpty()
            || ids.size()>2*scope.companyIds().size() || ids.contains(null) || new HashSet<>(ids).size()!=ids.size())
            throw invalid();
        var pinned=jdbc.query("""
            SELECT id,company_id,rule_key,version,status,configuration::text AS config FROM fts_rule_version
            WHERE company_id IN (:companies) AND id IN (:ids) AND rule_key IN ('revenue-classification','cost-source')
            """,Map.of("companies",scope.companyIds(),"ids",ids),(rs,index)->
            new Rule(rs.getObject("id",UUID.class),rs.getString("company_id"),rs.getString("rule_key"),
                rs.getInt("version"),rs.getString("status"),configuration(rs.getString("config"))));
        if(pinned.size()!=ids.size()) throw invalid();
        var companies=new HashMap<String,Map<String,Rule>>();
        for(var rule:pinned) {
            if(companies.computeIfAbsent(rule.company(),k->new HashMap<>()).put(rule.key(),rule)!=null) throw invalid();
            if(scope.releaseId()!=null) {
                var released=rules.find(rule.company(),rule.key(),scope.releaseId());
                if(released==null || !released.id().equals(rule.id())) throw invalid();
            }
        }
        var entries=new ArrayList<Entry>();
        for(var company:scope.partitionCompanies()) {
            var byKey=companies.getOrDefault(company,Map.of());
            var classification=byKey.get(CLASSIFICATION);
            requireValid(classification);
            boolean account=rules.revenueClassificationField(classification.configuration()).equals("accountCode");
            if(!source.metric().equals("cost")) {
                int sign=rules.sign(classification,"revenueSign");
                for(String code:rules.textList(classification,"revenueCategories"))
                    entries.add(new Entry(company,account,code,true,sign));
            }
            if(!source.metric().equals("revenue")) {
                requireValid(byKey.get(COST));
                int sign=rules.sign(classification,"costSign")*(source.metric().equals("cost")?1:-1);
                for(String code:rules.textList(classification,"costCategories"))
                    entries.add(new Entry(company,account,code,false,sign));
            }
        }
        return mapper.valueToTree(entries).toString();
    }
    private void requireValid(Rule rule) {
        if(rule==null || !rule.active() || !rules.configurationIssues(rule.key(),rule.configuration()).isEmpty()) throw invalid();
    }
    private JsonNode configuration(String json) {
        try { return mapper.readTree(json); }
        catch(java.io.IOException ex) { throw invalid(); }
    }
    private static ApiException invalid() {
        return new ApiException(400,"INVALID_REVENUE_SOURCE","指标来源缺少匹配的数据或已确认的规则版本，请核对公司范围后重新查询分析。");
    }

    QueryService.Summary summary(String metric,String fromWhere,Map<String,Object> parameters) {
        record Group(String currency,String unit,long count,long missing,BigDecimal income,BigDecimal expense) {}
        var rows=jdbc.query("""
            SELECT d.currency,d.unit,COUNT(*) AS n,COUNT(*)-COUNT(d.amount) AS missing,
                   SUM(d.amount*src.factor) FILTER (WHERE src.income) AS income,
                   SUM(d.amount*src.factor) FILTER (WHERE NOT src.income) AS expense
            """+fromWhere+" GROUP BY d.currency,d.unit ORDER BY d.currency,d.unit",parameters,
            (rs,index)->new Group(rs.getString("currency"),rs.getString("unit"),rs.getLong("n"),rs.getLong("missing"),
                rs.getBigDecimal("income"),rs.getBigDecimal("expense")));
        var groups=new ArrayList<Map<String,Object>>();
        Map<String,Object> totals=new LinkedHashMap<>();
        totals.put("metricContribution",null);
        long total=0,missing=0;
        boolean incompleteGroup=false;
        boolean derived=metric.equals("grossProfit") || metric.equals("grossMargin");
        for(var row:rows) {
            total+=row.count();missing+=row.missing();
            var values=new LinkedHashMap<String,Object>();
            boolean valid=row.missing()==0 && row.currency()!=null && !row.currency().isBlank() && row.unit()!=null && !row.unit().isBlank();
            if(derived && (row.income()==null || row.expense()==null)) valid=false;
            incompleteGroup|=!valid;
            var contribution=valid?row.income()==null?row.expense():row.expense()==null?row.income():row.income().add(row.expense()):null;
            values.put("metricContribution",decimal(contribution));
            if(derived) {
                values.put("revenue",decimal(row.income()));
                values.put("cost",decimal(row.expense()==null?null:row.expense().negate()));
                values.put("grossMargin",decimal(FinancialMath.percent(contribution,row.income())));
            }
            if(rows.size()==1) totals=values;
            var group=new LinkedHashMap<String,Object>();
            group.put("kind","REPORTING");group.put("currency",row.currency());group.put("unit",row.unit());group.put("totals",values);
            groups.add(group);
        }
        String status=total==0?"NO_DATA":incompleteGroup?"PARTIAL_DATA":groups.size()>1?"MIXED_CURRENCY":"READY";
        return new QueryService.Summary(total,totals,groups,Map.of("status",status,"missingAmounts",missing));
    }
    private static String decimal(BigDecimal value) { return value==null?null:value.toPlainString(); }
}
