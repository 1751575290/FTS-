package com.youzu.fts.datasets;

import com.youzu.fts.common.ApiException;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class InvestmentReader {
    private final NamedParameterJdbcTemplate jdbc;
    private final DatasetCatalog catalog;
    private final QueryScope scopes;
    public InvestmentReader(NamedParameterJdbcTemplate jdbc,DatasetCatalog catalog,QueryScope scopes) {
        this.jdbc=jdbc; this.catalog=catalog; this.scopes=scopes;
    }
    public record Holding(String currency,String unit,String date,String account,String asset,String id,String name,
                          BigDecimal amount,BigDecimal profit,BigDecimal income,BigDecimal fair,BigDecimal loss,
                          BigDecimal accumulated,BigDecimal cost,BigDecimal dpi,String cashRisk,String revenueRisk,String assetRisk,String company) {}
    public List<Holding> read(UUID owner,String dataset,DataQuery pinned) {
        var scope=scopes.resolveAs(owner,dataset,pinned,null);
        var def=catalog.dataset(dataset);
        var sql=QuerySql.compile(def,pinned,scope.companyIds(),scope.versionIds());
        String fields=switch(dataset) {
            case "investment_position" -> """
                d.account_name,d.category,d.values_json->>'investeeId',d.values_json->>'investeeName',
                d.values_json->>'carryingValue',d.values_json->>'annualProfitImpact',
                d.values_json->>'investmentIncome',d.values_json->>'fairValueChange',d.values_json->>'impairmentLoss',
                d.values_json->>'accumulatedImpairment',NULL,NULL,d.values_json->>'insufficientCashFlag',
                d.values_json->>'revenueDeclineFlag',d.values_json->>'negativeNetAssetsFlag'
                """;
            case "fund_position" -> """
                d.values_json->>'fundCategory',d.values_json->>'fundCategory',d.values_json->>'fundId',d.values_json->>'fundName',
                d.values_json->>'carryingValue',d.values_json->>'annualProfitImpact',NULL,NULL,NULL,NULL,
                d.values_json->>'investmentCost',d.values_json->>'dpi',NULL,NULL,NULL
                """;
            case "fund_project" -> """
                d.values_json->>'fundId',d.values_json->>'industry',d.values_json->>'projectId',d.project_name,
                d.values_json->>'heldValue',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL
                """;
            default -> throw new ApiException(400,"INVALID_DATASET","不支持该投资快照");
        };
        var result=jdbc.query("SELECT d.currency,d.unit,d.as_of_date,"+fields+",d.company_id FROM fts_data_row d WHERE "+sql.where()+" ORDER BY d.id LIMIT 100001",
            sql.parameters(),(rs,n)->new Holding(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4),
                rs.getString(5),rs.getString(6),rs.getString(7),rs.getBigDecimal(8),rs.getBigDecimal(9),rs.getBigDecimal(10),
                rs.getBigDecimal(11),rs.getBigDecimal(12),rs.getBigDecimal(13),rs.getBigDecimal(14),rs.getBigDecimal(15),
                rs.getString(16),rs.getString(17),rs.getString(18),rs.getString(19)));
        if(result.size()>100000)throw new ApiException(422,"ANALYSIS_GROUP_LIMIT","投资记录过多，请缩小公司范围");
        return result;
    }
}
