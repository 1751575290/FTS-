package com.youzu.fts.versions;

import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.auth.CurrentUser;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DataVersionRecorder {
    private final JdbcTemplate jdbc;
    private final AccessPolicy access;
    public DataVersionRecorder(JdbcTemplate jdbc, AccessPolicy access) { this.jdbc=jdbc; this.access=access; }

    @Transactional(propagation=Propagation.MANDATORY)
    public void imported(UUID batch,CurrentUser actor) {
        var source=jdbc.queryForMap("SELECT dataset,module,filename FROM fts_import_batch WHERE id=?",batch);
        var parts=jdbc.queryForList("SELECT partition_id, id AS version_id FROM fts_partition_version WHERE batch_id=?",batch);
        record(batch,source,"IMPORT",batch,null,null,parts,actor);
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public UUID restored(Map<String,Object> source, String reason, List<Map<String,Object>> parts) {
        UUID id=UUID.randomUUID();
        record(id,source,"RESTORE",null,(UUID)source.get("id"),reason,parts,access.currentUser());
        return id;
    }

    private void record(UUID id,Map<String,Object> source,String operation,UUID batch,UUID original,String reason,List<Map<String,Object>> parts,CurrentUser actor) {
        String dataset=(String)source.get("dataset");
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",Object.class,"dataset-version|"+dataset);
        long number=jdbc.queryForObject("SELECT COALESCE(max(version_number),0)+1 FROM fts_dataset_version WHERE dataset=?",Long.class,dataset);
        jdbc.update("INSERT INTO fts_dataset_version(id,dataset,module,version_number,operation,batch_id,source_version_id,published_by,published_by_name,reason,filename) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            id,dataset,source.get("module"),number,operation,batch,original,actor.id(),actor.displayName(),reason,source.get("filename"));
        for(var part:parts) {
            jdbc.update("INSERT INTO fts_dataset_version_part(record_id,partition_id,version_id) VALUES (?,?,?)",id,part.get("partition_id"),part.get("version_id"));
            jdbc.update("UPDATE fts_data_partition SET active_record_id=? WHERE id=?",id,part.get("partition_id"));
        }
    }
}
