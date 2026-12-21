package com.youzu.fts.versions;

import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.datasets.DataQuery;
import com.youzu.fts.datasets.DatasetCatalog;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DataVersionReader {
    private final JdbcTemplate jdbc;
    private final AccessPolicy access;
    private final DatasetCatalog catalog;
    public DataVersionReader(JdbcTemplate jdbc,AccessPolicy access,DatasetCatalog catalog) { this.jdbc=jdbc;this.access=access;this.catalog=catalog; }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Map<String,Object> list(String module,String dataset,String company,boolean includeDeleted,int page,int pageSize) {
        access.requireModule("imports");
        if(page<1||pageSize<1||pageSize>100)throw new ApiException(400,"INVALID_PAGE","分页参数无效");
        if(module!=null)access.requireModule(module);
        if(dataset!=null)access.requireModule(catalog.dataset(dataset).module());
        if(company!=null)access.requireCompany(company);
        var user=access.currentUser();var args=new ArrayList<Object>();
        String where=" WHERE EXISTS(SELECT 1 FROM fts_user_module g WHERE g.user_id=? AND g.module=r.module) AND NOT EXISTS(SELECT 1 FROM fts_dataset_version_part m JOIN fts_data_partition p ON p.id=m.partition_id WHERE m.record_id=r.id AND NOT EXISTS(SELECT 1 FROM fts_user_company c WHERE c.user_id=? AND c.company_id=p.company_id))";
        args.add(user.id());args.add(user.id());
        if(!includeDeleted)where+=" AND NOT EXISTS(SELECT 1 FROM fts_dataset_version_deletion d WHERE d.record_id=r.id)";
        if(module!=null){where+=" AND r.module=?";args.add(module);}
        if(dataset!=null){where+=" AND r.dataset=?";args.add(dataset);}
        if(company!=null){where+=" AND EXISTS(SELECT 1 FROM fts_dataset_version_part m JOIN fts_data_partition p ON p.id=m.partition_id WHERE m.record_id=r.id AND p.company_id=?)";args.add(company);}
        long total=jdbc.queryForObject("SELECT count(*) FROM fts_dataset_version r"+where,Long.class,args.toArray());
        args.add(pageSize);args.add(((long)page-1)*pageSize);
        var records=jdbc.queryForList("SELECT r.* FROM fts_dataset_version r"+where+" ORDER BY r.published_at DESC,r.dataset,r.version_number DESC LIMIT ? OFFSET ?",args.toArray());
        return Map.of("items",records.stream().map(this::describe).toList(),"total",total,"page",page,"pageSize",pageSize);
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Map<String,Object> detail(UUID id) {
        var record=authorized(id);var parts=parts(id);var result=describe(record,parts);
        result.put("scopes",parts.stream().map(p->{var scope=new LinkedHashMap<String,Object>();
            for(String field:List.of("company_id","company_name","ledger","period","as_of_date","fund_id","reference_set_id"))scope.put(field,p.get(field));
            scope.put("rowCount",p.get("row_count"));return scope;}).toList());
        result.put("query",new DataQuery(companies(parts),null,null,null,null,List.of(),List.of(),1,50,parts.stream().map(p->(UUID)p.get("version_id")).toList()));
        result.put("expectedRevision",revision(parts));
        return result;
    }

    Map<String,Object> authorized(UUID id) {
        access.requireModule("imports");
        var records=jdbc.queryForList("SELECT * FROM fts_dataset_version WHERE id=?",id);
        if(records.isEmpty())throw new ApiException(404,"VERSION_NOT_FOUND","数据版本不存在");
        var record=records.getFirst();access.requireModule((String)record.get("module"));access.requireCompanies(companies(parts(id)));
        return record;
    }

    List<Map<String,Object>> parts(UUID id) {
        return jdbc.queryForList("SELECT m.partition_id,m.version_id,v.row_count,p.company_id,c.name AS company_name,p.ledger,p.period,p.as_of_date,p.fund_id,p.reference_set_id,p.key_hash,p.revision,p.active_version_id,p.active_record_id FROM fts_dataset_version_part m JOIN fts_partition_version v ON v.id=m.version_id JOIN fts_data_partition p ON p.id=m.partition_id JOIN fts_company c ON c.id=p.company_id WHERE m.record_id=? ORDER BY p.key_hash",id);
    }

    static List<String> companies(List<Map<String,Object>> parts) { return parts.stream().map(p->(String)p.get("company_id")).distinct().sorted().toList(); }
    static String revision(List<Map<String,Object>> parts) {
        String material=parts.stream().map(p->p.get("partition_id")+":"+p.get("active_version_id")+":"+p.get("revision")+":"+p.get("active_record_id")).reduce("",(a,b)->a+"|"+b);
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(material.getBytes(StandardCharsets.UTF_8)));}
        catch(java.security.NoSuchAlgorithmException error){throw new IllegalStateException(error);}
    }
    private Map<String,Object> describe(Map<String,Object> record) { return describe(record,parts((UUID)record.get("id"))); }
    private Map<String,Object> describe(Map<String,Object> record,List<Map<String,Object>> parts) {
        UUID id=(UUID)record.get("id");var result=new LinkedHashMap<String,Object>();
        result.put("id",id);result.put("dataset",record.get("dataset"));result.put("datasetName",catalog.dataset((String)record.get("dataset")).name());
        result.put("module",record.get("module"));result.put("versionNumber",record.get("version_number"));result.put("operation",record.get("operation"));
        result.put("publishedAt",instant(record.get("published_at")));result.put("publishedByName",record.get("published_by_name"));
        result.put("sourceVersionId",record.get("source_version_id"));result.put("filename",record.get("filename"));result.put("reason",record.get("reason"));
        result.put("rowCount",parts.stream().mapToLong(p->((Number)p.get("row_count")).longValue()).sum());
        result.put("companies",parts.stream().map(p->Map.of("id",p.get("company_id"),"name",p.get("company_name"))).distinct().toList());
        result.put("periods",parts.stream().map(p->p.get("period")!=null?p.get("period"):p.get("as_of_date")).filter(java.util.Objects::nonNull).map(Object::toString).distinct().sorted().toList());
        long active=parts.stream().filter(p->id.equals(p.get("active_record_id"))).count();
        var deletions=jdbc.queryForList("SELECT * FROM fts_dataset_version_deletion WHERE record_id=?",id);
        boolean deleted=!deletions.isEmpty();String status=deleted?"DELETED":active==parts.size()?"ACTIVE":active>0?"PARTIAL":"HISTORICAL";
        result.put("status",status);var actor=access.currentUser();boolean write=actor.isAdmin()||actor.roles().contains("MAINTAINER");
        result.put("canDelete",write&&!deleted&&active==0);result.put("canRestore",write&&!deleted&&active<parts.size());
        if(deleted){var deletion=deletions.getFirst();result.put("deletedAt",instant(deletion.get("deleted_at")));result.put("deletedByName",deletion.get("deleted_by_name"));result.put("deletionReason",deletion.get("reason"));}
        return result;
    }
    private static String instant(Object value) { return value instanceof Timestamp timestamp?timestamp.toInstant().toString():value.toString(); }
}
