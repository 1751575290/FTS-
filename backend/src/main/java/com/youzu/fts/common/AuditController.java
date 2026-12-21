package com.youzu.fts.common;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.imports.ImportService;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/audit-events")
public class AuditController {
    // Upload events predate validation, so resolve the full batch scope at read time.
    // A company filter may narrow the result only after ALL batch companies are authorized.
    private static final String AUDIT_FROM = """
        FROM fts_audit_event
        LEFT JOIN (
            SELECT id::text AS batch_id, company_ids AS import_companies
            FROM fts_import_batch
            WHERE module IN (:modules)
              AND validation_context->>'sourceScopeVerified'='true'
              AND validation_context->>'scopePolicyVersion'=:scopePolicy
              AND jsonb_typeof(company_ids)='array' AND company_ids <> '[]'::jsonb
              AND company_ids <@ CAST(:scopeJson AS jsonb)
        ) visible_import ON module='imports' AND target_type='import' AND batch_id=target_id
        """;
    private final AccessPolicy access;
    private final NamedParameterJdbcTemplate jdbc;
    private final ObjectMapper mapper;
    public AuditController(AccessPolicy access,NamedParameterJdbcTemplate jdbc,ObjectMapper mapper) { this.access=access;this.jdbc=jdbc;this.mapper=mapper; }
    @GetMapping public PageResponse<Map<String,Object>> list(@RequestParam(required=false) String companyId,@RequestParam(required=false) String module,
        @RequestParam(required=false) UUID importId,
        @RequestParam(required=false) String action,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="50") int pageSize) {
        access.requireRole("REVIEWER");var user=access.currentUser();var paging=new Paging(page,pageSize);
        if(companyId!=null) access.requireCompany(companyId);
        if(module!=null) access.requireModule(module);
        if(user.modules().isEmpty()) return new PageResponse<>(List.of(),0,page,pageSize);
        var parameters=new MapSqlParameterSource().addValue("modules",user.modules()).addValue("companies",user.companyIds()).addValue("limit",pageSize).addValue("offset",paging.offset());
        String companies=user.companyIds().isEmpty()?"false":"company_id IN (:companies)";
        try {
            parameters.addValue("scopePolicy",ImportService.SCOPE_POLICY_VERSION);
            parameters.addValue("scopeJson",mapper.writeValueAsString(user.companyIds()));
            parameters.addValue("moduleScopeJson",mapper.writeValueAsString(user.modules()));
        }
        catch(JsonProcessingException error) { throw new IllegalStateException("Cannot serialize authorized scope",error); }
        String outsideTargetScope=user.companyIds().isEmpty()?"":" AND c.company_id NOT IN (:companies)";
        String global=user.isAdmin() && user.modules().contains("admin")?
            " OR (company_id IS NULL AND module='admin' AND COALESCE(details->'companyIds','[]'::jsonb) <@ CAST(:scopeJson AS jsonb)"
            +" AND COALESCE(details->'modules','[]'::jsonb) <@ CAST(:moduleScopeJson AS jsonb)"
            +" AND (target_type IS DISTINCT FROM 'user' OR (NOT EXISTS(SELECT 1 FROM fts_user_company c WHERE c.user_id::text=fts_audit_event.target_id"+outsideTargetScope+")"
            +" AND NOT EXISTS(SELECT 1 FROM fts_user_module m WHERE m.user_id::text=fts_audit_event.target_id AND m.module NOT IN (:modules)))))":"";
        String where=" WHERE module IN (:modules) AND ((module<>'imports' AND ("+companies+global+")) OR batch_id IS NOT NULL)";
        if(companyId!=null) {
            where+=" AND ((module<>'imports' AND company_id=:companyId) OR jsonb_exists(import_companies,:companyId))";
            parameters.addValue("companyId",companyId);
        }
        if(importId!=null) { where+=" AND batch_id=:importId";parameters.addValue("importId",importId.toString()); }
        if(module!=null) { where+=" AND module=:module";parameters.addValue("module",module); }
        if(action!=null) { where+=" AND action=:action";parameters.addValue("action",action); }
        long total=jdbc.queryForObject("SELECT count(*) "+AUDIT_FROM+where,parameters,Long.class);
        var items=jdbc.query("SELECT fts_audit_event.*,import_companies "+AUDIT_FROM+where+" ORDER BY occurred_at DESC,id LIMIT :limit OFFSET :offset",parameters,(rs,row)->{
            Map<String,Object> item=new LinkedHashMap<>();
            item.put("id",rs.getString("id"));item.put("actorId",rs.getString("actor_id"));item.put("action",rs.getString("action"));item.put("module",rs.getString("module"));item.put("companyId",rs.getString("company_id"));item.put("targetType",rs.getString("target_type"));item.put("targetId",rs.getString("target_id"));item.put("occurredAt",rs.getTimestamp("occurred_at").toInstant());
            try {
                if(rs.getString("import_companies")!=null){
                    var scope=mapper.readValue(rs.getString("import_companies"),new TypeReference<List<String>>() {});
                    item.put("companyIds",scope);
                    item.put("companyId",scope.size()==1?scope.getFirst():null);
                }
                item.put("details",mapper.readValue(rs.getString("details"),new TypeReference<Map<String,Object>>() {}));
            }
            catch(JsonProcessingException error) { throw new SQLException("Invalid audit payload",error); }
            return item;
        });
        return new PageResponse<>(items,total,page,pageSize);
    }
}
