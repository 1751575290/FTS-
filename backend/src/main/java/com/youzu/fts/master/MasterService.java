package com.youzu.fts.master;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.analytics.AnalyticsRules;
import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.common.AuditService;
import com.youzu.fts.common.PageResponse;
import com.youzu.fts.common.Paging;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.List;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MasterService {
    private static final Set<String> TYPES=Set.of("companies","accounts","counterparties","projects","departments","funds","mappings","rules");
    private final AccessPolicy access;
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;
    private final ObjectMapper mapper;
    private final AuditService audit;
    private final Clock clock;
    private final AnalyticsRules metricRules;
    public MasterService(AccessPolicy access,JdbcTemplate jdbc,NamedParameterJdbcTemplate named,ObjectMapper mapper,AuditService audit,Clock clock,AnalyticsRules metricRules) {
        this.access=access;this.jdbc=jdbc;this.named=named;this.mapper=mapper;this.audit=audit;this.clock=clock;
        this.metricRules=metricRules;
    }
    public PageResponse<MasterRecord> list(String type,String companyId,String query,String parentId,boolean rootsOnly,Paging paging) {
        checkType(type); access.requireModule("master");
        var companies=companyId==null || companyId.isBlank()?access.currentUser().companyIds():Set.of(companyId);
        access.requireCompanies(companies);
        if(companies.isEmpty()) return new PageResponse<>(List.of(),0,paging.page(),paging.pageSize());
        var parameters=new MapSqlParameterSource().addValue("type",type).addValue("companies",companies)
            .addValue("limit",paging.pageSize()).addValue("offset",paging.offset());
        String cte="""
            WITH latest AS (SELECT DISTINCT ON (record_id,company_id) * FROM fts_master_record
            WHERE type=:type AND company_id IN (:companies) ORDER BY record_id,company_id,version DESC)
            """;
        String where=" WHERE true";
        if(query!=null && !query.isBlank()) {
            if(query.length()>200) throw new ApiException(400,"INVALID_QUERY","查询文字过长");
            where+=" AND (name ILIKE :query OR record_id ILIKE :query)";
            parameters.addValue("query","%"+query.trim().replace("\\","\\\\").replace("%","\\%").replace("_","\\_")+"%");
        }
        if(parentId!=null) { where+=" AND data->>'parentId'=:parentId";parameters.addValue("parentId",parentId); }
        if(rootsOnly) where+=" AND COALESCE(data->>'parentId','')=''";
        long count=named.queryForObject(cte+" SELECT count(*) FROM latest"+where,parameters,Long.class);
        List<MasterRecord> items=named.query(cte+" SELECT * FROM latest"+where+" ORDER BY record_id,company_id LIMIT :limit OFFSET :offset",parameters,this::map);
        return new PageResponse<>(items,count,paging.page(),paging.pageSize());
    }
    public PageResponse<MasterRecord> versions(String type,String id,String companyId,Paging paging) {
        checkType(type); access.requireModule("master");access.requireCompany(companyId);
        long count=jdbc.queryForObject("SELECT count(*) FROM fts_master_record WHERE type=? AND record_id=? AND company_id=?",Long.class,type,id,companyId);
        var items=jdbc.query("SELECT * FROM fts_master_record WHERE type=? AND record_id=? AND company_id=? ORDER BY version DESC LIMIT ? OFFSET ?",this::map,type,id,companyId,paging.pageSize(),paging.offset());
        return new PageResponse<>(items,count,paging.page(),paging.pageSize());
    }
    @Transactional public MasterRecord create(String type,MasterWrite input) { return write(type,input.id(),input,false); }
    @Transactional public MasterRecord revise(String type,String id,MasterWrite input) { return write(type,id,input,true); }
    private MasterRecord write(String type,String id,MasterWrite input,boolean revise) {
        checkType(type);access.requireModule("master");access.requireRole("MAINTAINER");
        String codePattern=type.equals("counterparties")?"[A-Za-z0-9](?:[A-Za-z0-9_.: -]{0,78}[A-Za-z0-9_.:-])?":"[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}";
        if(id==null || !id.matches(codePattern)) throw new ApiException(400,"INVALID_MASTER_ID","编码须为 1 至 80 位字母、数字或 . _ : -；客商编码允许保留内部空格");
        boolean company=type.equals("companies");
        String companyId=company?id:input.companyId();
        if(company) {
            access.requireRole("ADMIN");
            if(input.companyId()!=null && !input.companyId().equals(id)) throw new ApiException(400,"COMPANY_CODE_MISMATCH","公司编码必须与所属公司一致");
            if(revise) access.requireCompany(companyId);
        } else access.requireCompany(companyId);
        if(revise && (input.expectedVersion()==null || input.expectedVersion()<1)) throw new ApiException(400,"EXPECTED_VERSION_REQUIRED","修改必须提供当前版本号");
        Object parent=input.data().get("parentId");
        if(parent!=null && (!(parent instanceof String) || parent.equals(id))) throw new ApiException(400,"INVALID_PARENT","上级编码必须是其他有效编码");
        String ruleStatus=String.valueOf(input.data().getOrDefault("status","PENDING"));
        if(type.equals("rules") && !Set.of("PENDING","ACTIVE","DISABLED").contains(ruleStatus)) throw new ApiException(400,"INVALID_RULE_STATUS","规则状态无效");
        if(company && input.data().get("active")!=null && !(input.data().get("active") instanceof Boolean)) throw new ApiException(400,"INVALID_ACTIVE","公司启用状态须为布尔值");
        if(type.equals("accounts")) {
            // Serialize graph edits for one company so concurrent reparenting cannot introduce a cycle.
            jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",Object.class,"account-graph|"+companyId);
            validateAccountAncestry(companyId,id,(String)parent);
        }
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",Object.class,type+"|"+companyId+"|"+id);
        Integer existing=jdbc.queryForObject("SELECT COALESCE(max(version),0) FROM fts_master_record WHERE type=? AND company_id=? AND record_id=?",Integer.class,type,companyId,id);
        if(!revise && existing>0) throw new ApiException(409,"MASTER_EXISTS","编码已存在，请修订现有版本");
        if(revise && existing==0) throw new ApiException(404,"MASTER_NOT_FOUND","未找到主数据记录");
        if(revise && !existing.equals(input.expectedVersion())) throw new ApiException(409,"STALE_VERSION","主数据已被修改，请刷新后重试");
        if(type.equals("rules") && ruleStatus.equals("ACTIVE")) {
            var issues=metricRules.configurationIssues(id,mapper.valueToTree(input.data()));
            if(!issues.isEmpty()) throw new ApiException(422,"INVALID_RULE_CONFIGURATION",String.join("。",issues));
        }
        int version=existing+1;
        UUID versionId=UUID.randomUUID();var actor=access.currentUser();var now=clock.instant();
        if(company && !revise) {
            jdbc.update("INSERT INTO fts_company(id,name,active,current_version,created_at,updated_at) VALUES (?,?,?,?,?,?)",id,input.name(),input.data().getOrDefault("active",true),version,Timestamp.from(now),Timestamp.from(now));
            jdbc.update("INSERT INTO fts_user_company(user_id,company_id) VALUES (?,?)",actor.id(),id);
        }
        String data=json(input.data());
        jdbc.update("INSERT INTO fts_master_record(id,type,record_id,company_id,version,name,data,reason,effective_from,created_by,created_at) VALUES (?,?,?,?,?,?,?::jsonb,?,?,?,?)",
            versionId,type,id,companyId,version,input.name(),data,input.reason(),Timestamp.from(now),actor.id(),Timestamp.from(now));
        if(company && revise) jdbc.update("UPDATE fts_company SET name=?,active=?,current_version=?,updated_at=? WHERE id=?",input.name(),input.data().getOrDefault("active",true),version,Timestamp.from(now),id);
        if(type.equals("rules")) jdbc.update("INSERT INTO fts_rule_version(id,company_id,rule_key,version,status,configuration,reason,created_by,created_at) VALUES (?,?,?,?,?,?::jsonb,?,?,?)",
            versionId,companyId,id,version,ruleStatus,data,input.reason(),actor.id(),Timestamp.from(now));
        audit.record("MASTER_VERSION_CREATED","master",companyId,type,id,Map.of("version",version,"reason",input.reason()));
        return new MasterRecord(id,versionId,companyId,type,input.name(),version,input.data(),input.reason(),now,now);
    }
    private void checkType(String type) { if(!TYPES.contains(type)) throw new ApiException(404,"MASTER_TYPE_NOT_FOUND","未知主数据类型"); }
    private void validateAccountAncestry(String companyId,String id,String parentId) {
        var visited=new HashSet<String>();
        String cursor=parentId;
        while(cursor!=null && !cursor.isBlank()) {
            if(cursor.equals(id) || !visited.add(cursor)) throw new ApiException(422,"ACCOUNT_CYCLE","科目上级关系不能形成循环");
            var parents=jdbc.queryForList("SELECT data->>'parentId' FROM fts_master_record WHERE type='accounts' AND company_id=? AND record_id=? ORDER BY version DESC LIMIT 1",String.class,companyId,cursor);
            // An unresolved parent remains explicit in the record rather than being silently replaced.
            cursor=parents.isEmpty()?null:parents.get(0);
        }
    }
    private String json(Map<String,Object> data) {
        try { return mapper.writeValueAsString(data); }
        catch(JsonProcessingException error) { throw new ApiException(400,"INVALID_DATA","主数据字段格式无效"); }
    }
    private MasterRecord map(ResultSet rs,int row) throws SQLException {
        try {
            return new MasterRecord(rs.getString("record_id"),rs.getObject("id",UUID.class),rs.getString("company_id"),rs.getString("type"),rs.getString("name"),rs.getInt("version"),
                mapper.readValue(rs.getString("data"),new TypeReference<Map<String,Object>>() {}),rs.getString("reason"),rs.getTimestamp("effective_from").toInstant(),rs.getTimestamp("created_at").toInstant());
        } catch(JsonProcessingException error) { throw new SQLException("Invalid stored master data",error); }
    }
}
