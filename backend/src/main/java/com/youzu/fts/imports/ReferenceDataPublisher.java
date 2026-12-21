package com.youzu.fts.imports;

import com.fasterxml.jackson.databind.JsonNode;
import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ReferenceDataPublisher {
    private final JdbcTemplate jdbc;
    private final ImportJson json;
    private final AccessPolicy access;
    public ReferenceDataPublisher(JdbcTemplate jdbc,ImportJson json,AccessPolicy access){this.jdbc=jdbc;this.json=json;this.access=access;}
    @Transactional(propagation=Propagation.MANDATORY)
    public void imported(String dataset,UUID batch,UUID actorId){
        var snapshot=json.read(jdbc.queryForObject("SELECT payload FROM fts_import_reference_snapshot WHERE batch_id=?",String.class,batch));
        publish(dataset,batch,actorId,snapshot.path("masters"),jdbc.queryForList("SELECT company_id,normalized_values,batch_id FROM fts_import_row WHERE batch_id=? ORDER BY company_id,normalized_values->>'accountCode',normalized_values->>'fundId'",batch));
    }
    @Transactional(propagation=Propagation.MANDATORY)
    public void restore(String dataset,UUID record){
        // A restore is authorized against current partition revisions, not the original upload preview.
        publish(dataset,record,access.currentUser().id(),null,jdbc.queryForList("SELECT d.company_id,d.values_json AS normalized_values,d.batch_id FROM fts_dataset_version_part m JOIN fts_data_row d ON d.partition_version_id=m.version_id WHERE m.record_id=? ORDER BY d.company_id,d.values_json->>'accountCode',d.values_json->>'fundId'",record));
    }
    private void publish(String dataset,UUID batch,UUID actorId,JsonNode reviewed,List<Map<String,Object>> staged){boolean account=dataset.equals("account_chart");String type=account?"accounts":"funds",idField=account?"accountCode":"fundId",nameField=account?"accountName":"fundName";
        if(account)staged.stream().map(row->(String)row.get("company_id")).distinct().forEach(company->lock("account-graph|"+company));
        retireRemovedReferences(dataset,type,idField,batch,staged,actorId,reviewed);
        for(var row:staged){
            String company=(String)row.get("company_id");var values=json.read(row.get("normalized_values"));String record=values.path(idField).asText();
            lock(type+"|"+company+"|"+record);
            int current=jdbc.queryForObject("SELECT COALESCE(max(version),0) FROM fts_master_record WHERE type=? AND company_id=? AND record_id=?",Integer.class,type,company,record);
            int version=nextVersion(reviewed,company,record,current);
            Map<String,Object> data=new LinkedHashMap<>();values.fields().forEachRemaining(entry->data.put(entry.getKey(),entry.getValue()));data.put("sourceBatchId",row.get("batch_id").toString());data.put("active",true);if(account)data.put("parentId",value(values,"parentAccountCode"));String name=value(values,nameField);if(name==null||name.isBlank())name=record;
            jdbc.update("INSERT INTO fts_master_record(id,type,record_id,company_id,version,name,data,reason,created_by) VALUES (?,?,?,?,?,?,?::jsonb,?,?)",UUID.randomUUID(),type,record,company,version,name,json.write(data),"固定模板参考集应用："+batch,actorId);
        }
    }
    private void retireRemovedReferences(String dataset,String type,String idField,UUID batch,List<Map<String,Object>> staged,UUID actorId,JsonNode reviewed){
        Map<String,Map<String,Set<String>>> replacements=new LinkedHashMap<>();
        for(var row:staged){var values=json.read(row.get("normalized_values"));
            replacements.computeIfAbsent((String)row.get("company_id"),key->new LinkedHashMap<>())
                .computeIfAbsent(values.path("referenceSetId").asText(),key->new TreeSet<>()).add(values.path(idField).asText());
        }
        for(var replacement:replacements.entrySet()) {
            String company=replacement.getKey();var sets=replacement.getValue();
            Set<String> previouslyAffected=new TreeSet<>();
            for(var row:jdbc.queryForList("SELECT DISTINCT p.reference_set_id,d.values_json->>? AS record_id FROM fts_data_row d JOIN fts_data_partition p ON p.active_version_id=d.partition_version_id WHERE d.dataset=? AND d.company_id=?",idField,dataset,company)) {
                if(sets.containsKey((String)row.get("reference_set_id")))previouslyAffected.add((String)row.get("record_id"));
            }
            var candidates=jdbc.queryForList("SELECT * FROM (SELECT DISTINCT ON(record_id) * FROM fts_master_record WHERE type=? AND company_id=? ORDER BY record_id,version DESC) latest WHERE jsonb_exists(data,'sourceBatchId') AND data->>'active'='true' ORDER BY record_id",type,company);
            for(var candidate:candidates) {
                String record=(String)candidate.get("record_id");
                if(!previouslyAffected.contains(record)&&!sets.containsKey(json.read(candidate.get("data")).path("referenceSetId").asText()))continue;
                if(sets.values().stream().anyMatch(records->records.contains(record)))continue;
                // Evaluate the post-replacement set: old rows from every replaced set are excluded.
                var otherSets=jdbc.queryForList("SELECT DISTINCT p.reference_set_id FROM fts_data_row d JOIN fts_data_partition p ON p.active_version_id=d.partition_version_id WHERE d.dataset=? AND d.company_id=? AND d.values_json->>?=?",String.class,dataset,company,idField,record);
                if(otherSets.stream().anyMatch(reference->!sets.containsKey(reference)))continue;
                lock(type+"|"+company+"|"+record);
                var previous=jdbc.queryForMap("SELECT * FROM fts_master_record WHERE type=? AND company_id=? AND record_id=? ORDER BY version DESC LIMIT 1",type,company,record);
                int version=nextVersion(reviewed,company,record,((Number)previous.get("version")).intValue());
                var data=(com.fasterxml.jackson.databind.node.ObjectNode)json.read(previous.get("data"));
                if(!data.hasNonNull("sourceBatchId")||!data.path("active").asBoolean())continue;
                data.put("active",false);data.put("referenceOperationId",batch.toString());
                jdbc.update("INSERT INTO fts_master_record(id,type,record_id,company_id,version,name,data,reason,created_by) VALUES (?,?,?,?,?,?,?::jsonb,?,?)",UUID.randomUUID(),type,record,company,version,previous.get("name"),data.toString(),"参考集替换移除："+batch,actorId);
            }
        }
    }
    // Both updates and retirements hold the same per-record lock as MasterService.
    private static int nextVersion(JsonNode reviewed,String company,String record,int current) {
        if(reviewed!=null && current!=reviewed.path(company).path(record).path("version").asInt(0))
            throw new ApiException(409,"STALE_REVISION","主数据 "+record+" 已发生变化，请重新上传并核对");
        return current+1;
    }
    private void lock(String key){jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",Object.class,key);}
    private static String value(JsonNode node,String key){return node.hasNonNull(key)?node.path(key).asText():null;}
}
