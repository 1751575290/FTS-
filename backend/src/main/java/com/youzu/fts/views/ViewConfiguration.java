package com.youzu.fts.views;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.datasets.DataQuery;
import com.youzu.fts.datasets.DatasetCatalog;
import com.youzu.fts.datasets.QueryScope;
import com.youzu.fts.datasets.QueryService;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class ViewConfiguration {
    private static final Set<String> KEYS=Set.of("dataset","query","columns","metricIds","dimension","comparison","widgetPreferences");
    private static final Set<String> QUERY_KEYS=Set.of("companyIds","periodFrom","periodTo","currency","releaseId","filters","sort","page","pageSize","versionIds");
    private final AccessPolicy access;private final DatasetCatalog catalog;private final QueryScope scopes;private final QueryService queries;private final ObjectMapper mapper;private final JdbcTemplate jdbc;
    public ViewConfiguration(AccessPolicy access,DatasetCatalog catalog,QueryScope scopes,QueryService queries,ObjectMapper mapper,JdbcTemplate jdbc){this.access=access;this.catalog=catalog;this.scopes=scopes;this.queries=queries;this.mapper=mapper;this.jdbc=jdbc;}
    public JsonNode validate(String module,JsonNode configuration,boolean save){
        access.requireModule(module);if(configuration==null || !configuration.isObject() || configuration.toString().length()>32768)invalid("视图配置必须为有限的筛选和显示设置");
        configuration.fieldNames().forEachRemaining(key->{if(!KEYS.contains(key))invalid("视图不支持 SQL 或自定义计算配置");});
        ObjectNode result=configuration.deepCopy();JsonNode queryNode=result.path("query");if(queryNode.isMissingNode())queryNode=mapper.createObjectNode();if(!queryNode.isObject())invalid("视图查询条件格式无效");queryNode.fieldNames().forEachRemaining(key->{if(!QUERY_KEYS.contains(key))invalid("视图查询包含不支持的字段");});
        DataQuery query;try{query=mapper.treeToValue(queryNode,DataQuery.class);}catch(Exception error){throw new ApiException(400,"INVALID_VIEW","视图查询格式无效");}
        if(!save && query.companyIds().isEmpty())throw new ApiException(409,"VIEW_SCOPE_UNCONFIRMED","旧视图未固定公司范围，请使用明确公司范围重新保存视图");
        var user=access.currentUser();var companies=query.companyIds().isEmpty()?user.companyIds().stream().sorted().toList():query.companyIds();
        if(companies.isEmpty())throw new ApiException(403,"VIEW_COMPANY_REQUIRED","没有可用的公司范围，无法保存个人视图");
        access.requireCompanies(companies);
        var normalized=(ObjectNode)queryNode.deepCopy();normalized.set("companyIds",mapper.valueToTree(companies));result.set("query",normalized);
        String dataset=result.path("dataset").asText(null);if(dataset!=null){var definition=catalog.dataset(dataset);if(!definition.module().equals(module))invalid("视图模块与数据集不一致");scopes.resolveAs(user.id(),dataset,query,null);if(save)queries.queryAs(user.id(),dataset,query,null);}
        else {if(queryNode.has("versionIds") && !queryNode.path("versionIds").isEmpty())invalid("固定数据版本视图必须指定数据集");if(query.releaseId()!=null){access.requireModule("releases");var releases=jdbc.queryForList("SELECT company_id FROM fts_month_release WHERE id=?",query.releaseId());if(releases.isEmpty())throw new ApiException(404,"RELEASE_NOT_FOUND","发布版本不存在");String company=releases.getFirst().get("company_id").toString();access.requireCompany(company);if(!companies.contains(company))invalid("发布版本与视图公司范围不一致");}}
        for(String key:List.of("columns","metricIds"))if(result.has(key)){JsonNode values=result.get(key);if(!values.isArray() || values.size()>100)invalid("视图显示字段须为有限的字符串清单");for(var value:values){if(!value.isTextual() || value.asText().isBlank() || value.asText().length()>100)invalid("视图显示字段格式无效");if(dataset!=null && key.equals("columns"))catalog.dataset(dataset).field(value.asText());}}
        for(String key:List.of("dimension","comparison"))if(result.has(key)&&(!result.get(key).isTextual() || result.get(key).asText().length()>100))invalid("视图维度或比较方式格式无效");
        if(result.has("widgetPreferences") && !result.get("widgetPreferences").isObject())invalid("组件偏好必须为显示设置对象");return result;
    }
    private static void invalid(String message){throw new ApiException(400,"INVALID_VIEW",message);}
}
