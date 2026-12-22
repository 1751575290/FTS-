package com.youzu.fts.datasets;

import java.util.Map;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

@Component
final class TaxSummary {
    private final NamedParameterJdbcTemplate jdbc;
    private final DatasetCatalog catalog;

    TaxSummary(NamedParameterJdbcTemplate jdbc, DatasetCatalog catalog) {
        this.jdbc = jdbc;
        this.catalog = catalog;
    }

    void append(Map<String,Object> result, QueryScope.Selection scope, DataQuery query) {
        var sql = QuerySql.compile(catalog.dataset("tax_observation"), query, scope.companyIds(), scope.versionIds());
        var rows = jdbc.queryForList("""
            WITH observations AS (
                SELECT d.company_id, d.period, d.values_json->>'report' AS report,
                    d.values_json->>'metric' AS metric, d.values_json->>'category' AS category,
                    d.values_json->>'currency' AS currency, d.values_json->>'unit' AS unit,
                    d.values_json->>'sourcePeriod' AS source_period, d.values_json->>'basis' AS basis,
                    CAST(NULLIF(d.values_json->>'value','') AS numeric) AS amount
                FROM fts_data_row d WHERE %s
            )
            SELECT period, report, metric, category, currency, unit, source_period AS "sourcePeriod", basis,
                count(distinct company_id) AS companies, count(*) - count(amount) AS missing,
                CASE WHEN count(*) <> count(distinct company_id) THEN '重复来源'
                     WHEN count(*) <> count(amount) THEN '源值缺失'
                     WHEN unit='%%' THEN '比例分列'
                     WHEN unit='项' OR (unit IN ('元','万元','百万元') AND currency ~ '^[A-Z]{3}$')
                       THEN '已汇总'
                     ELSE '单位待确认' END AS status,
                CAST(sum(amount) AS text) AS value
            FROM observations
            GROUP BY period, report, metric, category, currency, unit, source_period, basis
            ORDER BY period DESC, report, metric, category, currency, unit, source_period, basis LIMIT 501
            """.formatted(sql.where()), sql.parameters());
        for (var row : rows) {
            var kind = TaxMetrics.kind((String)row.get("report"), (String)row.get("metric"));
            if ("已汇总".equals(row.get("status")) &&
                kind != ("项".equals(row.get("unit")) ? TaxMetrics.ITEMS : TaxMetrics.AMOUNT))
                row.put("status","单位待确认");
            if (!"已汇总".equals(row.get("status"))) row.put("value",null);
        }
        result.put("summaryTruncated",rows.size()>500);
        result.put("summary",rows.size()>500 ? java.util.List.of() : rows);
    }
}