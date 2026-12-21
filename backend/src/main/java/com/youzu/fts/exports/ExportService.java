package com.youzu.fts.exports;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.common.AuditService;
import com.youzu.fts.common.Paging;
import com.youzu.fts.datasets.DataQuery;
import com.youzu.fts.datasets.DatasetCatalog;
import com.youzu.fts.datasets.QueryScope;
import com.youzu.fts.datasets.QueryService;
import com.youzu.fts.jobs.JobQueue;
import com.youzu.fts.storage.SourceStorage;
import java.io.IOException;
import java.nio.file.Path;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ExportService {
    private final JdbcTemplate jdbc;private final AccessPolicy access;private final DatasetCatalog catalog;private final QueryScope scopes;private final QueryService queries;private final JobQueue jobs;private final SourceStorage storage;private final AuditService audit;private final ObjectMapper mapper;private final Clock clock;
    public ExportService(JdbcTemplate jdbc,AccessPolicy access,DatasetCatalog catalog,QueryScope scopes,QueryService queries,JobQueue jobs,SourceStorage storage,AuditService audit,ObjectMapper mapper,Clock clock){this.jdbc=jdbc;this.access=access;this.catalog=catalog;this.scopes=scopes;this.queries=queries;this.jobs=jobs;this.storage=storage;this.audit=audit;this.mapper=mapper;this.clock=clock;}
    @Transactional(readOnly=true)
    public Map<String,Object> list(String status,Paging paging) {
        var owner=access.currentUser();
        if(status!=null && !status.isBlank() && !Set.of("QUEUED","RUNNING","READY","FAILED").contains(status))
            throw new ApiException(400,"INVALID_EXPORT_STATUS","导出状态无效");
        // Apply the complete current scope before both count and pagination, not after a page is read.
        String where="""
            FROM fts_export e WHERE e.owner_id=?
            AND EXISTS (SELECT 1 FROM fts_user_module m WHERE m.user_id=e.owner_id AND m.module=e.module)
            AND NOT EXISTS (
                SELECT 1 FROM jsonb_array_elements_text(e.company_ids) c(company_id)
                WHERE NOT EXISTS (SELECT 1 FROM fts_user_company uc WHERE uc.user_id=e.owner_id AND uc.company_id=c.company_id)
            )
            AND (e.query->>'releaseId' IS NULL OR (
                EXISTS (SELECT 1 FROM fts_user_module m WHERE m.user_id=e.owner_id AND m.module='releases')
                AND EXISTS (SELECT 1 FROM fts_month_release r JOIN fts_user_company uc ON uc.company_id=r.company_id
                            WHERE r.id::text=e.query->>'releaseId' AND uc.user_id=e.owner_id)
            ))
            AND NOT EXISTS (
                SELECT 1 FROM jsonb_array_elements(e.version_manifest->'partitions') entry
                WHERE NOT EXISTS (
                    SELECT 1 FROM fts_partition_version v JOIN fts_data_partition p ON p.id=v.partition_id
                    JOIN fts_user_company uc ON uc.company_id=p.company_id AND uc.user_id=e.owner_id
                    WHERE v.id::text=entry->>'versionId' AND p.dataset=e.dataset
                )
            )
            """;
        var args=new ArrayList<Object>();args.add(owner.id());
        if(status!=null && !status.isBlank()){where+=" AND e.status=?";args.add(status);}
        long total=jdbc.queryForObject("SELECT count(*) "+where,Long.class,args.toArray());
        args.add(paging.pageSize());args.add(paging.offset());
        var ids=jdbc.queryForList("SELECT e.id "+where+" ORDER BY e.created_at DESC,e.id DESC LIMIT ? OFFSET ?",UUID.class,args.toArray());
        // Reuse detail's version and download authorization; no filesystem paths or saved queries leave the server.
        var items=ids.stream().map(this::detail).toList();
        return Map.of("items",items,"total",total,"page",paging.page(),"pageSize",paging.pageSize());
    }
    @Transactional public Map<String,Object> create(String dataset,DataQuery query){
        var owner=access.currentUser();var definition=catalog.dataset(dataset);var selection=scopes.resolveAs(owner.id(),dataset,query,null);var summary=queries.queryAs(owner.id(),dataset,query,selection.versionIds());
        ObjectNode queryJson=mapper.valueToTree(query);queryJson.set("companyIds",mapper.valueToTree(selection.companyIds()));UUID id=UUID.randomUUID();String filename="FTS-"+dataset+"-"+id+".xlsx";
        Map<String,Object> manifest=new LinkedHashMap<>();manifest.put("partitions",selection.partitions());manifest.put("version",selection.fingerprint());manifest.put("totalsByCurrency",summary.get("totalsByCurrency"));manifest.put("createdAt",clock.instant().toString());
        jdbc.update("INSERT INTO fts_export(id,owner_id,dataset,module,query,version_manifest,company_ids,status,total_rows,filename) VALUES (?,?,?,?,?::jsonb,?::jsonb,?::jsonb,'QUEUED',?,?)",id,owner.id(),dataset,definition.module(),queryJson.toString(),json(manifest),json(selection.companyIds()),((Number)summary.get("total")).longValue(),filename);jobs.enqueue("EXPORT",id,owner.id());audit.record("EXPORT_QUEUED",definition.module(),selection.companyIds().size()==1?selection.companyIds().getFirst():null,"export",id.toString(),Map.of("dataset",dataset,"version",selection.fingerprint()));return detail(id);
    }
    public Map<String,Object> detail(UUID id){var row=authorized(id);var result=new LinkedHashMap<String,Object>();result.put("id",row.get("id"));result.put("dataset",row.get("dataset"));result.put("status",row.get("status"));result.put("totalRows",row.get("total_rows"));result.put("progress",row.get("progress"));result.put("createdAt",((Timestamp)row.get("created_at")).toInstant());result.put("finishedAt",row.get("finished_at")==null?null:((Timestamp)row.get("finished_at")).toInstant());result.put("filename",row.get("filename"));result.put("error",row.get("error"));result.put("canDownload",row.get("status").equals("READY")&&row.get("file_path")!=null);return result;}
    public record Download(Path path,String filename){}
    public Download download(UUID id)throws IOException{var row=authorized(id);if(!row.get("status").equals("READY") || row.get("file_path")==null)throw new ApiException(409,"EXPORT_NOT_READY","导出文件尚未就绪");return new Download(storage.load(row.get("file_path").toString()),row.get("filename").toString());}
    private Map<String,Object> authorized(UUID id){var owner=access.currentUser();var rows=jdbc.queryForList("SELECT * FROM fts_export WHERE id=? AND owner_id=?",id,owner.id());if(rows.isEmpty())throw new ApiException(404,"EXPORT_NOT_FOUND","导出任务不存在");var row=rows.getFirst();access.requireModule(row.get("module").toString());var companies=new ArrayList<String>();read(row.get("company_ids")).forEach(company->companies.add(company.asText()));access.requireCompanies(companies);scopes.resolveAs(owner.id(),row.get("dataset").toString(),query(row.get("query")),versions(read(row.get("version_manifest"))));return row;}
    DataQuery query(Object json){try{return mapper.treeToValue(read(json),DataQuery.class);}catch(Exception error){throw new ApiException(500,"INVALID_EXPORT","保存的导出查询无法读取");}}
    static List<UUID> versions(JsonNode manifest){var result=new ArrayList<UUID>();manifest.path("partitions").forEach(part->result.add(UUID.fromString(part.path("versionId").asText())));return result.stream().distinct().toList();}
    JsonNode read(Object value){try{return mapper.readTree(value.toString());}catch(Exception error){throw new IllegalStateException(error);}}
    private String json(Object value){try{return mapper.writeValueAsString(value);}catch(Exception error){throw new IllegalStateException(error);}}
}
