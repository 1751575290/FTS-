package com.youzu.fts.versions;

import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.common.AuditService;
import com.youzu.fts.imports.ReferenceDataPublisher;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DataVersionService {
    private final JdbcTemplate jdbc;
    private final AccessPolicy access;
    private final AuditService audit;
    private final DataVersionReader reader;
    private final DataVersionRecorder recorder;
    private final ReferenceDataPublisher references;
    public DataVersionService(JdbcTemplate jdbc,AccessPolicy access,AuditService audit,DataVersionReader reader,DataVersionRecorder recorder,ReferenceDataPublisher references){this.jdbc=jdbc;this.access=access;this.audit=audit;this.reader=reader;this.recorder=recorder;this.references=references;}

    @Transactional
    public Map<String,Object> delete(List<UUID> ids,String inputReason) {
        access.requireRole("MAINTAINER");String reason=reason(inputReason);
        if(ids==null||ids.isEmpty()||ids.size()>100||ids.contains(null)||ids.stream().distinct().count()!=ids.size())throw new ApiException(400,"INVALID_VERSIONS","请选择 1—100 个不重复的版本");
        TreeSet<String> companies=new TreeSet<>();
        for(UUID id:ids){reader.authorized(id);companies.addAll(DataVersionReader.companies(reader.parts(id)));}
        companies.forEach(company->lock("company-data|"+company));
        var records=new ArrayList<Map<String,Object>>();
        for(UUID id:ids){var record=reader.authorized(id);ensureNotDeleted(id);
            if(reader.parts(id).stream().anyMatch(p->id.equals(p.get("active_record_id"))))throw new ApiException(409,"VERSION_ACTIVE","所选版本仍有生效数据，请先切换至其他版本后再删除");
            records.add(record);
        }
        access.requireRole("MAINTAINER");var actor=access.currentUser();
        for(var record:records){UUID id=(UUID)record.get("id");
            jdbc.update("INSERT INTO fts_dataset_version_deletion(record_id,deleted_by,deleted_by_name,reason) VALUES (?,?,?,?)",id,actor.id(),actor.displayName(),reason);
            for(String company:DataVersionReader.companies(reader.parts(id)))audit.record("DATA_VERSION_DELETED",(String)record.get("module"),company,"data-version",id.toString(),Map.of("reason",reason,"versionNumber",record.get("version_number"),"dataset",record.get("dataset")));
        }
        return Map.of("deletedCount",ids.size());
    }

    @Transactional
    public Map<String,Object> restore(UUID id,String expectedRevision,String inputReason) {
        access.requireRole("MAINTAINER");String reason=reason(inputReason);reader.authorized(id);
        DataVersionReader.companies(reader.parts(id)).forEach(company->lock("company-data|"+company));
        var source=reader.authorized(id);ensureNotDeleted(id);var parts=reader.parts(id);
        if(expectedRevision==null||!expectedRevision.equals(DataVersionReader.revision(parts)))throw new ApiException(409,"STALE_REVISION","当前数据已发生变更，请重新查看版本后确认恢复");
        if(parts.stream().allMatch(p->id.equals(p.get("active_record_id"))))throw new ApiException(409,"VERSION_ACTIVE","该版本已全部生效");
        lockMonths(parts);
        for(var part:parts)lock("partition|"+part.get("key_hash"));
        String dataset=(String)source.get("dataset");
        if(Set.of("account_chart","fund_master").contains(dataset))references.restore(dataset,id);
        for(var part:parts)jdbc.update("UPDATE fts_data_partition SET active_version_id=?,revision=revision+1,updated_at=now() WHERE id=?",part.get("version_id"),part.get("partition_id"));
        reader.authorized(id);access.requireRole("MAINTAINER");
        UUID restored=recorder.restored(source,reason,parts);
        for(String company:DataVersionReader.companies(parts))audit.record("DATA_VERSION_RESTORED",(String)source.get("module"),company,"data-version",restored.toString(),Map.of("reason",reason,"sourceVersionId",id,"dataset",dataset));
        return reader.detail(restored);
    }

    private void lockMonths(List<Map<String,Object>> parts) {
        TreeSet<String> months=new TreeSet<>();
        for(var part:parts){String company=(String)part.get("company_id");Object period=part.get("period"),date=part.get("as_of_date");
            String month=period!=null?period.toString():date!=null?date.toString().substring(0,7):null;
            if(month==null)continue;months.add(company+"|"+month);
            if(date!=null)for(String locked:jdbc.queryForList("SELECT period FROM fts_month_state WHERE company_id=? AND period>=? AND status='LOCKED' ORDER BY period",String.class,company,month))months.add(company+"|"+locked);
        }
        for(String entry:months){lock("month|"+entry);String[] scope=entry.split("\\|",2);
            jdbc.update("INSERT INTO fts_month_state(company_id,period) VALUES (?,?) ON CONFLICT DO NOTHING",scope[0],scope[1]);
            String status=jdbc.queryForObject("SELECT status FROM fts_month_state WHERE company_id=? AND period=? FOR UPDATE",String.class,scope[0],scope[1]);
            if("LOCKED".equals(status))throw new ApiException(409,"MONTH_LOCKED",scope[0]+" / "+scope[1]+" 已锁定，请先重开后再恢复");
        }
    }
    private void ensureNotDeleted(UUID id){if(jdbc.queryForObject("SELECT count(*) FROM fts_dataset_version_deletion WHERE record_id=?",Long.class,id)>0)throw new ApiException(409,"VERSION_DELETED","该版本已删除，不能重复删除或恢复");}
    private void lock(String key){jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",Object.class,key);}
    private static String reason(String input){if(input==null||input.isBlank()||input.strip().length()>2000)throw new ApiException(400,"REASON_REQUIRED","请填写 1—2000 字的操作理由");return input.strip();}
}
