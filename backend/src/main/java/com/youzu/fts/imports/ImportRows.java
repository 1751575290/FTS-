package com.youzu.fts.imports;

import com.youzu.fts.imports.ImportValidation.Issue;
import com.youzu.fts.imports.ImportValidation.Row;
import com.youzu.fts.jobs.JobContext;
import com.youzu.fts.common.ApiException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class ImportRows {
    private final JdbcTemplate jdbc;private final ImportJson json;
    public ImportRows(JdbcTemplate jdbc,ImportJson json){this.jdbc=jdbc;this.json=json;}
    public void append(JobContext context,List<Row> rows){if(rows.isEmpty())return;context.inLeaseTransaction(()->{
        List<Object[]> values=new ArrayList<>();List<Issue> issues=new ArrayList<>();
        for(Row row:rows){UUID id=UUID.nameUUIDFromBytes((context.resourceId()+"|"+row.sheet()+"|"+row.row()).getBytes(StandardCharsets.UTF_8));
            values.add(new Object[]{id,context.resourceId(),row.sheet(),row.row(),json.write(Map.of("values",row.sourceValues(),"cells",row.cells())),json.write(row.normalizedValues()),row.companyId(),row.partition()==null?null:json.write(row.partition()),row.hash(),row.hasErrors(),row.hasWarnings()});issues.addAll(row.issues());}
        int[] inserted=jdbc.batchUpdate("INSERT INTO fts_import_row(id,batch_id,sheet_name,row_number,raw_values,normalized_values,company_id,partition_key,row_hash,has_errors,has_warnings) VALUES (?,?,?,?,?::jsonb,?::jsonb,?,?::jsonb,?,?,?) ON CONFLICT(batch_id,sheet_name,row_number) DO NOTHING",values);
        for(int i=0;i<inserted.length;i++)if(inserted[i]!=1){var value=values.get(i);boolean identical=Boolean.TRUE.equals(jdbc.queryForObject("SELECT raw_values=?::jsonb AND normalized_values=?::jsonb AND company_id IS NOT DISTINCT FROM ? AND partition_key IS NOT DISTINCT FROM ?::jsonb AND row_hash=? AND has_errors=? AND has_warnings=? FROM fts_import_row WHERE id=?",Boolean.class,value[4],value[5],value[6],value[7],value[8],value[9],value[10],value[0]));if(!identical)throw new ApiException(409,"IMMUTABLE_ROW_CONFLICT","重试内容与已保存来源行不一致，已阻止修改原始记录");}
        insertIssues(context.resourceId(),issues);
        int last=rows.getLast().row();jdbc.update("UPDATE fts_import_batch SET status='PARSING',stage='PARSING',progress=LEAST(70,? / 1500) WHERE id=?",last,context.resourceId());
        context.checkpoint(json.read(json.write(Map.of("stage","PARSING","parsedThrough",last))));return null;
    });}
    public void insertIssues(UUID batch,List<Issue> issues){if(issues.isEmpty())return;jdbc.batchUpdate("INSERT INTO fts_import_issue(id,batch_id,severity,code,sheet_name,row_number,column_number,field,label,source_value,message,suggestion) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(batch_id,sheet_name,row_number,column_number,code) DO NOTHING",issues.stream().map(issue->new Object[]{UUID.randomUUID(),batch,issue.severity(),issue.code(),issue.sheet(),issue.row(),issue.column(),issue.field(),issue.label(),issue.sourceValue(),issue.message(),issue.suggestion()}).toList());}
    public List<Map<String,Object>> previewPartitions(UUID batch){List<Map<String,Object>> result=new ArrayList<>();
        for(var row:jdbc.queryForList("SELECT partition_key::text key,count(*) count FROM fts_import_row WHERE batch_id=? AND partition_key IS NOT NULL GROUP BY partition_key ORDER BY partition_key::text",batch)){
            var key=json.read(row.get("key"));String hash=ImportJson.hash(key.toString());var current=jdbc.queryForList("SELECT id,revision,active_version_id FROM fts_data_partition WHERE key_hash=?",hash);Map<String,Object> item=new LinkedHashMap<>();
            item.put("key",key);item.put("keyHash",hash);item.put("rowCount",row.get("count"));item.put("revision",current.isEmpty()?0:current.getFirst().get("revision"));item.put("activeVersionId",current.isEmpty()?null:current.getFirst().get("active_version_id"));result.add(item);
        }return result;
    }
}
