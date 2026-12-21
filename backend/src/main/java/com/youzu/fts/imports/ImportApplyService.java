package com.youzu.fts.imports;

import com.fasterxml.jackson.databind.JsonNode;
import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.common.AuditService;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ImportApplyService {
    private final JdbcTemplate jdbc;private final ImportJson json;private final ImportService imports;private final AccessPolicy access;private final AuditService audit;
    public ImportApplyService(JdbcTemplate jdbc,ImportJson json,ImportService imports,AccessPolicy access,AuditService audit){this.jdbc=jdbc;this.json=json;this.imports=imports;this.access=access;this.audit=audit;}
    @Transactional public Map<String,Object> apply(UUID id,String expectedRevision,boolean overwriteConfirmed){
        var batch=imports.authorized(id,false);access.requireRole("MAINTAINER");
        if(expectedRevision==null||expectedRevision.isBlank()||!expectedRevision.equals(batch.get("expected_revision")))throw stale();
        TreeSet<String> companies=new TreeSet<>();json.read(batch.get("company_ids")).forEach(company->companies.add(company.asText()));
        for(String company:companies)lock("company-data|"+company);
        jdbc.queryForMap("SELECT id FROM fts_import_batch WHERE id=? FOR UPDATE",id);batch=imports.authorized(id,false);
        if(batch.get("status").equals("APPLIED"))return imports.detail(id);
        imports.requireCurrentValidation(batch);
        if(!batch.get("status").equals("READY")||jdbc.queryForObject("SELECT count(*) FROM fts_import_issue WHERE batch_id=? AND severity='ERROR'",Long.class,id)>0)throw new ApiException(409,"BATCH_NOT_READY","批次尚未通过全部阻断校验");
        if(jdbc.queryForObject("SELECT count(*) FROM fts_import_row WHERE batch_id=?",Long.class,id)==0)throw new ApiException(409,"EMPTY_DATA","空批次不能清空现有数据");
        List<JsonNode> partitions=new ArrayList<>();json.read(batch.get("partitions")).forEach(partitions::add);if(partitions.isEmpty())throw new ApiException(409,"MISSING_PARTITIONS","缺少完整替换分区");
        if(imports.requiresOverwriteConfirmation(batch)&&!overwriteConfirmed)throw new ApiException(409,"OVERWRITE_CONFIRMATION_REQUIRED","发现已有数据或文件内重复，请核对明细并确认覆盖更新");
        TreeSet<String> months=new TreeSet<>();List<String> blocked=new ArrayList<>();
        for(var partition:partitions){var key=partition.path("key");String company=company(key),period=period(key);if(period==null)continue;months.add(company+"|"+period);
            if(key.hasNonNull("asOfDate")){var locked=jdbc.queryForList("SELECT period FROM fts_month_state WHERE company_id=? AND period>=? AND status='LOCKED' ORDER BY period",String.class,company,period);for(String month:locked){months.add(company+"|"+month);blocked.add(company+" / "+month);}}
        }
        for(String month:months){lock("month|"+month);String[] split=month.split("\\|",2);jdbc.update("INSERT INTO fts_month_state(company_id,period) VALUES (?,?) ON CONFLICT DO NOTHING",split[0],split[1]);String state=jdbc.queryForObject("SELECT status FROM fts_month_state WHERE company_id=? AND period=? FOR UPDATE",String.class,split[0],split[1]);if(state.equals("LOCKED")&&!blocked.contains(split[0]+" / "+split[1]))blocked.add(split[0]+" / "+split[1]);}
        if(!blocked.isEmpty())throw new ApiException(409,"MONTH_LOCKED","以下期间已锁定，请先重开后再应用："+String.join("、",blocked));
        partitions.sort(Comparator.comparing(partition->partition.path("keyHash").asText()));for(var partition:partitions)lock("partition|"+partition.path("keyHash").asText());
        String dataset=(String)batch.get("dataset");List<Map<String,Object>> created=new ArrayList<>();
        for(var preview:partitions){String hash=preview.path("keyHash").asText();var key=preview.path("key");var current=jdbc.queryForList("SELECT * FROM fts_data_partition WHERE key_hash=? FOR UPDATE",hash);UUID partitionId;
            if(current.isEmpty()){if(preview.path("revision").asLong()!=0||!preview.path("activeVersionId").isNull())throw stale();partitionId=UUID.randomUUID();jdbc.update("INSERT INTO fts_data_partition(id,dataset,company_id,partition_key,key_hash,ledger,period,as_of_date,fund_id,reference_set_id) VALUES (?,?,?,?::jsonb,?,?,?,?::date,?,?)",partitionId,dataset,company(key),key.toString(),hash,value(key,"ledger"),value(key,"period"),value(key,"asOfDate"),value(key,"fundId"),value(key,"referenceSetId"));}
            else {var saved=current.getFirst();String active=saved.get("active_version_id")==null?null:saved.get("active_version_id").toString();if(((Number)saved.get("revision")).longValue()!=preview.path("revision").asLong()||!java.util.Objects.equals(active,value(preview,"activeVersionId")))throw stale();partitionId=(UUID)saved.get("id");}
            UUID version=UUID.nameUUIDFromBytes((id+"|"+hash).getBytes(StandardCharsets.UTF_8));jdbc.update("INSERT INTO fts_partition_version(id,partition_id,batch_id,row_count) VALUES (?,?,?,?)",version,partitionId,id,preview.path("rowCount").asLong());
            project(dataset,id,key,version);created.add(Map.of("partitionId",partitionId,"versionId",version));
        }
        if(Set.of("account_chart","fund_master").contains(dataset))applyReferenceSet(dataset,id);
        for(var version:created)jdbc.update("UPDATE fts_data_partition SET active_version_id=?,revision=revision+1,updated_at=now() WHERE id=?",version.get("versionId"),version.get("partitionId"));
        access.requireCompanies(companies);access.requireModule((String)batch.get("module"));access.requireModule("imports");
        jdbc.update("UPDATE fts_import_batch SET status='APPLIED',stage='APPLIED',applied_at=now() WHERE id=?",id);
        audit.record("IMPORT_APPLIED","imports",null,"import",id.toString(),Map.of("partitions",created,"expectedRevision",expectedRevision,"overwriteConfirmed",overwriteConfirmed));return imports.detail(id);
    }
    private void project(String dataset,UUID batch,JsonNode key,UUID version){
        String amountField=switch(dataset){case "expense","revenue_cost","investment_pnl","investment_balance"->"amount";case "investment_position","fund_position"->"carryingValue";case "fund_project","fund_valuation"->"heldValue";case "fund_round"->"investmentCost";default->null;};
        String amount=amountField==null?"NULL":"NULLIF(normalized_values->>'"+amountField+"','')::numeric";
        String original=dataset.equals("investment_balance")?"NULLIF(normalized_values->>'closingBalance','')::numeric":"NULLIF(normalized_values->>'originalAmount','')::numeric";
        int inserted=jdbc.update("""
            INSERT INTO fts_data_row(id,dataset,company_id,ledger,period,as_of_date,currency,original_currency,
              account_code,account_name,counterparty_id,counterparty_name,project_id,project_name,department_id,department_name,fund_id,category,
              amount,original_amount,fx_rate,unit,values_json,source_values_json,batch_id,sheet_name,row_number,partition_version_id)
            SELECT id,?,company_id,normalized_values->>'ledger',normalized_values->>'period',NULLIF(normalized_values->>'asOfDate','')::date,
              COALESCE(normalized_values->>'amountCurrency',normalized_values->>'currency'),normalized_values->>'currency',
              normalized_values->>'accountCode',normalized_values->>'accountName',normalized_values->>'counterpartyId',normalized_values->>'counterpartyName',
              normalized_values->>'projectId',normalized_values->>'projectName',normalized_values->>'departmentId',normalized_values->>'departmentName',
              normalized_values->>'fundId',COALESCE(normalized_values->>'category',normalized_values->>'fundCategory',normalized_values->>'accountType'),
            """+amount+","+original+",NULLIF(normalized_values->>'fxRate','')::numeric,normalized_values->>'unit',normalized_values,raw_values->'values',batch_id,sheet_name,row_number,? FROM fts_import_row WHERE batch_id=? AND partition_key=?::jsonb AND NOT has_errors",dataset,version,batch,key.toString());
        if(inserted==0)throw new ApiException(409,"EMPTY_PARTITION","空分区不能替换已有版本");
    }
    private void applyReferenceSet(String dataset,UUID batch){boolean account=dataset.equals("account_chart");String type=account?"accounts":"funds",idField=account?"accountCode":"fundId",nameField=account?"accountName":"fundName";
        var staged=jdbc.queryForList("SELECT company_id,normalized_values FROM fts_import_row WHERE batch_id=? ORDER BY company_id,normalized_values->>?",batch,idField);
        if(account)staged.stream().map(row->(String)row.get("company_id")).distinct().forEach(company->lock("account-graph|"+company));
        retireRemovedReferences(dataset,type,idField,batch,staged);
        for(var row:staged){String company=(String)row.get("company_id");var values=json.read(row.get("normalized_values"));String record=values.path(idField).asText();lock(type+"|"+company+"|"+record);int version=jdbc.queryForObject("SELECT COALESCE(max(version),0)+1 FROM fts_master_record WHERE type=? AND company_id=? AND record_id=?",Integer.class,type,company,record);
            Map<String,Object> data=new LinkedHashMap<>();values.fields().forEachRemaining(entry->data.put(entry.getKey(),entry.getValue()));data.put("sourceBatchId",batch.toString());data.put("active",true);if(account)data.put("parentId",value(values,"parentAccountCode"));String name=value(values,nameField);if(name==null||name.isBlank())name=record;
            jdbc.update("INSERT INTO fts_master_record(id,type,record_id,company_id,version,name,data,reason,created_by) VALUES (?,?,?,?,?,?,?::jsonb,?,?)",UUID.randomUUID(),type,record,company,version,name,json.write(data),"固定模板参考集应用："+batch,access.currentUser().id());
        }
    }
    private void retireRemovedReferences(String dataset,String type,String idField,UUID batch,List<Map<String,Object>> staged){
        Map<String,Set<String>> replacements=new LinkedHashMap<>();for(var row:staged){var values=json.read(row.get("normalized_values"));replacements.computeIfAbsent(row.get("company_id")+"|"+values.path("referenceSetId").asText(),key->new TreeSet<>()).add(values.path(idField).asText());}
        for(var replacement:replacements.entrySet()){String[] scope=replacement.getKey().split("\\|",2);for(var previous:jdbc.queryForList("SELECT * FROM (SELECT DISTINCT ON(record_id) * FROM fts_master_record WHERE type=? AND company_id=? ORDER BY record_id,version DESC) latest WHERE data->>'referenceSetId'=? AND jsonb_exists(data,'sourceBatchId') AND data->>'active'='true' ORDER BY record_id",type,scope[0],scope[1])){
            String record=(String)previous.get("record_id");if(replacement.getValue().contains(record))continue;
            long other=jdbc.queryForObject("SELECT count(*) FROM fts_data_row d JOIN fts_data_partition p ON p.active_version_id=d.partition_version_id WHERE d.dataset=? AND d.company_id=? AND d.values_json->>?=? AND p.reference_set_id<>?",Long.class,dataset,scope[0],idField,record,scope[1]);if(other>0)continue;
            lock(type+"|"+scope[0]+"|"+record);var data=(com.fasterxml.jackson.databind.node.ObjectNode)json.read(previous.get("data"));data.put("active",false);data.put("retiredByBatchId",batch.toString());
            jdbc.update("INSERT INTO fts_master_record(id,type,record_id,company_id,version,name,data,reason,created_by) VALUES (?,?,?,?,?,?,?::jsonb,?,?)",UUID.randomUUID(),type,record,scope[0],((Number)previous.get("version")).intValue()+1,previous.get("name"),data.toString(),"参考集替换移除："+batch,access.currentUser().id());
        }}
    }
    private void lock(String key){jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",Object.class,key);}
    private static String value(JsonNode node,String key){return node.hasNonNull(key)?node.path(key).asText():null;}
    private static String company(JsonNode key){String value=value(key,"companyId");return value==null?value(key,"reportingCompanyId"):value;}
    private static String period(JsonNode key){String value=value(key,"period");if(value!=null)return value;String asOf=value(key,"asOfDate");return asOf==null?null:asOf.substring(0,7);}
    private static ApiException stale(){return new ApiException(409,"STALE_REVISION","分区版本已改变或预览令牌无效，请重新校验后再应用");}
}
