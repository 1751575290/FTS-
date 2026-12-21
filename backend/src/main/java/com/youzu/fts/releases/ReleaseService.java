package com.youzu.fts.releases;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.common.AuditService;
import com.youzu.fts.common.PageResponse;
import com.youzu.fts.common.Paging;
import com.youzu.fts.datasets.DatasetCatalog;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ReleaseService {
    private final JdbcTemplate jdbc;private final NamedParameterJdbcTemplate named;private final AccessPolicy access;private final AuditService audit;private final ReleaseReadiness readiness;private final DatasetCatalog catalog;private final ObjectMapper mapper;private final Clock clock;
    public ReleaseService(JdbcTemplate jdbc,NamedParameterJdbcTemplate named,AccessPolicy access,AuditService audit,ReleaseReadiness readiness,DatasetCatalog catalog,ObjectMapper mapper,Clock clock){this.jdbc=jdbc;this.named=named;this.access=access;this.audit=audit;this.readiness=readiness;this.catalog=catalog;this.mapper=mapper;this.clock=clock;}
    private void scope(String company,String period){access.requireModule("releases");access.requireCompany(company);ReleaseReadiness.month(period);}
    public Map<String,Object> checklist(String company,String period){scope(company,period);var plan=readiness.inspect(company,period);var result=new LinkedHashMap<String,Object>();result.put("companyId",company);result.put("period",period);result.put("asOfDate",plan.asOfDate());result.put("status",plan.status());result.put("ready",plan.ready());result.put("requirementsConfigured",plan.configured());result.put("datasets",plan.datasets());result.put("missingRules",plan.missingRules());result.put("rules",plan.rules());result.put("currentVersions",plan.manifest());result.put("expectedVersions",plan.token());result.put("blockingReasons",plan.reasons());var latest=jdbc.queryForList("SELECT r.* FROM fts_month_state s JOIN fts_month_release r ON r.id=s.latest_release_id WHERE s.company_id=? AND s.period=?",company,period);result.put("latestRelease",latest.isEmpty()?null:authorized(latest.getFirst()));return result;}
    @Transactional public Map<String,Object> publish(ReleaseController.Publish input){
        scope(input.companyId(),input.period());access.requireRole("REVIEWER");lock("company-data|"+input.companyId());jdbc.execute("LOCK TABLE fts_rule_version IN SHARE MODE");lockMonth(input.companyId(),input.period());
        var plan=readiness.inspect(input.companyId(),input.period());for(String hash:plan.partitionHashes())lock("partition|"+hash);
        if(plan.status().equals("LOCKED"))throw new ApiException(409,"MONTH_LOCKED","该月已经发布并锁定");
        if(!plan.token().equals(input.expectedVersions()))throw new ApiException(409,"STALE_VERSION","草稿数据、规则或月份状态已变化，请刷新检查清单");
        if(!plan.ready())throw new ApiException(422,"MONTH_NOT_READY",String.join("；",plan.reasons()));
        UUID id=UUID.randomUUID();var actor=access.currentUser();var now=clock.instant();
        jdbc.update("INSERT INTO fts_month_release(id,company_id,period,note,manifest,rule_versions,published_by,published_at) VALUES (?,?,?,?,?::jsonb,?::jsonb,?,?)",id,input.companyId(),input.period(),input.note()==null?"":input.note(),json(plan.manifest()),json(plan.rules()),actor.id(),Timestamp.from(now));
        jdbc.update("UPDATE fts_month_state SET status='LOCKED',latest_release_id=?,revision=revision+1,updated_at=? WHERE company_id=? AND period=?",id,Timestamp.from(now),input.companyId(),input.period());
        audit.record("MONTH_PUBLISHED","releases",input.companyId(),"release",id.toString(),Map.of("period",input.period(),"partitionCount",plan.partitions().size()));return detail(id);
    }
    @Transactional public Map<String,Object> reopen(UUID id,String reason){
        if(reason==null || reason.isBlank())throw new ApiException(400,"REASON_REQUIRED","重开月份必须说明原因");var release=detail(id);String company=release.get("companyId").toString(),period=release.get("period").toString();access.requireRole("REVIEWER");lock("company-data|"+company);lockMonth(company,period);
        var state=jdbc.queryForMap("SELECT status,latest_release_id FROM fts_month_state WHERE company_id=? AND period=? FOR UPDATE",company,period);if(!state.get("status").equals("LOCKED") || !id.equals(state.get("latest_release_id")))throw new ApiException(409,"RELEASE_NOT_CURRENT","只能重开当前最新且已锁定的发布月份");
        var now=clock.instant();jdbc.update("UPDATE fts_month_state SET status='DRAFT',revision=revision+1,updated_at=? WHERE company_id=? AND period=?",Timestamp.from(now),company,period);audit.record("MONTH_REOPENED","releases",company,"release",id.toString(),Map.of("period",period,"reason",reason));return Map.of("id",id,"companyId",company,"period",period,"status","DRAFT","reason",reason,"reopenedAt",now);
    }
    public Map<String,Object> detail(UUID id){access.requireModule("releases");var rows=jdbc.queryForList("SELECT * FROM fts_month_release WHERE id=?",id);if(rows.isEmpty())throw new ApiException(404,"RELEASE_NOT_FOUND","发布版本不存在");return authorized(rows.getFirst());}
    public PageResponse<Map<String,Object>> list(String company,String period,Paging page){
        access.requireModule("releases");var user=access.currentUser();if(company!=null)access.requireCompany(company);if(period!=null)ReleaseReadiness.month(period);var companies=company==null?user.companyIds():java.util.Set.of(company);if(companies.isEmpty())return new PageResponse<>(List.of(),0,page.page(),page.pageSize());var datasets=catalog.datasets().stream().filter(d->user.modules().contains(d.module())).map(DatasetCatalog.Definition::id).toList();
        Map<String,Object> params=new LinkedHashMap<>();params.put("companies",companies);params.put("datasets",datasets.isEmpty()?List.of(""):datasets);params.put("limit",page.pageSize());params.put("offset",page.offset());String where=" WHERE r.company_id IN (:companies) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r.manifest->'partitions') part WHERE part->>'dataset' NOT IN (:datasets))";if(period!=null){where+=" AND r.period=:period";params.put("period",period);}long count=named.queryForObject("SELECT count(*) FROM fts_month_release r"+where,params,Long.class);var items=named.queryForList("SELECT r.* FROM fts_month_release r"+where+" ORDER BY r.published_at DESC,r.id LIMIT :limit OFFSET :offset",params).stream().map(this::authorized).toList();return new PageResponse<>(items,count,page.page(),page.pageSize());
    }
    private Map<String,Object> authorized(Map<String,Object> row){String company=row.get("company_id").toString();access.requireCompany(company);var manifest=read(row.get("manifest"));for(var partition:manifest.path("partitions"))access.requireModule(catalog.dataset(partition.path("dataset").asText()).module());var result=new LinkedHashMap<String,Object>();result.put("id",row.get("id"));result.put("companyId",company);result.put("period",row.get("period"));result.put("note",row.get("note"));result.put("manifest",manifest);result.put("ruleVersions",read(row.get("rule_versions")));result.put("publishedBy",row.get("published_by"));result.put("publishedAt",((Timestamp)row.get("published_at")).toInstant());boolean locked=jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM fts_month_state WHERE latest_release_id=? AND status='LOCKED')",Boolean.class,row.get("id"));result.put("status",locked?"LOCKED":"HISTORICAL");return result;}
    private void lockMonth(String company,String period){lock("month|"+company+"|"+period);jdbc.update("INSERT INTO fts_month_state(company_id,period) VALUES (?,?) ON CONFLICT DO NOTHING",company,period);jdbc.queryForMap("SELECT status FROM fts_month_state WHERE company_id=? AND period=? FOR UPDATE",company,period);}
    private void lock(String key){jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",Object.class,key);}
    private String json(Object value){try{return mapper.writeValueAsString(value);}catch(Exception error){throw new IllegalStateException(error);}}
    private com.fasterxml.jackson.databind.JsonNode read(Object value){try{return mapper.readTree(value.toString());}catch(Exception error){throw new IllegalStateException(error);}}
}
