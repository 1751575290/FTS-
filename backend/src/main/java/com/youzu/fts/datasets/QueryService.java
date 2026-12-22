package com.youzu.fts.datasets;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class QueryService {
    public record Aggregate(QueryScope.Selection scope,List<Map<String,Object>> groups,Map<String,Object> totals,List<Map<String,Object>> totalsByCurrency,Map<String,Object> readiness) {}
    private final NamedParameterJdbcTemplate named;
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final DatasetCatalog catalog;
    private final QueryScope scopes;
    private final RevenueSources revenueSources;
    private final AccessPolicy access;
    private final TransactionTemplate readTransaction;
    public QueryService(NamedParameterJdbcTemplate named,JdbcTemplate jdbc,ObjectMapper mapper,DatasetCatalog catalog,QueryScope scopes,AccessPolicy access,PlatformTransactionManager transactions,RevenueSources revenueSources) {
        this.revenueSources=revenueSources;
        this.named=named;this.jdbc=jdbc;this.mapper=mapper;this.catalog=catalog;this.scopes=scopes;this.access=access;
        readTransaction=new TransactionTemplate(transactions);readTransaction.setReadOnly(true);
    }
    public Map<String,Object> query(String dataset,DataQuery query) { return queryAs(access.currentUser().id(),dataset,query,null); }
    private record DetailSql(String fromWhere,String projection,String order,Map<String,Object> parameters) {}
    private DetailSql detailSql(QuerySql.Compiled sql,QueryScope.Selection selection,DataQuery query) {
        var parameters=new LinkedHashMap<>(sql.parameters());
        boolean traced=query.revenueSource()!=null;
        if(traced) parameters.put("classifications",revenueSources.classifications(selection,query));
        String fromWhere=" FROM fts_data_row d "+(traced?RevenueSources.JOIN:"")+" WHERE "+sql.where();
        return new DetailSql(fromWhere,traced?RevenueSources.PROJECTION:"",sql.order(),parameters);
    }
    public Map<String,Object> queryAs(UUID owner,String dataset,DataQuery query,List<UUID> pinnedVersions) {
        var definition=catalog.dataset(dataset); var selection=scopes.resolveAs(owner,dataset,query,pinnedVersions);
        var sql=QuerySql.compile(definition,query,selection.companyIds(),selection.versionIds());
        var details=detailSql(sql,selection,query);
        boolean traced=query.revenueSource()!=null;
        var summary=traced?revenueSources.summary(query.revenueSource().metric(),details.fromWhere(),details.parameters()):summarize(definition,sql);
        var parameters=details.parameters();parameters.put("limit",query.pageSize());parameters.put("offset",((long)query.page()-1)*query.pageSize());
        // Sort and page compact identities before reading/converting wide immutable JSON payloads.
        var rows=named.query("""
            WITH page AS MATERIALIZED (SELECT d.id%s %s ORDER BY %s LIMIT :limit OFFSET :offset)
            SELECT page.*,d.batch_id,d.sheet_name,d.row_number,d.values_json::text
            FROM page JOIN fts_data_row d ON d.id=page.id ORDER BY %s
            """.formatted(details.projection(),details.fromWhere(),details.order(),details.order()),parameters,(rs,index)->row(rs,traced));
        var result=new LinkedHashMap<String,Object>();
        result.put("items",rows);result.put("total",summary.total());result.put("page",query.page());result.put("pageSize",query.pageSize());
        result.put("columns",definition.fields());result.put("totals",summary.totals());result.put("totalsByCurrency",summary.groups());
        result.put("versionIds",selection.versionIds());
        result.put("version",selection.fingerprint());result.put("readiness",summary.readiness());return result;
    }
    public Aggregate aggregateAs(UUID owner,String dataset,DataQuery query,String dimension) {
        var definition=catalog.dataset(dataset);var selection=scopes.resolveAs(owner,dataset,query,null);
        var sql=QuerySql.compile(definition,query,selection.companyIds(),selection.versionIds());
        String expression=QuerySql.expression(definition,dimension);
        String type=definition.field(dimension).path("type").asText();
        if(type.equals("decimal") || type.equals("integer")) throw new ApiException(400,"INVALID_DIMENSION","数值字段不能用作分类维度");
        var groups=named.query("SELECT "+expression+" AS dimension,d.currency,d.unit,SUM(d.amount) AS amount,COUNT(*) AS row_count,COUNT(*)-COUNT(d.amount) AS missing_count FROM fts_data_row d WHERE "+sql.where()+" GROUP BY "+expression+",d.currency,d.unit ORDER BY SUM(d.amount) DESC NULLS LAST,dimension NULLS LAST LIMIT 201",sql.parameters(),(rs,index)->{
            var item=new LinkedHashMap<String,Object>(); item.put("dimension",rs.getString("dimension"));item.put("currency",rs.getString("currency"));item.put("unit",rs.getString("unit"));item.put("amount",decimal(rs.getBigDecimal("amount")));item.put("rowCount",rs.getLong("row_count"));item.put("missingCount",rs.getLong("missing_count"));return (Map<String,Object>)item;
        });
        var summary=summarize(definition,sql);var readiness=new LinkedHashMap<>(summary.readiness());
        readiness.put("groupsTruncated",groups.size()>200);
        return new Aggregate(selection,groups.size()>200?List.copyOf(groups.subList(0,200)):groups,summary.totals(),summary.groups(),readiness);
    }
    /** Streaming export keeps server sort/filter and a pinned immutable version set. */
    public long streamAs(UUID owner,String dataset,DataQuery query,List<UUID> pinnedVersions,Consumer<Map<String,Object>> consumer) {
        var selection=scopes.resolveAs(owner,dataset,query,pinnedVersions);
        var sql=QuerySql.compile(catalog.dataset(dataset),query,selection.companyIds(),selection.versionIds());
        var details=detailSql(sql,selection,query);
        String select="SELECT d.id,d.batch_id,d.sheet_name,d.row_number,d.values_json::text"+details.projection();
        long[] count={0};
        readTransaction.executeWithoutResult(status->named.execute(select+details.fromWhere()+" ORDER BY "+details.order(),new MapSqlParameterSource(details.parameters()),statement->{
            statement.setFetchSize(500);
            try(var result=statement.executeQuery()) { while(result.next()) { consumer.accept(row(result,query.revenueSource()!=null)); count[0]++; } }
            return null;
        }));
        return count[0];
    }
    public Map<String,Object> lineage(String dataset,UUID id) {
        var definition=catalog.dataset(dataset);access.requireModule(definition.module());
        var rows=jdbc.queryForList("SELECT d.*,b.filename,b.template_id,b.template_version,b.validation_context,b.company_ids,b.owner_id,b.supplied_context,r.raw_values FROM fts_data_row d JOIN fts_import_batch b ON b.id=d.batch_id LEFT JOIN fts_import_row r ON r.batch_id=d.batch_id AND r.sheet_name=d.sheet_name AND r.row_number=d.row_number WHERE d.id=? AND d.dataset=? AND b.status='APPLIED'",id,dataset);
        if(rows.isEmpty()) throw new ApiException(404,"ROW_NOT_FOUND","数据行不存在");
        var row=rows.getFirst();access.requireCompany(row.get("company_id").toString());
        var result=new LinkedHashMap<String,Object>();
        result.put("id",id);result.put("batchId",row.get("batch_id"));result.put("sheet",row.get("sheet_name"));result.put("row",row.get("row_number"));result.put("filename",row.get("filename"));
        result.put("templateId",row.get("template_id"));result.put("templateVersion",row.get("template_version"));
        result.put("normalizedValues",json(row.get("values_json")));result.put("originalValues",json(row.get("source_values_json")));
        result.put("sourceValues",json(row.get("source_values_json")));result.put("rules",json(row.get("validation_context")));
        result.put("partitionVersionId",row.get("partition_version_id"));
        // Original uploaded row evidence is company-scoped. Additional user-supplied legacy sheets are not exposed here.
        result.put("cellEvidence",row.get("raw_values")==null?Map.of():json(row.get("raw_values")));
        return result;
    }
    record Summary(long total,Map<String,Object> totals,List<Map<String,Object>> groups,Map<String,Object> readiness) {}
    private record SummaryGroup(int kind,long count,long missing,Map<String,Object> monetaryGroup) {}
    private Summary summarize(DatasetCatalog.Definition definition,QuerySql.Compiled sql) {
        // Aggregate facts in parallel once at the combined currency grain, then independently roll
        // reporting and original currencies up over compact subtotals. Never merge their amounts.
        String query="""
            WITH base AS MATERIALIZED (
                SELECT d.currency,d.original_currency,d.unit,COUNT(*) AS n,
                       COUNT(*)-COUNT(d.amount) AS missing,COUNT(d.amount) AS reporting_count,
                       COUNT(d.original_amount) AS original_count,SUM(d.amount) AS amount,
                       SUM(d.original_amount) AS original_amount
                FROM fts_data_row d WHERE %s GROUP BY d.currency,d.original_currency,d.unit
            )
            SELECT GROUPING(currency,original_currency,unit) AS kind,currency,original_currency,unit,
                   SUM(n)::bigint AS n,SUM(missing)::bigint AS missing,
                   SUM(amount) AS amount,SUM(original_amount) AS original_amount
            FROM base GROUP BY GROUPING SETS ((currency,unit),(original_currency,unit),())
            HAVING (GROUPING(currency,original_currency,unit)=7 AND COUNT(*)>0)
                OR (GROUPING(currency,original_currency,unit)=2 AND SUM(reporting_count)>0)
                OR (GROUPING(currency,original_currency,unit)=4 AND SUM(original_count)>0)
            ORDER BY kind,currency,original_currency,unit
            """.formatted(sql.where());
        var summaries=named.query(query,sql.parameters(),(rs,index)->{
            int kind=rs.getInt("kind");
            var monetary=kind==7?null:group(rs,kind==2?"REPORTING":"ORIGINAL",kind==2?"amount":"originalAmount",
                kind==2?"currency":"original_currency",kind==2?"amount":"original_amount");
            return new SummaryGroup(kind,rs.getLong("n"),rs.getLong("missing"),monetary);
        });
        long total=summaries.stream().filter(g->g.kind()==7).mapToLong(SummaryGroup::count).findFirst().orElse(0);
        long missing=summaries.stream().filter(g->g.kind()==7).mapToLong(SummaryGroup::missing).findFirst().orElse(0);
        var groups=new ArrayList<Map<String,Object>>();
        var reporting=summaries.stream().filter(g->g.kind()==2).map(SummaryGroup::monetaryGroup).toList();
        var original=summaries.stream().filter(g->g.kind()==4).map(SummaryGroup::monetaryGroup).toList();
        groups.addAll(reporting);groups.addAll(original);
        Map<String,Object> totals=new LinkedHashMap<>();
        totals.put("amount",reporting.size()==1?((Map<?,?>)reporting.getFirst().get("totals")).get("amount"):null);
        totals.put("originalAmount",original.size()==1?((Map<?,?>)original.getFirst().get("totals")).get("originalAmount"):null);
        var reasons=new ArrayList<String>();String status="READY";
        if(total==0) { status="NO_DATA";reasons.add("当前筛选范围没有已生效数据"); }
        else if(reporting.size()>1) { status="MIXED_CURRENCY";reasons.add("报表币种或单位不同，金额分组显示，不跨组相加"); }
        boolean amountDataset=!List.of("account_chart","fund_master","investee_financial","tax_observation","tax_case","expense_staff").contains(definition.id());
        if(missing>0 && amountDataset) { status="PARTIAL_DATA"; reasons.add("部分数据缺少可统计金额，正式指标需要补齐口径"); }
        return new Summary(total,totals,groups,Map.of("status",status,"reasons",reasons,"missingAmounts",amountDataset?missing:0L));
    }
    private Map<String,Object> group(ResultSet rs,String kind,String key,String currencyColumn,String amountColumn) throws SQLException {
        var item=new LinkedHashMap<String,Object>();item.put("currency",rs.getString(currencyColumn));item.put("unit",rs.getString("unit"));item.put("kind",kind);
        var totals=new LinkedHashMap<String,Object>();totals.put(key,decimal(rs.getBigDecimal(amountColumn)));item.put("totals",totals);return item;
    }
    private Map<String,Object> row(ResultSet rs,boolean traced) throws SQLException {
        var values=json(rs.getString("values_json"));
        if(traced) {
            values.put("sourceKind",rs.getBoolean("is_income")?"营业收入":"营业成本");
            values.put("metricContribution",decimal(rs.getBigDecimal("contribution")));
        }
        return Map.of("id",rs.getObject("id"),"batchId",rs.getObject("batch_id"),"sheet",rs.getString("sheet_name"),"row",rs.getInt("row_number"),"values",values);
    }
    private Map<String,Object> json(Object value) {
        if(value==null) return Map.of();
        try { return mapper.readValue(value.toString(),new TypeReference<Map<String,Object>>(){}); }
        catch(java.io.IOException ex) { throw new ApiException(500,"INVALID_STORED_DATA","存储的数据无法读取"); }
    }
    private static String decimal(BigDecimal amount) { return amount==null?null:amount.toPlainString(); }
}
