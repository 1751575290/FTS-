package com.youzu.fts.releases;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.analytics.AnalyticsRules;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.datasets.DatasetCatalog;
import com.youzu.fts.datasets.TaxMetrics;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class ReleaseReadiness {
    private static final Map<String,List<String>> INTRINSIC_RULES=Map.of("revenue_cost",List.of("revenue-classification","cost-source"),"investment_pnl",List.of("investment-pnl"));
    public record Plan(String companyId,String period,String asOfDate,String status,long revision,boolean configured,
                       List<Map<String,Object>> datasets,List<Map<String,Object>> missingRules,List<Map<String,Object>> rules,
                       List<Map<String,Object>> partitions,List<String> partitionHashes,List<String> reasons,String token) {
        public boolean ready(){return configured && reasons.isEmpty() && !status.equals("LOCKED");}
        public Map<String,Object> manifest(){return Map.of("partitions",partitions,"asOfDate",asOfDate);}
    }
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;
    private final DatasetCatalog catalog;
    private final ReleaseDatasets selection;
    private final ObjectMapper mapper;
    private final AnalyticsRules metricRules;
    public ReleaseReadiness(JdbcTemplate jdbc,NamedParameterJdbcTemplate named,DatasetCatalog catalog,ReleaseDatasets selection,ObjectMapper mapper,AnalyticsRules metricRules){this.jdbc=jdbc;this.named=named;this.catalog=catalog;this.selection=selection;this.mapper=mapper;this.metricRules=metricRules;}
    public static YearMonth month(String value){try{if(value==null || !value.matches("[0-9]{4}-(0[1-9]|1[0-2])"))throw new IllegalArgumentException();return YearMonth.parse(value);}catch(RuntimeException invalid){throw new ApiException(400,"INVALID_PERIOD","期间须为有效的 YYYY-MM");}}
    public Plan inspect(String company,String period){
        String cutoff=month(period).atEndOfMonth().toString();
        var reasons=new ArrayList<String>();var datasets=new ArrayList<Map<String,Object>>();var partitions=new ArrayList<Map<String,Object>>();var hashes=new ArrayList<String>();var missing=new ArrayList<Map<String,Object>>();var references=new ArrayList<Map<String,Object>>();
        var latest=jdbc.queryForList("SELECT DISTINCT ON(rule_key) id,rule_key,version,status,configuration FROM fts_rule_version WHERE company_id=? ORDER BY rule_key,version DESC",company);
        Map<String,Map<String,Object>> rulesByKey=new LinkedHashMap<>();for(var row:latest){String key=row.get("rule_key").toString();rulesByKey.put(key,row);references.add(Map.of("companyId",company,"ruleKey",key,"versionId",row.get("id").toString(),"version",row.get("version")));}
        var configuration=rulesByKey.get("monthly-requirements");boolean configured=configuration!=null && configuration.get("status").equals("ACTIVE");List<String> requiredDatasets=List.of(),requiredRules=List.of();
        if(configured){try{JsonNode body=read(configuration.get("configuration"));requiredDatasets=strings(body.path("requiredDatasets"),false);requiredRules=strings(body.path("requiredRules"),true);for(String id:requiredDatasets)catalog.dataset(id);}catch(ApiException invalid){configured=false;requiredDatasets=List.of();requiredRules=List.of();reasons.add("月结要求配置无效，请确认数据集与必需规则清单");}}
        if(!configured && reasons.isEmpty())reasons.add("尚未确认生效的 monthly-requirements 月结要求，不能推定数据完整");
        var selectedDatasets=selection.select(company,period,cutoff,Set.copyOf(requiredDatasets));
        var effectiveRequiredRules=new java.util.TreeSet<>(requiredRules);
        for(var dataset:selectedDatasets)effectiveRequiredRules.addAll(intrinsicRules(dataset.definition().id()));
        var confirmedConfigurations=new LinkedHashMap<String,JsonNode>();
        for(String key:effectiveRequiredRules){var row=rulesByKey.get(key);if(row==null || !row.get("status").equals("ACTIVE")){missing.add(Map.of("key",key,"status",row==null?"MISSING":row.get("status")));reasons.add("规则 "+key+" 尚未确认生效");}else {var body=read(row.get("configuration"));var issues=metricRules.configurationIssues(key,body);if(!issues.isEmpty()){missing.add(Map.of("key",key,"status","INVALID_CONFIGURATION"));for(String issue:issues)reasons.add("规则 "+key+"："+issue);}else confirmedConfigurations.put(key,body);}}
        var knownRevenueCategories=new ArrayList<String>();var classification=confirmedConfigurations.get("revenue-classification");
        if(classification!=null)for(String field:List.of("revenueCategories","costCategories"))classification.path(field).forEach(value->knownRevenueCategories.add(value.asText()));
        String classificationColumn=classification!=null && metricRules.revenueClassificationField(classification).equals("accountCode")?"account_code":"category";
        for(var selectedDataset:selectedDatasets){
            var definition=selectedDataset.definition();String dataset=definition.id();
            var selected=selectedDataset.partitions();var refs=new ArrayList<Map<String,Object>>();boolean complete=!selected.isEmpty();long unclassified=0;
            var issues=new java.util.LinkedHashSet<String>();
            if(selected.isEmpty())issues.add("缺少当期数据");
            for(var row:selected){Map<String,Object> reference=new LinkedHashMap<>();reference.put("partitionId",row.get("id").toString());reference.put("versionId",row.get("active_version_id").toString());reference.put("dataset",dataset);reference.put("companyId",company);if(row.get("as_of_date")!=null)reference.put("asOfDate",row.get("as_of_date").toString());refs.add(reference);hashes.add(row.get("key_hash").toString());
                issues.addAll(partitionIssues(definition,company,(UUID)row.get("active_version_id")));
                if(dataset.equals("revenue_cost") && !knownRevenueCategories.isEmpty())unclassified+=named.queryForObject("SELECT count(*) FROM fts_data_row WHERE company_id=:company AND dataset=:dataset AND partition_version_id=:version AND ("+classificationColumn+" IS NULL OR "+classificationColumn+" NOT IN (:known))",Map.of("company",company,"dataset",dataset,"version",row.get("active_version_id"),"known",knownRevenueCategories),Long.class);
            }
            if(!issues.isEmpty()){complete=false;reasons.add(definition.name()+" "+String.join("，",issues));}
            if(unclassified>0){complete=false;reasons.add(definition.name()+" 存在尚未映射的收入/成本分类（含空值），请确认公司分类规则或修订源数据");}
            if(!intrinsicRules(dataset).stream().allMatch(confirmedConfigurations::containsKey))complete=false;
            partitions.addAll(refs);datasets.add(Map.of("id",dataset,"name",definition.name(),"module",definition.module(),"required",selectedDataset.required(),"status",complete?"READY":selected.isEmpty()?"MISSING":"PENDING","partitions",refs));
        }
        partitions.sort(java.util.Comparator.comparing(item->item.get("partitionId").toString()));hashes.sort(String::compareTo);
        var states=jdbc.queryForList("SELECT status,revision FROM fts_month_state WHERE company_id=? AND period=?",company,period);String status=states.isEmpty()?"DRAFT":states.getFirst().get("status").toString();long revision=states.isEmpty()?0:((Number)states.getFirst().get("revision")).longValue();if(status.equals("LOCKED"))reasons.add("该月已发布并锁定，修订前须说明原因并重开");
        String token=hash(write(List.of(company,period,status,revision,references,partitions)));
        return new Plan(company,period,cutoff,status,revision,configured,List.copyOf(datasets),List.copyOf(missing),List.copyOf(references),List.copyOf(partitions),List.copyOf(hashes),List.copyOf(reasons),token);
    }
    private List<String> partitionIssues(DatasetCatalog.Definition definition,String company,UUID version) {
        String dataset=definition.id();
        String scope=" FROM fts_data_row WHERE partition_version_id=? AND company_id=? AND dataset=?";
        if(dataset.equals("tax_case") || dataset.equals("tax_observation")) {
            // Source rows have no projected amount. Use the fixed template's required keys and source values.
            var required=new ArrayList<String>();
            for(var field:definition.fields())if(field.path("required").asBoolean())
                required.add("NULLIF(btrim(values_json->>'"+field.path("key").asText()+"'),'') IS NULL");
            String checks="SELECT count(*) total,bool_or("+String.join(" OR ",required)+") missing_fields";
            if(dataset.equals("tax_case")) {
                var row=jdbc.queryForMap(checks+scope,version,company,dataset);
                if(((Number)row.get("total")).longValue()==0)return List.of("缺少当期数据");
                return Boolean.TRUE.equals(row.get("missing_fields"))?List.of("缺少模板必填字段"):List.of();
            }
            // Group only by fixed source keys. Currency requirements follow the metric, never a supplied unit.
            checks+="""
                ,values_json->>'report' report,values_json->>'metric' metric,unit
                ,bool_or(NULLIF(btrim(values_json->>'value'),'') IS NULL) missing_value
                ,bool_or(COALESCE(btrim(currency),'') IN ('','未确认','待确认')) missing_currency
                """;
            var groups=jdbc.queryForList(checks+scope+" GROUP BY 3,4,5 ORDER BY 3,4,5",version,company,dataset);
            if(groups.isEmpty())return List.of("缺少当期数据");
            var issues=new java.util.LinkedHashSet<String>();
            for(var row:groups) {
                if(Boolean.TRUE.equals(row.get("missing_fields")))issues.add("缺少模板必填字段");
                if(Boolean.TRUE.equals(row.get("missing_value")))issues.add("缺少源表数值");
                String unit=(String)row.get("unit");
                switch(TaxMetrics.kind((String)row.get("report"),(String)row.get("metric"))) {
                    case AMOUNT -> {
                        if(unit==null || !Set.of("元","万元","百万元").contains(unit))issues.add("金额指标的原表单位须为元、万元或百万元");
                        if(Boolean.TRUE.equals(row.get("missing_currency")))issues.add("金额缺少已确认的原表币种");
                    }
                    case PERCENT -> {if(!"%".equals(unit))issues.add("百分比指标的原表单位须为 %");}
                    case ITEMS -> {if(!"项".equals(unit))issues.add("事项数量的原表单位须为项");}
                    case UNKNOWN -> issues.add("专题与指标组合未确认，请核对固定模板");
                }
            }
            return List.copyOf(issues);
        }
        boolean monetary=!Set.of("account_chart","fund_master","investee_financial").contains(dataset);
        var counts=jdbc.queryForMap("SELECT count(*) total,count(*) FILTER(WHERE amount IS NULL OR currency IS NULL OR currency='' OR unit IS NULL OR unit='' OR unit='待确认') pending"+scope,version,company,dataset);
        if(((Number)counts.get("total")).longValue()==0)return List.of("缺少当期数据");
        if(monetary && ((Number)counts.get("pending")).longValue()>0)return List.of("币种/单位/金额口径未就绪");
        return List.of();
    }
    private static List<String> intrinsicRules(String dataset){return INTRINSIC_RULES.getOrDefault(dataset,List.of());}
    private List<String> strings(JsonNode value,boolean emptyAllowed){if(!value.isArray() || value.size()>100 || (!emptyAllowed&&value.isEmpty()))throw new ApiException(422,"INVALID_REQUIREMENTS","月结要求必须是明确清单");var values=new ArrayList<String>();for(var item:value){if(!item.isTextual() || item.asText().isBlank())throw new ApiException(422,"INVALID_REQUIREMENTS","月结要求编码无效");values.add(item.asText());}return values.stream().distinct().sorted().toList();}
    private JsonNode read(Object value){try{return mapper.readTree(value.toString());}catch(Exception error){throw new ApiException(422,"INVALID_REQUIREMENTS","月结规则配置无法读取");}}
    private String write(Object value){try{return mapper.writeValueAsString(value);}catch(Exception error){throw new IllegalStateException(error);}}
    private static String hash(String value){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));}catch(Exception error){throw new IllegalStateException(error);}}
}
