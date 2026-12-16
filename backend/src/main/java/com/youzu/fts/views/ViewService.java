package com.youzu.fts.views;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.common.AuditService;
import com.youzu.fts.common.PageResponse;
import com.youzu.fts.common.Paging;
import java.sql.Timestamp;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ViewService {
    private final JdbcTemplate jdbc;private final NamedParameterJdbcTemplate named;private final AccessPolicy access;private final ViewConfiguration validation;private final AuditService audit;private final ObjectMapper mapper;
    public ViewService(JdbcTemplate jdbc,NamedParameterJdbcTemplate named,AccessPolicy access,ViewConfiguration validation,AuditService audit,ObjectMapper mapper){this.jdbc=jdbc;this.named=named;this.access=access;this.validation=validation;this.audit=audit;this.mapper=mapper;}
    public Map<String,Object> detail(UUID id){var row=owned(id);validation.validate(row.get("module").toString(),read(row.get("configuration")),false);return map(row);}
    public PageResponse<Map<String,Object>> list(String module,Paging page){
        var user=access.currentUser();if(module!=null)access.requireModule(module);if(user.modules().isEmpty())return new PageResponse<>(List.of(),0,page.page(),page.pageSize());
        Map<String,Object> params=new LinkedHashMap<>();params.put("owner",user.id());params.put("modules",user.modules());params.put("scope",write(user.companyIds()));params.put("limit",page.pageSize());params.put("offset",page.offset());
        String where=" WHERE user_id=:owner AND module IN (:modules) AND jsonb_array_length(CASE WHEN jsonb_typeof(configuration->'query'->'companyIds')='array' THEN configuration->'query'->'companyIds' ELSE '[]'::jsonb END)>0 AND configuration->'query'->'companyIds' <@ CAST(:scope AS jsonb)";
        if(!user.modules().contains("releases"))where+=" AND COALESCE(configuration->'query'->>'releaseId','')=''";
        if(module!=null){where+=" AND module=:module";params.put("module",module);}long total=named.queryForObject("SELECT count(*) FROM fts_saved_view"+where,params,Long.class);
        var rows=named.queryForList("SELECT * FROM fts_saved_view"+where+" ORDER BY updated_at DESC,id LIMIT :limit OFFSET :offset",params);var items=rows.stream().map(row->{validation.validate(row.get("module").toString(),read(row.get("configuration")),false);return map(row);}).toList();return new PageResponse<>(items,total,page.page(),page.pageSize());
    }
    @Transactional public Map<String,Object> create(ViewController.Write input){var configuration=validation.validate(input.module(),input.configuration(),true);UUID id=UUID.randomUUID();jdbc.update("INSERT INTO fts_saved_view(id,user_id,name,module,configuration) VALUES (?,?,?,?,?::jsonb)",id,access.currentUser().id(),input.name(),input.module(),configuration.toString());audit.record("VIEW_CREATED",input.module(),null,"view",id.toString(),Map.of());return detail(id);}
    @Transactional public Map<String,Object> update(UUID id,ViewController.Write input){var previous=owned(id);validation.validate(previous.get("module").toString(),read(previous.get("configuration")),false);if(input.expectedVersion()==null || input.expectedVersion()<1)throw new ApiException(400,"EXPECTED_VERSION_REQUIRED","修改视图须提供当前版本号");var configuration=validation.validate(input.module(),input.configuration(),true);int changed=jdbc.update("UPDATE fts_saved_view SET name=?,module=?,configuration=?::jsonb,version=version+1,updated_at=now() WHERE id=? AND user_id=? AND version=?",input.name(),input.module(),configuration.toString(),id,access.currentUser().id(),input.expectedVersion());if(changed!=1)throw new ApiException(409,"STALE_VERSION","视图已修改，请刷新后重试");audit.record("VIEW_UPDATED",input.module(),null,"view",id.toString(),Map.of("version",input.expectedVersion()+1));return detail(id);}
    @Transactional public void delete(UUID id){var row=owned(id);validation.validate(row.get("module").toString(),read(row.get("configuration")),false);jdbc.update("DELETE FROM fts_saved_view WHERE id=? AND user_id=?",id,access.currentUser().id());audit.record("VIEW_DELETED",row.get("module").toString(),null,"view",id.toString(),Map.of());}
    private Map<String,Object> owned(UUID id){var rows=jdbc.queryForList("SELECT * FROM fts_saved_view WHERE id=? AND user_id=?",id,access.currentUser().id());if(rows.isEmpty())throw new ApiException(404,"VIEW_NOT_FOUND","个人视图不存在");return rows.getFirst();}
    private Map<String,Object> map(Map<String,Object> row){return Map.of("id",row.get("id"),"name",row.get("name"),"module",row.get("module"),"configuration",read(row.get("configuration")),"version",row.get("version"),"createdAt",((Timestamp)row.get("created_at")).toInstant(),"updatedAt",((Timestamp)row.get("updated_at")).toInstant());}
    private JsonNode read(Object value){try{return mapper.readTree(value.toString());}catch(Exception error){throw new IllegalStateException(error);}}
    private String write(Object value){try{return mapper.writeValueAsString(value);}catch(Exception error){throw new IllegalStateException(error);}}
}
