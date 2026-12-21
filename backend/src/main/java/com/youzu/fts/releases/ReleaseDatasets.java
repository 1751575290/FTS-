package com.youzu.fts.releases;

import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.datasets.DatasetCatalog;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

/** Selects the complete applicable company snapshot before readiness is evaluated. */
@Component
public class ReleaseDatasets {
    public record Selection(DatasetCatalog.Definition definition, boolean required,
                            List<Map<String, Object>> partitions) {}

    private final NamedParameterJdbcTemplate jdbc;
    private final DatasetCatalog catalog;
    private final AccessPolicy access;

    public ReleaseDatasets(NamedParameterJdbcTemplate jdbc, DatasetCatalog catalog, AccessPolicy access) {
        this.jdbc = jdbc;
        this.catalog = catalog;
        this.access = access;
    }

    public List<Selection> select(String company, String period, String cutoff, Set<String> required) {
        var result = new ArrayList<Selection>();
        for (var definition : catalog.datasets()) {
            var partitions = applicable(definition, company, period, cutoff);
            boolean mandatory = required.contains(definition.id());
            if (!mandatory && partitions.isEmpty()) continue;

            // A partial reviewer must never publish a silently incomplete company manifest.
            access.requireModule(definition.module());
            result.add(new Selection(definition, mandatory, List.copyOf(partitions)));
        }
        return List.copyOf(result);
    }

    private List<Map<String, Object>> applicable(DatasetCatalog.Definition definition, String company,
                                                 String period, String cutoff) {
        boolean snapshot = false;
        boolean monthly = false;
        for (var field : definition.manifest().path("partitionFields")) {
            snapshot |= field.asText().equals("asOfDate");
            monthly |= field.asText().equals("period");
        }

        String sql = "SELECT p.id,p.dataset,p.company_id,p.key_hash,p.as_of_date,p.active_version_id,v.row_count "
            + "FROM fts_data_partition p JOIN fts_partition_version v ON v.id=p.active_version_id "
            + "JOIN fts_import_batch b ON b.id=v.batch_id AND b.status='APPLIED' "
            + "WHERE p.company_id=:company AND p.dataset=:dataset";
        Map<String, Object> parameters = new LinkedHashMap<>();
        parameters.put("company", company);
        parameters.put("dataset", definition.id());
        if (monthly) {
            sql += " AND p.period=:period";
            parameters.put("period", period);
        }
        if (snapshot) {
            sql = sql.replace("SELECT p.id", "SELECT DISTINCT ON "
                + "(p.company_id,COALESCE(p.ledger,''),COALESCE(p.fund_id,''),COALESCE(p.reference_set_id,'')) p.id");
            sql += " AND p.as_of_date<=CAST(:cutoff AS date) ORDER BY p.company_id,COALESCE(p.ledger,''),"
                + "COALESCE(p.fund_id,''),COALESCE(p.reference_set_id,''),p.as_of_date DESC,p.id";
            parameters.put("cutoff", cutoff);
        } else {
            sql += " ORDER BY p.key_hash";
        }
        return jdbc.queryForList(sql, parameters);
    }
}
