package com.youzu.fts.imports;

import com.fasterxml.jackson.databind.JsonNode;
import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.auth.AccountService;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.datasets.DatasetCatalog;
import com.youzu.fts.jobs.JobContext;
import com.youzu.fts.jobs.JobHandler;
import com.youzu.fts.storage.SourceStorage;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class ImportJobHandler implements JobHandler {
    private final JdbcTemplate jdbc;private final DatasetCatalog catalog;private final SourceStorage storage;private final WorkbookRows reader;private final ImportValidation validation;private final ImportRows rows;private final ImportJson json;private final AccountService accounts;private final AccessPolicy access;private final FeedbackWorkbook feedback;
    private final ImportApplyService apply;
    public ImportJobHandler(JdbcTemplate jdbc,DatasetCatalog catalog,SourceStorage storage,WorkbookRows reader,ImportValidation validation,ImportRows rows,ImportJson json,AccountService accounts,AccessPolicy access,FeedbackWorkbook feedback,ImportApplyService apply){this.jdbc=jdbc;this.catalog=catalog;this.storage=storage;this.reader=reader;this.validation=validation;this.rows=rows;this.json=json;this.accounts=accounts;this.access=access;this.feedback=feedback;this.apply=apply;}
    @Override public String type(){return "IMPORT";}
    @Override public void onFailure(JobContext context,Throwable failure,boolean exhausted){context.inLeaseTransaction(()->{jdbc.update("UPDATE fts_import_batch SET status=?,stage=?,failure_code=?,failure_message=?,finished_at=CASE WHEN ? THEN now() ELSE NULL END WHERE id=? AND status NOT IN ('READY','INVALID','APPLIED','RETURNED')",exhausted?"FAILED":"QUEUED",exhausted?"FAILED":"RETRYING",failure instanceof ApiException api?api.code():"SYSTEM_FAILURE",exhausted?"后台处理失败且重试已耗尽，请联系管理员或创建修订批次":"后台处理被中断，正在重试",exhausted,context.resourceId());return null;});}
    @Override public void handle(JobContext context) throws Exception {
        var batch=jdbc.queryForMap("SELECT * FROM fts_import_batch WHERE id=?",context.resourceId());if(Set.of("READY","INVALID","APPLIED","RETURNED").contains(batch.get("status")))return;
        var definition=catalog.template((String)batch.get("template_id"));var user=accounts.loadCurrentUser(context.ownerId());access.requireModule(user,"imports");access.requireModule(user,definition.module());
        JsonNode snapshot=context.inLeaseTransaction(()->{var snapshots=jdbc.queryForList("SELECT payload FROM fts_import_reference_snapshot WHERE batch_id=?",context.resourceId());if(!snapshots.isEmpty())return json.read(snapshots.getFirst().get("payload"));var captured=validation.snapshot(user,definition.id());jdbc.update("INSERT INTO fts_import_reference_snapshot(batch_id,payload,snapshot_hash) VALUES (?,?::jsonb,?)",context.resourceId(),captured.toString(),ImportJson.hash(captured.toString()));return captured;});
        var source=storage.verify((String)batch.get("source_path"),(String)batch.get("source_sha256"),((Number)batch.get("source_size")).longValue());JsonNode supplied=json.read(batch.get("supplied_context"));List<ImportValidation.Issue> global=new ArrayList<>();Map<String,String> metadata=new LinkedHashMap<>();Set<String> chartCodes=new HashSet<>();boolean[] validHeader={false};boolean[] legacy={false};int[] count={0},headers={0};var helpers=new TemplateWorkbookLayout.Helpers(definition);
        try {
            if(ExpenseSourceLayout.parse(source,definition,reader,validation,rows,context,supplied,snapshot)) {
                storage.verify((String)batch.get("source_path"),(String)batch.get("source_sha256"),((Number)batch.get("source_size")).longValue());
                finish(context,definition.manifest(),WorkbookEvidence.hasUnmappedFeatures(source),null);return;
            }
            if(RevenueSourceLayout.parse(source,definition,reader,validation,rows,context,supplied,snapshot)) {
                storage.verify((String)batch.get("source_path"),(String)batch.get("source_sha256"),((Number)batch.get("source_size")).longValue());
                // Auxiliary sheets are retained in the immutable original but never treated as authorized facts.
                finish(context,definition.manifest(),true,null);return;
            }
            var sheetNames=reader.read(source,name->Set.of("数据","_fts_metadata","说明","示例").contains(name),(sheet,row,cells)->{
                if(sheet.equals("_fts_metadata")){if(!readMetadata(definition,row,cells,metadata,global))legacy[0]=true;return;}
                if(!sheet.equals("数据")){helpers.accept(sheet,row,cells);return;}
                if(row==1){headers[0]++;validHeader[0]=headers[0]==1&&TemplateWorkbookLayout.literalRow(1,cells,TemplateWorkbookLayout.headers(definition));if(!validHeader[0])ImportValidation.issue(global,"HEADER_MISMATCH",sheet,1,1,"","",null,"固定字段名称、文字表头或单元格坐标不匹配","使用该版本模板，不添加公式、不移动或重复字段");}
                else if(cells.stream().anyMatch(cell->ImportValidation.present(cell.value())||cell.formula()!=null)){count[0]++;if(definition.id().equals("account_chart"))validation.indexChartReference(chartCodes,definition,sheet,row,cells,supplied);}
            });
            if(!validHeader[0]&&global.isEmpty())ImportValidation.issue(global,"MISSING_HEADER","数据",1,1,"","",null,"数据页或表头缺失","使用完整固定模板");
            if(!definition.manifest().path("id").asText().equals(metadata.get("templateId"))||!String.valueOf(definition.version()).equals(metadata.get("templateVersion")))ImportValidation.issue(global,"TEMPLATE_METADATA","_fts_metadata",1,1,"","",null,"模板元数据与选择版本不一致","下载并使用正确版本模板");
            boolean legacyLayout="UNVERIFIED_IMPORT_METADATA".equals(metadata.get("lineageTrust"))&&"legacy-v1".equals(metadata.get("normalizationRuleVersion"));
            for(String sheet:helpers.invalidSheets(sheetNames,legacyLayout)){legacy[0]=true;scopeIssue(global,sheet,1,"辅助页内容不等于该版本固定模板，未推测其中的公司范围");}
            if(WorkbookEvidence.hasUnmappedFeatures(source)){legacy[0]=true;scopeIssue(global,"",0,"工作簿包含未核验的批注、图形、链接或其他附属内容");}
            legacy[0]=legacy[0]||metadata.keySet().stream().anyMatch(key->!Set.of("templateId","templateVersion").contains(key))||sheetNames.stream().anyMatch(name->!Set.of("数据","_fts_metadata","说明","示例").contains(name));
            if(count[0]==0)ImportValidation.issue(global,"EMPTY_DATA","数据",2,1,"","",null,"没有数据行，空文件不能清空现有版本","提供待替换分区的完整数据");
            context.inLeaseTransaction(()->{rows.insertIssues(context.resourceId(),global);jdbc.update("UPDATE fts_import_batch SET status='PARSING',stage='PARSING',total_rows=? WHERE id=?",count[0],context.resourceId());return null;});
            if(validHeader[0]){
                Set<String> seen=new HashSet<>();List<ImportValidation.Row> chunk=new ArrayList<>(250);
                int parsedThrough=context.checkpoint().path("parsedThrough").asInt(1);
                reader.read(source,name->name.equals("数据"),(sheet,row,cells)->{if(row<=1||cells.stream().noneMatch(cell->ImportValidation.present(cell.value())||cell.formula()!=null))return;var validated=validation.validate(definition,sheet,row,cells,supplied,snapshot,chartCodes,seen);if(row<=parsedThrough)return;chunk.add(validated);if(chunk.size()==250){rows.append(context,chunk);chunk.clear();}});rows.append(context,chunk);
            }
            context.inLeaseTransaction(()->{jdbc.update("UPDATE fts_import_batch SET status='VALIDATING',stage='FEEDBACK',progress=85 WHERE id=?",context.resourceId());return null;});
            String feedbackKey=validHeader[0]&&!legacy[0]?feedback.create(source,context):null;storage.verify((String)batch.get("source_path"),(String)batch.get("source_sha256"),((Number)batch.get("source_size")).longValue());finish(context,definition.manifest(),legacy[0],feedbackKey);
        } catch(ApiException invalid) {
            if(invalid.status()!=422)throw invalid;
            context.inLeaseTransaction(()->{rows.insertIssues(context.resourceId(),List.of(new ImportValidation.Issue("ERROR",invalid.code(),"",0,0,"","",null,invalid.getMessage(),"按限制重新生成固定模板")));return null;});finish(context,definition.manifest(),true,null);
        }
    }
    private boolean readMetadata(com.youzu.fts.datasets.DatasetCatalog.Definition definition,int row,List<WorkbookRows.Cell> cells,Map<String,String> metadata,List<ImportValidation.Issue> issues){
        if(cells.stream().noneMatch(cell->ImportValidation.present(cell.value())||cell.formula()!=null))return true;
        var keys=cells.stream().filter(cell->cell.column()==1).toList();var values=cells.stream().filter(cell->cell.column()==2).toList();
        boolean invalid=keys.size()!=1||values.size()!=1||cells.stream().anyMatch(cell->cell.formula()!=null||cell.column()>2&&(ImportValidation.present(cell.value())||cell.formula()!=null));
        if(!invalid){String key=keys.getFirst().value(),value=values.getFirst().value();invalid=!ImportValidation.present(key)||!ImportValidation.present(value)||metadata.containsKey(key)||!TemplateWorkbookLayout.literalRow(row,cells,List.of(key,value));if(!invalid)metadata.put(key,value);}
        if(invalid){ImportValidation.issue(issues,"TEMPLATE_METADATA","_fts_metadata",row,1,"","",null,"模板元数据必须在A/B列使用唯一键与值，不允许公式","使用未修改的版本化模板元数据");return false;}
        if(!TemplateWorkbookLayout.allowedMetadata(definition,keys.getFirst().value(),values.getFirst().value())){scopeIssue(issues,"_fts_metadata",row,"元数据包含未核验的键或内容，未推测其公司范围");return false;}
        return true;
    }
    private void scopeIssue(List<ImportValidation.Issue> issues,String sheet,int row,String reason){ImportValidation.issue(issues,"SOURCE_SCOPE_UNVERIFIED",sheet,row,1,"","",null,reason,"原件完整保留；使用下载的固定模板只填写数据页，移除未核验附属内容后重新上传；可查看结构化问题列表");}
    private void finish(JobContext context,JsonNode manifest,boolean legacy,String feedbackKey){context.inLeaseTransaction(()->{
        long errors=jdbc.queryForObject("SELECT count(*) FROM fts_import_issue WHERE batch_id=? AND severity='ERROR'",Long.class,context.resourceId());
        var stats=jdbc.queryForMap("SELECT count(*) total,count(*) FILTER(WHERE has_errors) errors,count(*) FILTER(WHERE has_warnings) warnings,count(*) FILTER(WHERE company_id IS NULL) unknowns FROM fts_import_row WHERE batch_id=?",context.resourceId());
        var companies=jdbc.queryForList("SELECT DISTINCT company_id FROM fts_import_row WHERE batch_id=? AND company_id IS NOT NULL ORDER BY company_id",String.class,context.resourceId());var partitions=rows.previewPartitions(context.resourceId());
        boolean verified=!legacy&&((Number)stats.get("unknowns")).longValue()==0&&((Number)stats.get("total")).longValue()>0;
        String snapshotHash=jdbc.queryForObject("SELECT snapshot_hash FROM fts_import_reference_snapshot WHERE batch_id=?",String.class,context.resourceId());
        String expected=ImportJson.hash(context.resourceId()+"|"+json.write(partitions)+"|"+snapshotHash);
        boolean autoApply=jdbc.queryForObject("""
            UPDATE fts_import_batch SET status=?,stage='FINISHED',progress=100,total_rows=?,valid_rows=?,
                error_rows=?,warning_rows=?,company_ids=?::jsonb,partitions=?::jsonb,expected_revision=?,
                validation_context=?::jsonb,feedback_path=?,failure_code=NULL,failure_message=NULL,finished_at=now()
            WHERE id=? RETURNING COALESCE(supplied_context->>'autoApplyNew'='true',false)
            """,Boolean.class,errors>0?"INVALID":"READY",stats.get("total"),((Number)stats.get("total")).longValue()-((Number)stats.get("errors")).longValue(),stats.get("errors"),stats.get("warnings"),json.write(companies),json.write(partitions),expected,json.write(Map.of("ruleVersion","fixed-import-v1","templateHash",ImportJson.hash(manifest.toString()),"referenceSnapshotHash",snapshotHash,"scopePolicyVersion",TemplateWorkbookLayout.SCOPE_POLICY_VERSION,"sourceScopeVerified",verified,"legacyEvidenceUnverified",legacy)),feedbackKey,context.resourceId());
        // Complete both steps under one job lease. The browser only observes terminal states.
        if(autoApply && errors==0 && verified) {
            try {
                apply.applyNew(context.resourceId(),expected,context.ownerId());
            } catch(ApiException blocked) {
                if(!"OVERWRITE_CONFIRMATION_REQUIRED".equals(blocked.code()))
                    jdbc.update("UPDATE fts_import_batch SET failure_code=?,failure_message=? WHERE id=?",
                        blocked.code(),blocked.getMessage(),context.resourceId());
            }
        }
        return null;
    });}
}
