package com.youzu.fts.imports;

import com.youzu.fts.common.ApiException;
import com.youzu.fts.common.PageResponse;
import com.youzu.fts.common.Paging;
import com.youzu.fts.auth.AccessPolicy;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

/** Compares against the versions captured during validation, never a moving active version. */
@Service
public class ImportPreviewService {
    private final ImportService imports;
    private final NamedParameterJdbcTemplate jdbc;
    private final ImportJson json;
    private final AccessPolicy access;
    public ImportPreviewService(ImportService imports,NamedParameterJdbcTemplate jdbc,ImportJson json,AccessPolicy access){
        this.imports=imports;this.jdbc=jdbc;this.json=json;this.access=access;
    }
    private static final String PREVIEW="""
        WITH partitions AS (SELECT p FROM fts_import_batch b, jsonb_array_elements(b.partitions) p WHERE b.id=:id),
        duplicates AS (SELECT row_hash FROM fts_import_row WHERE batch_id=:id GROUP BY row_hash HAVING count(*)>1),
        classified AS (
          SELECT r.*, CASE WHEN r.company_id IS NOT NULL AND jsonb_exists(CAST(:companies AS jsonb),r.company_id) THEN p->>'activeVersionId' ELSE NULL END AS previous_version,
            CASE WHEN r.partition_key IS NULL OR r.company_id IS NULL OR NOT jsonb_exists(CAST(:companies AS jsonb),r.company_id) THEN 'UNRESOLVED'
              WHEN EXISTS (SELECT 1 FROM fts_data_row d WHERE d.partition_version_id=(p->>'activeVersionId')::uuid
                AND d.company_id=r.company_id AND d.values_json=r.normalized_values) THEN 'DUPLICATE' ELSE 'NEW' END AS change_type,
            dup.row_hash IS NOT NULL AS file_duplicate, m.message AS master_replacement
          FROM fts_import_row r LEFT JOIN partitions ON p->'key'=r.partition_key
            LEFT JOIN fts_import_issue m ON m.batch_id=r.batch_id AND m.sheet_name=r.sheet_name
                AND m.row_number=r.row_number AND m.code='MASTER_REPLACEMENT'
            LEFT JOIN duplicates dup ON dup.row_hash=r.row_hash WHERE r.batch_id=:id)
        """;
    public PageResponse<Map<String,Object>> preview(UUID id,String sheet,Integer row,String result,String change,Paging paging){
        var batch=imports.authorized(id,true);
        var params=new MapSqlParameterSource().addValue("id",id).addValue("companies",json.write(access.currentUser().companyIds())).addValue("limit",paging.pageSize()).addValue("offset",paging.offset());
        String where=" WHERE true";
        if(sheet!=null&&!sheet.isBlank()){where+=" AND sheet_name=:sheet";params.addValue("sheet",sheet);}
        if(row!=null){if(row<0)throw new ApiException(400,"INVALID_ROW","行号无效");where+=" AND row_number=:row";params.addValue("row",row);}
        if(result!=null&&!result.isBlank())where+=switch(result){case "errors"->" AND has_errors";case "valid"->" AND NOT has_errors";default->throw new ApiException(400,"INVALID_RESULT_FILTER","导入结果筛选无效");};
        if(change!=null&&!change.isBlank())where+=switch(change){case "duplicate"->" AND change_type='DUPLICATE'";case "new"->" AND change_type='NEW' AND master_replacement IS NULL";case "replacement"->" AND (previous_version IS NOT NULL OR master_replacement IS NOT NULL)";case "fileDuplicate"->" AND file_duplicate";default->throw new ApiException(400,"INVALID_CHANGE_FILTER","重复检测筛选无效");};
        long total=jdbc.queryForObject(PREVIEW+" SELECT count(*) FROM classified"+where,params,Long.class);
        var items=new ArrayList<Map<String,Object>>();
        String sql=PREVIEW+"""
            SELECT c.*, (SELECT coalesce(jsonb_agg(jsonb_build_object('code',i.code,'field',i.label,'message',i.message,'suggestion',i.suggestion) ORDER BY i.column_number,i.code),'[]')
              FROM fts_import_issue i WHERE i.batch_id=c.batch_id AND i.sheet_name=c.sheet_name AND i.row_number=c.row_number AND i.severity='ERROR') errors
            FROM classified c
            """+where+" ORDER BY sheet_name,row_number LIMIT :limit OFFSET :offset";
        for(var record:jdbc.queryForList(sql,params)){
            var item=new LinkedHashMap<String,Object>();
            item.put("id",record.get("id"));item.put("sheet",record.get("sheet_name"));item.put("row",record.get("row_number"));
            item.put("sourceValues",json.read(record.get("raw_values")).path("values"));item.put("normalizedValues",json.read(record.get("normalized_values")));
            item.put("hasErrors",record.get("has_errors"));item.put("hasWarnings",record.get("has_warnings"));
            item.put("changeType",record.get("change_type"));item.put("replacesPartition",record.get("previous_version")!=null);
            if(record.get("master_replacement")!=null)item.put("masterReplacement",record.get("master_replacement"));
            item.put("fileDuplicate",record.get("file_duplicate"));item.put("errors",json.read(record.get("errors")));
            item.put("importResult",batch.get("status").equals("APPLIED")?"SUCCESS":Boolean.TRUE.equals(record.get("has_errors"))?"ERROR":"PENDING");
            items.add(item);
        }
        return new PageResponse<>(items,total,paging.page(),paging.pageSize());
    }
    public PageResponse<Map<String,Object>> existing(UUID id,String partition,Paging paging){
        var batch=imports.authorized(id,true);
        var proposedCompanies=new java.util.TreeSet<String>();
        for(var proposed:json.read(batch.get("partitions"))){
            if(partition!=null&&!partition.isBlank()&&!partition.equals(proposed.path("keyHash").asText()))continue;
            var key=proposed.path("key");proposedCompanies.add(key.path("companyId").asText(key.path("reportingCompanyId").asText()));
        }
        access.requireCompanies(proposedCompanies);
        var params=new MapSqlParameterSource().addValue("id",id).addValue("limit",paging.pageSize()).addValue("offset",paging.offset());
        String filter="";
        if(partition!=null&&!partition.isBlank()){filter=" AND p->>'keyHash'=:partition";params.addValue("partition",partition);}
        // A rejected row can retain its proposed partition even when company_id was not verified.
        // Authorize the actual historical versions, not only the import batch's recognized companies.
        String versionSelection="SELECT (p->>'activeVersionId')::uuid FROM fts_import_batch b,jsonb_array_elements(b.partitions) p WHERE b.id=:id"+filter;
        var companies=jdbc.queryForList("SELECT DISTINCT dp.company_id FROM fts_partition_version v JOIN fts_data_partition dp ON dp.id=v.partition_id WHERE v.id IN ("+versionSelection+")",params,String.class);
        access.requireCompanies(companies);
        String from=" FROM fts_data_row d WHERE d.partition_version_id IN (SELECT (p->>'activeVersionId')::uuid FROM fts_import_batch b,jsonb_array_elements(b.partitions) p WHERE b.id=:id"+filter+")";
        long total=jdbc.queryForObject("SELECT count(*)"+from,params,Long.class);
        var items=new ArrayList<Map<String,Object>>();
        for(var row:jdbc.queryForList("SELECT d.*"+from+" ORDER BY d.company_id,d.period,d.sheet_name,d.row_number,d.id LIMIT :limit OFFSET :offset",params)){
            var item=new LinkedHashMap<String,Object>();
            item.put("id",row.get("id"));item.put("sheet",row.get("sheet_name"));item.put("row",row.get("row_number"));
            item.put("sourceValues",json.read(row.get("source_values_json")));item.put("normalizedValues",json.read(row.get("values_json")));
            item.put("batchId",row.get("batch_id"));items.add(item);
        }
        return new PageResponse<>(items,total,paging.page(),paging.pageSize());
    }
}
