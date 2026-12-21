package com.youzu.fts.exports;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.auth.AccountService;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.common.AuditService;
import com.youzu.fts.datasets.DatasetCatalog;
import com.youzu.fts.datasets.QueryScope;
import com.youzu.fts.jobs.JobContext;
import com.youzu.fts.jobs.JobHandler;
import com.youzu.fts.storage.SourceStorage;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class ExportJobHandler implements JobHandler {
    private final JdbcTemplate jdbc;private final DatasetCatalog catalog;private final QueryScope scopes;private final AccountService accounts;private final SourceStorage storage;private final ExportService exports;private final ExportWorkbook workbooks;private final ObjectMapper mapper;private final AuditService audit;
    public ExportJobHandler(JdbcTemplate jdbc,DatasetCatalog catalog,QueryScope scopes,AccountService accounts,SourceStorage storage,ExportService exports,ExportWorkbook workbooks,ObjectMapper mapper,AuditService audit){this.jdbc=jdbc;this.catalog=catalog;this.scopes=scopes;this.accounts=accounts;this.storage=storage;this.exports=exports;this.workbooks=workbooks;this.mapper=mapper;this.audit=audit;}
    @Override public String type(){return "EXPORT";}
    @Override public void onFailure(JobContext context,Throwable failure,boolean exhausted){
        context.inLeaseTransaction(()->{
            jdbc.update("UPDATE fts_export SET status=?,progress=0,error=?,finished_at=CASE WHEN ? THEN now() ELSE NULL END WHERE id=? AND owner_id=? AND status NOT IN ('READY','FAILED')",
                exhausted?"FAILED":"QUEUED",exhausted?"后台导出失败且重试已耗尽，请重新提交":"后台导出被中断，正在重试",exhausted,context.resourceId(),context.ownerId());
            return null;
        });
    }
    @Override public void handle(JobContext context)throws Exception{
        var rows=jdbc.queryForList("SELECT * FROM fts_export WHERE id=? AND owner_id=?",context.resourceId(),context.ownerId());if(rows.isEmpty())throw new IllegalStateException("Export resource does not match its job owner");var export=rows.getFirst();if(export.get("status").equals("READY") || export.get("status").equals("FAILED"))return;
        Path target=null;boolean published=false;
        try {
            var query=exports.query(export.get("query"));var manifest=exports.read(export.get("version_manifest"));var versions=ExportService.versions(manifest);String dataset=export.get("dataset").toString();accounts.loadCurrentUser(context.ownerId());scopes.resolveAs(context.ownerId(),dataset,query,versions);
            context.inLeaseTransaction(()->{jdbc.update("UPDATE fts_export SET status='RUNNING',progress=10,error=NULL WHERE id=?",context.resourceId());return null;});
            target=storage.output("exports",UUID.randomUUID());context.checkpoint(mapper.valueToTree(Map.of("stage","WRITING","attempt",context.attempt(),"output",storage.key(target))));
            long count=workbooks.write(target,context.ownerId(),catalog.dataset(dataset),query,versions,manifest,context);storage.protect(target,true);String key=storage.key(target);
            context.inLeaseTransaction(()->{scopes.resolveAs(context.ownerId(),dataset,query,versions);jdbc.update("UPDATE fts_export SET status='READY',total_rows=?,progress=100,file_path=?,error=NULL,finished_at=now() WHERE id=?",count,key,context.resourceId());audit.append(context.ownerId(),"EXPORT_READY",export.get("module").toString(),null,"export",context.resourceId().toString(),Map.of("dataset",dataset,"totalRows",count));return null;});published=true;
        }catch(ApiException denied){if(denied.status()==401 || denied.status()==403 || denied.status()==400){context.inLeaseTransaction(()->{jdbc.update("UPDATE fts_export SET status='FAILED',error='当前权限或查询状态不再允许导出，请重新提交',finished_at=now() WHERE id=?",context.resourceId());return null;});return;}throw denied;
        }finally{if(target!=null&&!published)Files.deleteIfExists(target);}
    }
}
