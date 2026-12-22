package com.youzu.fts.datasets;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.auth.AccountService;
import com.youzu.fts.auth.CurrentUser;
import com.youzu.fts.common.ApiException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class QueryScope {
    public record Selection(String dataset,List<String> companyIds,List<UUID> versionIds,String fingerprint,UUID releaseId,List<Map<String,Object>> partitions) {
        public List<String> partitionCompanies() {
            return partitions.stream().map(p->(String)p.get("companyId")).distinct().sorted().toList();
        }
    }
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;
    private final AccessPolicy access;
    private final AccountService accounts;
    private final ObjectMapper mapper;
    private final DatasetCatalog catalog;
    public QueryScope(JdbcTemplate jdbc,NamedParameterJdbcTemplate named,AccessPolicy access,AccountService accounts,ObjectMapper mapper,DatasetCatalog catalog) {
        this.jdbc=jdbc;this.named=named;this.access=access;this.accounts=accounts;this.mapper=mapper;this.catalog=catalog;
    }
    public Selection resolve(String dataset,DataQuery query) { return resolveAs(access.currentUser().id(),dataset,query,null); }
    public Selection resolveAs(UUID owner,String dataset,DataQuery query,List<UUID> pinnedVersions) {
        if(pinnedVersions==null) pinnedVersions=query.versionIds();
        if(pinnedVersions!=null && (pinnedVersions.size()>10000 || pinnedVersions.stream().anyMatch(java.util.Objects::isNull))) throw new ApiException(400,"INVALID_VERSIONS","版本选择无效或数量过多");
        if(query.companyIds().stream().anyMatch(c->c==null || c.isBlank() || c.length()>80)) throw new ApiException(400,"INVALID_COMPANY_SCOPE","公司范围包含无效编码");
        CurrentUser user=accounts.loadCurrentUser(owner); var definition=catalog.dataset(dataset);
        access.requireModule(user,definition.module());
        List<String> companies=query.companyIds().isEmpty()?user.companyIds().stream().sorted().toList():query.companyIds().stream().distinct().sorted().toList();
        if(companies.size()>500) throw new ApiException(400,"SCOPE_LIMIT","公司选择过多");
        access.requireCompanies(user,companies);
        QuerySql.validatePeriod(query.periodFrom()); QuerySql.validatePeriod(query.periodTo());
        List<Map<String,Object>> partitions=new ArrayList<>();
        if(query.releaseId()!=null) {
            access.requireModule(user,"releases");
            var releases=jdbc.queryForList("SELECT company_id,manifest::text FROM fts_month_release WHERE id=?",query.releaseId());
            if(releases.isEmpty()) throw new ApiException(404,"RELEASE_NOT_FOUND","发布版本不存在");
            String company=releases.getFirst().get("company_id").toString(); access.requireCompanies(user,List.of(company));
            if(!companies.contains(company)) throw new ApiException(400,"RELEASE_SCOPE_MISMATCH","发布版本不属于当前所选公司");
            companies=List.of(company);
            try {
                var manifest=mapper.readTree(releases.getFirst().get("manifest").toString());
                var expectedPartitions=new java.util.HashMap<UUID,String>();
                for(var part:manifest.path("partitions")) if(part.path("dataset").asText().equals(dataset)) {
                    expectedPartitions.put(UUID.fromString(part.path("versionId").asText()),part.path("partitionId").asText());
                }
                partitions=loadVersions(dataset,companies,new ArrayList<>(expectedPartitions.keySet()));
                if(partitions.size()!=expectedPartitions.size() || partitions.stream().anyMatch(p->!p.get("partitionId").toString().equals(expectedPartitions.get((UUID)p.get("versionId")))))
                    throw new ApiException(500,"INVALID_RELEASE_MANIFEST","发布版本清单与已保存分区不一致");
            } catch(java.io.IOException|IllegalArgumentException ex) { throw new ApiException(500,"INVALID_RELEASE_MANIFEST","发布版本清单无法读取"); }
        } else if(pinnedVersions!=null) {
            if(!pinnedVersions.isEmpty()) {
                partitions=loadVersions(dataset,companies,pinnedVersions);
                if(partitions.size()!=pinnedVersions.stream().distinct().count()) throw new ApiException(403,"VERSION_SCOPE_FORBIDDEN","数据版本权限已变更");
            }
        } else if(!companies.isEmpty()) {
            var parameters=new java.util.HashMap<String,Object>();parameters.put("dataset",dataset);parameters.put("companies",companies);
            String periods="";
            if(query.periodFrom()!=null) { periods+=" AND (p.period IS NULL OR p.period>=:periodFrom)"; parameters.put("periodFrom",query.periodFrom()); }
            if(query.periodTo()!=null) { periods+=" AND (p.period IS NULL OR p.period<=:periodTo)"; parameters.put("periodTo",query.periodTo()); }
            partitions=named.queryForList("SELECT p.id AS \"partitionId\",p.active_version_id AS \"versionId\",p.dataset,p.company_id AS \"companyId\",p.period,p.ledger,p.as_of_date::text AS \"asOfDate\" FROM fts_data_partition p WHERE p.dataset=:dataset AND p.company_id IN (:companies) AND p.active_version_id IS NOT NULL"+periods,parameters);
        }
        if(partitions.stream().map(p->p.get("partitionId")).distinct().count()!=partitions.size())
            throw new ApiException(400,"CONFLICTING_PARTITION_VERSIONS","同一数据分区只能选择一个版本，不能将修订前后版本相加");
        if(query.releaseId()!=null && pinnedVersions!=null) {
            var requested=new java.util.HashSet<>(pinnedVersions);
            var available=partitions.stream().map(p->UUID.fromString(p.get("versionId").toString())).collect(java.util.stream.Collectors.toSet());
            if(!available.containsAll(requested)) throw new ApiException(403,"VERSION_SCOPE_FORBIDDEN","选择的数据版本不属于该发布清单");
            partitions=partitions.stream().filter(p->requested.contains(UUID.fromString(p.get("versionId").toString()))).toList();
        }
        var versions=partitions.stream().map(p->UUID.fromString(p.get("versionId").toString())).distinct().sorted().toList();
        return new Selection(dataset,List.copyOf(companies),versions,fingerprint(versions),query.releaseId(),List.copyOf(partitions));
    }
    private List<Map<String,Object>> loadVersions(String dataset,List<String> companies,List<UUID> versions) {
        if(versions.isEmpty() || companies.isEmpty()) return List.of();
        return named.queryForList("SELECT p.id AS \"partitionId\",v.id AS \"versionId\",p.dataset,p.company_id AS \"companyId\",p.period,p.ledger,p.as_of_date::text AS \"asOfDate\" FROM fts_partition_version v JOIN fts_data_partition p ON p.id=v.partition_id WHERE v.id IN (:versions) AND p.dataset=:dataset AND p.company_id IN (:companies)",Map.of("versions",versions,"dataset",dataset,"companies",companies));
    }
    private static String fingerprint(List<UUID> versions) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(versions.toString().getBytes(StandardCharsets.UTF_8))); }
        catch(java.security.NoSuchAlgorithmException ex) { throw new IllegalStateException(ex); }
    }
}
