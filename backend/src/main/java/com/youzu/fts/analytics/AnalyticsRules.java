package com.youzu.fts.analytics;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.common.ApiException;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class AnalyticsRules {
    public record Rule(UUID id,String company,String key,int version,String status,JsonNode configuration) {
        public Map<String,Object> reference() { return Map.of("versionId",id,"companyId",company,"ruleKey",key,"version",version); }
        public boolean active() { return status.equals("ACTIVE"); }
    }
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    public AnalyticsRules(JdbcTemplate jdbc,ObjectMapper mapper) { this.jdbc=jdbc;this.mapper=mapper; }
    public Rule find(String company,String key,UUID release) {
        List<Map<String,Object>> records;
        if(release==null) records=jdbc.queryForList("SELECT * FROM fts_rule_version WHERE company_id=? AND rule_key=? ORDER BY version DESC LIMIT 1",company,key);
        else {
            var values=jdbc.queryForList("SELECT rule_versions::text FROM fts_month_release WHERE id=? AND company_id=?",String.class,release,company);
            if(values.isEmpty()) return null;
            UUID pinned=null;
            for(var reference:json(values.getFirst())) if(reference.path("companyId").asText().equals(company) && reference.path("ruleKey").asText().equals(key)) {
                try { pinned=UUID.fromString(reference.path("versionId").asText()); }
                catch(IllegalArgumentException error) { throw new ApiException(500,"INVALID_RELEASE_RULES","发布规则版本清单无效"); }
            }
            if(pinned==null) return null;
            records=jdbc.queryForList("SELECT * FROM fts_rule_version WHERE id=? AND company_id=? AND rule_key=?",pinned,company,key);
        }
        if(records.isEmpty()) return null;
        var row=records.getFirst();return new Rule((UUID)row.get("id"),company,key,((Number)row.get("version")).intValue(),row.get("status").toString(),json(row.get("configuration").toString()));
    }
    private JsonNode json(String value) {
        try { return mapper.readTree(value); } catch(java.io.IOException error) { throw new ApiException(500,"INVALID_RULE_DATA","存储的规则无法读取"); }
    }
    public List<String> textList(Rule rule,String field) {
        if(rule==null || !rule.active()) return List.of();
        return textList(rule.configuration(),field);
    }
    private List<String> textList(JsonNode configuration,String field) {
        var node=configuration.path(field);if(!node.isArray() || node.isEmpty() || node.size()>100) return List.of();
        var values=new LinkedHashSet<String>();
        for(var value:node) { if(!value.isTextual() || value.asText().isBlank() || value.asText().length()>160) return List.of();values.add(value.asText()); }
        return List.copyOf(values);
    }
    public int sign(Rule rule,String field) { return sign(rule.configuration(),field); }
    public String revenueClassificationField(JsonNode configuration) {
        return configuration.has("classificationField") ? configuration.path("classificationField").asText() : "category";
    }
    private int sign(JsonNode configuration,String field) {
        var node=configuration.path(field);
        return node.isIntegralNumber() && node.canConvertToInt() && (node.asInt()==1 || node.asInt()==-1)?node.asInt():0;
    }
    /** Shared semantic readiness for monthly publication and rule editors. */
    public List<String> configurationIssues(String key,JsonNode configuration) {
        if(configuration==null || !configuration.isObject()) return List.of("规则配置必须是对象");
        if(key.equals("revenue-classification")) {
            if(!Set.of("category","accountCode").contains(revenueClassificationField(configuration)))
                return List.of("收入成本分类字段仅支持类型或精确科目编码");
            var revenue=textList(configuration,"revenueCategories");var cost=textList(configuration,"costCategories");
            if(revenue.isEmpty() || cost.isEmpty()) return List.of("收入与成本分类都必须包含有效的分类值");
            var overlap=new LinkedHashSet<>(revenue);
            overlap.retainAll(cost);
            if(!overlap.isEmpty()) return List.of("收入与成本分类重复，请核对「"+String.join("」、「",overlap)+"」");
            if(sign(configuration,"revenueSign")==0 || sign(configuration,"costSign")==0)
                return List.of("收入与成本金额方向必须是 1 或 -1");
        } else if(key.equals("cost-source") && !configuration.path("dataset").asText().equals("revenue_cost")) return List.of("成本来源须确认采用 revenue_cost；其他来源尚未配置");
        else if(key.equals("investment-pnl")) {
            var codes=textList(configuration,"accountCodes");
            if(codes.isEmpty() || sign(configuration,"sign")==0 || codes.stream().anyMatch(a->codes.stream().anyMatch(b->!a.equals(b) && b.startsWith(a))))
                return List.of("投资损益须选择互不重叠的科目编码，金额方向必须是 1 或 -1");
        }
        return List.of();
    }
}
