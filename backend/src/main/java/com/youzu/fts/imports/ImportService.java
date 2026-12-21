package com.youzu.fts.imports;

import com.fasterxml.jackson.databind.JsonNode;
import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.auth.CurrentUser;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.common.AuditService;
import com.youzu.fts.common.PageResponse;
import com.youzu.fts.common.Paging;
import com.youzu.fts.datasets.DatasetCatalog;
import com.youzu.fts.jobs.JobQueue;
import com.youzu.fts.storage.SourceStorage;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

@Service
public class ImportService {
    public static final String SCOPE_POLICY_VERSION=TemplateWorkbookLayout.SCOPE_POLICY_VERSION;
    private static final String UNVERIFIED_FILE_REASON="整本来源公司范围未核验，不能下载源文件或整本反馈；原件已保留。请使用下载的固定模板只填写数据页，移除未核验附属内容后重新上传；可查看结构化问题列表定位。";
    private static final String REVALIDATION_REASON="校验规则已更新，此准备批次不能继续应用；请基于该批次创建修订上传，使用固定模板按当前规则重新校验。";
    private final JdbcTemplate jdbc;private final NamedParameterJdbcTemplate named;private final ImportJson json;private final AccessPolicy access;private final DatasetCatalog catalog;private final SourceStorage storage;private final JobQueue jobs;private final AuditService audit;private final TransactionTemplate transaction;
    public ImportService(JdbcTemplate jdbc,NamedParameterJdbcTemplate named,ImportJson json,AccessPolicy access,DatasetCatalog catalog,SourceStorage storage,JobQueue jobs,AuditService audit,PlatformTransactionManager manager){this.jdbc=jdbc;this.named=named;this.json=json;this.access=access;this.catalog=catalog;this.storage=storage;this.jobs=jobs;this.audit=audit;this.transaction=new TransactionTemplate(manager);}
    public Map<String,Object> upload(MultipartFile file,String templateId,int version,String companyId,String period,UUID revisionOf,String key,boolean autoApplyNew) throws Exception {
        access.requireModule("imports");access.requireRole("MAINTAINER");var definition=catalog.template(templateId);access.requireModule(definition.module());CurrentUser user=access.currentUser();
        if(version!=definition.version())throw new ApiException(400,"TEMPLATE_VERSION","模板版本不匹配");
        if(key==null||key.isBlank()||key.length()>120)throw new ApiException(400,"IDEMPOTENCY_REQUIRED","请提供有效请求幂等键");
        if(companyId!=null&&!companyId.isBlank())access.requireCompany(companyId);
        if(revisionOf!=null){var previous=authorized(revisionOf,false);if(!previous.get("template_id").equals(templateId))throw new ApiException(400,"REVISION_TEMPLATE","修订批次必须使用相同模板");}
        String filename=file.getOriginalFilename();if(filename==null||!filename.toLowerCase().endsWith(".xlsx"))throw new ApiException(422,"INVALID_XLSX","仅支持固定模板XLSX文件");filename=filename.replace('\\','/');filename=filename.substring(filename.lastIndexOf('/')+1).replaceAll("[\\r\\n\\x00-\\x1f]", "_");if(filename.length()>240)filename=filename.substring(filename.length()-240);
        UUID id=UUID.randomUUID();SourceStorage.Stored source;try(var input=file.getInputStream()){source=storage.save(input,id);}
        var supplied=new LinkedHashMap<String,Object>();if(companyId!=null&&!companyId.isBlank()){supplied.put("companyId",companyId);supplied.put("reportingCompanyId",companyId);}if(period!=null&&!period.isBlank())supplied.put("period",period);
        // Omit the default to preserve idempotency for existing manual-apply uploads.
        if(autoApplyNew)supplied.put("autoApplyNew",true);
        String safeName=filename;UUID result;
        try {result=transaction.execute(status->{
            jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",Object.class,"import-idempotency|"+user.id()+"|"+key);
            var previous=jdbc.queryForList("SELECT * FROM fts_import_batch WHERE owner_id=? AND idempotency_key=?",user.id(),key);
            if(!previous.isEmpty()){var saved=previous.getFirst();if(!source.sha256().equals(saved.get("source_sha256"))||!templateId.equals(saved.get("template_id"))||!json.read(saved.get("supplied_context")).equals(json.read(json.write(supplied)))||!java.util.Objects.equals(revisionOf,saved.get("revision_of")))throw new ApiException(409,"IDEMPOTENCY_CONFLICT","同一幂等键已经用于不同内容");return (UUID)saved.get("id");}
            jdbc.update("INSERT INTO fts_import_batch(id,owner_id,template_id,template_version,dataset,module,filename,source_path,source_sha256,source_size,status,supplied_context,revision_of,idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,'QUEUED',?::jsonb,?,?)",id,user.id(),templateId,version,definition.id(),definition.module(),safeName,source.key(),source.sha256(),source.size(),json.write(supplied),revisionOf,key);
            jobs.enqueue("IMPORT",id,user.id());audit.append(user.id(),"IMPORT_UPLOADED","imports",null,"import",id.toString(),Map.of("templateId",templateId,"sourceSha256",source.sha256()));return id;
        });}catch(Exception error){Files.deleteIfExists(storage.load(source.key()));throw error;}
        if(!id.equals(result))Files.deleteIfExists(storage.load(source.key()));return detail(result);
    }
    public Map<String,Object> authorized(UUID id,boolean fileOrRows){
        return authorized(id,fileOrRows,access.currentUser());
    }
    Map<String,Object> authorized(UUID id,boolean fileOrRows,CurrentUser user){
        access.requireModule(user,"imports");var result=jdbc.queryForList("SELECT * FROM fts_import_batch WHERE id=?",id);if(result.isEmpty())throw new ApiException(404,"IMPORT_NOT_FOUND","导入批次不存在");var batch=result.getFirst();access.requireModule(user,(String)batch.get("module"));
        List<String> companies=new ArrayList<>();json.read(batch.get("company_ids")).forEach(value->companies.add(value.asText()));access.requireCompanies(user,companies);
        boolean owner=user.id().equals(batch.get("owner_id")),verified=sourceScopeVerified(batch);
        if(!owner&&!verified)throw new ApiException(403,"IMPORT_SCOPE_UNVERIFIED","该来源的完整公司范围尚未核验");
        if(fileOrRows&&!Set.of("READY","INVALID","APPLIED","RETURNED").contains(batch.get("status")))throw new ApiException(409,"IMPORT_NOT_FINISHED","请等待来源范围与校验处理完成");
        return batch;
    }
    public Map<String,Object> detail(UUID id){return mapBatch(authorized(id,false));}
    public PageResponse<Map<String,Object>> list(String status,String module,String templateId,String companyId,String period,Paging paging){
        access.requireModule("imports");var user=access.currentUser();if(companyId!=null&&!companyId.isBlank())access.requireCompany(companyId);if(module!=null&&!module.isBlank())access.requireModule(module);
        if(user.modules().isEmpty())return new PageResponse<>(List.of(),0,paging.page(),paging.pageSize());
        var params=new MapSqlParameterSource().addValue("owner",user.id()).addValue("companies",json.write(user.companyIds())).addValue("modules",user.modules()).addValue("scopePolicy",TemplateWorkbookLayout.SCOPE_POLICY_VERSION).addValue("limit",paging.pageSize()).addValue("offset",paging.offset());
        String where=" WHERE module IN (:modules) AND company_ids <@ CAST(:companies AS jsonb) AND (owner_id=:owner OR (validation_context->>'sourceScopeVerified'='true' AND validation_context->>'scopePolicyVersion'=:scopePolicy))";
        for(var filter:Map.of("status",status==null?"":status,"module",module==null?"":module,"template_id",templateId==null?"":templateId).entrySet())if(!filter.getValue().isBlank()){where+=" AND "+filter.getKey()+"=:"+filter.getKey();params.addValue(filter.getKey(),filter.getValue());}
        if(companyId!=null&&!companyId.isBlank()){where+=" AND company_ids @> CAST(:company AS jsonb)";params.addValue("company",json.write(List.of(companyId)));}
        if(period!=null&&!period.isBlank()){where+=" AND EXISTS (SELECT 1 FROM jsonb_array_elements(partitions) p WHERE p->'key'->>'period'=:period OR left(p->'key'->>'asOfDate',7)=:period)";params.addValue("period",period);}
        long total=named.queryForObject("SELECT count(*) FROM fts_import_batch"+where,params,Long.class);var items=named.queryForList("SELECT * FROM fts_import_batch"+where+" ORDER BY created_at DESC,id LIMIT :limit OFFSET :offset",params).stream().map(this::mapBatch).toList();return new PageResponse<>(items,total,paging.page(),paging.pageSize());
    }
    public PageResponse<Map<String,Object>> issues(UUID id,String severity,String code,String sheet,Integer row,Paging paging){authorized(id,true);var params=new MapSqlParameterSource().addValue("id",id).addValue("limit",paging.pageSize()).addValue("offset",paging.offset());String where=rowFilter(sheet,row,params);if(severity!=null&&!severity.isBlank()){where+=" AND severity=:severity";params.addValue("severity",severity);}if(code!=null&&!code.isBlank()){where+=" AND code=:code";params.addValue("code",code);}
        long total=named.queryForObject("SELECT count(*) FROM fts_import_issue WHERE batch_id=:id"+where,params,Long.class);List<Map<String,Object>> items=new ArrayList<>();
        for(var record:named.queryForList("SELECT * FROM fts_import_issue WHERE batch_id=:id"+where+" ORDER BY sheet_name,row_number,column_number,id LIMIT :limit OFFSET :offset",params)){Map<String,Object> item=new LinkedHashMap<>();for(String field:List.of("id","severity","code","field","label","message","suggestion"))item.put(field,record.get(field));item.put("sheet",record.get("sheet_name"));item.put("row",record.get("row_number"));item.put("column",record.get("column_number"));item.put("sourceValue",record.get("source_value"));items.add(item);}return new PageResponse<>(items,total,paging.page(),paging.pageSize());
    }
    public Path download(UUID id,boolean feedback) throws Exception{var batch=authorized(id,true);if(!sourceScopeVerified(batch))throw new ApiException(403,"SOURCE_SCOPE_UNVERIFIED",UNVERIFIED_FILE_REASON);String key=(String)batch.get(feedback?"feedback_path":"source_path");if(key==null)throw new ApiException(404,"FILE_NOT_READY","该反馈文件尚不可用");return feedback?storage.load(key):storage.verify(key,(String)batch.get("source_sha256"),((Number)batch.get("source_size")).longValue());}
    boolean requiresOverwriteConfirmation(Map<String,Object> batch){
        for(var partition:json.read(batch.get("partitions")))if(partition.hasNonNull("activeVersionId"))return true;
        return jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM fts_import_issue WHERE batch_id=? AND code IN ('DUPLICATE_FACT','MASTER_REPLACEMENT'))",Boolean.class,batch.get("id"));
    }
    private JsonNode visiblePartitions(Map<String,Object> batch){
        var partitions=json.read(batch.get("partitions")).deepCopy();var companies=access.currentUser().companyIds();
        for(var partition:partitions){var key=partition.path("key");String company=key.path("companyId").asText(key.path("reportingCompanyId").asText());
            if(!companies.contains(company)&&partition instanceof com.fasterxml.jackson.databind.node.ObjectNode object){object.putNull("activeVersionId");object.putNull("revision");}
        }
        return partitions;
    }
    private boolean currentValidation(Map<String,Object> batch){return TemplateWorkbookLayout.SCOPE_POLICY_VERSION.equals(json.read(batch.get("validation_context")).path("scopePolicyVersion").asText());}
    void requireCurrentValidation(Map<String,Object> batch){if(!currentValidation(batch))throw new ApiException(409,"REVALIDATION_REQUIRED",REVALIDATION_REASON);}
    private boolean sourceScopeVerified(Map<String,Object> batch){return currentValidation(batch)&&json.read(batch.get("validation_context")).path("sourceScopeVerified").asBoolean(false);}
    private String rowFilter(String sheet,Integer row,MapSqlParameterSource params){String where="";if(sheet!=null&&!sheet.isBlank()){where+=" AND sheet_name=:sheet";params.addValue("sheet",sheet);}if(row!=null){if(row<0)throw new ApiException(400,"INVALID_ROW","行号无效");where+=" AND row_number=:row";params.addValue("row",row);}return where;}
    private Map<String,Object> mapBatch(Map<String,Object> batch){Map<String,Object> result=new LinkedHashMap<>();for(var field:Map.ofEntries(Map.entry("id","id"),Map.entry("filename","filename"),Map.entry("templateId","template_id"),Map.entry("templateVersion","template_version"),Map.entry("module","module"),Map.entry("dataset","dataset"),Map.entry("status","status"),Map.entry("stage","stage"),Map.entry("progress","progress"),Map.entry("totalRows","total_rows"),Map.entry("validRows","valid_rows"),Map.entry("errorRows","error_rows"),Map.entry("warningRows","warning_rows"),Map.entry("revisionOf","revision_of"),Map.entry("expectedRevision","expected_revision"),Map.entry("failureCode","failure_code"),Map.entry("failureMessage","failure_message")).entrySet())result.put(field.getKey(),batch.get(field.getValue()));
        result.put("requiresOverwriteConfirmation",batch.get("status").equals("READY")&&requiresOverwriteConfirmation(batch));
        var labels=new LinkedHashMap<String,String>();catalog.template((String)batch.get("template_id")).fields().forEach(field->labels.put(field.path("key").asText(),field.path("label").asText()));result.put("fieldLabels",labels);
        for(String field:List.of("created","finished","applied")){var value=batch.get(field+"_at");result.put(field+"At",value==null?null:((java.sql.Timestamp)value).toInstant());}result.put("partitions",visiblePartitions(batch));result.put("returnReason",batch.get("return_reason"));result.put("returnedBy",batch.get("returned_by"));result.put("returnedAt",batch.get("returned_at")==null?null:((java.sql.Timestamp)batch.get("returned_at")).toInstant());result.put("canReturn",Set.of("READY","INVALID").contains(batch.get("status"))&&(access.currentUser().isAdmin()||access.currentUser().roles().contains("REVIEWER")));boolean current=currentValidation(batch),canApply=current&&batch.get("status").equals("READY")&&(access.currentUser().isAdmin()||access.currentUser().roles().contains("MAINTAINER"));result.put("canApply",canApply);result.put("blockingReason",canApply?null:batch.get("status").equals("READY")&&!current?REVALIDATION_REASON:batch.get("status").equals("INVALID")?"存在阻断错误，整个批次不能生效":batch.get("status").equals("FAILED")?"后台处理失败":"当前批次尚不可应用");
        boolean finished=Set.of("READY","INVALID","APPLIED","RETURNED").contains(batch.get("status")),verified=sourceScopeVerified(batch);result.put("canDownloadFailedRows",finished&&((Number)batch.get("error_rows")).longValue()>0);result.put("canDownloadSource",finished&&verified&&batch.get("source_path")!=null);result.put("canDownloadFeedback",finished&&verified&&batch.get("feedback_path")!=null);result.put("downloadBlockingReason",!finished?"文件校验尚未完成":!verified?UNVERIFIED_FILE_REASON:batch.get("feedback_path")==null?"该反馈文件尚不可用":null);return result;}
}
