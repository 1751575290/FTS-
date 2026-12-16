package com.youzu.fts.analytics;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.imports.TemplateRegistration;
import com.youzu.fts.support.HttpTestClient;
import java.math.BigDecimal;
import java.util.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={"server.servlet.session.cookie.secure=false","fts.bootstrap.enabled=false","fts.worker.enabled=false"})
class AnalyticsHttpIntegrationTest {
    @DynamicPropertySource static void database(DynamicPropertyRegistry r) {
        String url=System.getenv().getOrDefault("FTS_TEST_DB_URL","jdbc:postgresql://127.0.0.1:55432/fts_test");
        r.add("spring.datasource.url",()->url+(url.contains("?")?"&":"?")+"currentSchema=fts_analytics_test");
        r.add("spring.datasource.username",()->System.getenv().getOrDefault("FTS_TEST_DB_USER","fts"));
        r.add("spring.datasource.password",()->System.getenv().getOrDefault("FTS_TEST_DB_PASSWORD",""));
        r.add("spring.flyway.schemas",()->"fts_analytics_test");r.add("spring.flyway.default-schema",()->"fts_analytics_test");
    }
    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    @Autowired TemplateRegistration templates;
    @Autowired com.youzu.fts.datasets.AggregateReader aggregates;
    UUID owner;
    HttpTestClient http;
    Map<String,UUID> versions=new HashMap<>();
    @BeforeEach void setup() throws Exception {
        jdbc.execute("TRUNCATE fts_user,fts_company,fts_template CASCADE");templates.register();versions.clear();owner=UUID.randomUUID();
        jdbc.update("INSERT INTO fts_company(id,name) VALUES ('A','合成公司甲'),('B','合成公司乙')");
        jdbc.update("INSERT INTO fts_user(id,username,display_name,password_hash) VALUES (?,'analyst','合成分析者',?)",owner,new BCryptPasswordEncoder(4).encode("Synthetic-analytics-2026!"));
        jdbc.update("INSERT INTO fts_user_role VALUES (?,'VIEWER')",owner);jdbc.update("INSERT INTO fts_user_company VALUES (?,'A')",owner);
        for(String module:List.of("revenue","expense","investment","releases")) jdbc.update("INSERT INTO fts_user_module VALUES (?,?)",owner,module);
        rule("revenue-classification",Map.of("revenueCategories",List.of("收入"),"costCategories",List.of("成本"),"revenueSign",1,"costSign",1));
        rule("cost-source",Map.of("dataset","revenue_cost"));
        http=new HttpTestClient(port,mapper);http.login("analyst","Synthetic-analytics-2026!");
    }
    UUID rule(String key,Map<String,Object> configuration) throws Exception {
        UUID id=UUID.randomUUID();
        int version=jdbc.queryForObject("SELECT COALESCE(max(version),0)+1 FROM fts_rule_version WHERE company_id='A' AND rule_key=?",Integer.class,key);
        jdbc.update("INSERT INTO fts_rule_version(id,company_id,rule_key,version,status,configuration,reason,created_by) VALUES (?,'A',?,?,'ACTIVE',?::jsonb,'合成规则',?)",id,key,version,mapper.writeValueAsString(configuration),owner);return id;
    }
    UUID fact(String dataset,String company,String date,String currency,String amount,Map<String,Object> extra) throws Exception {
        boolean snapshot=date.length()==10;String key=dataset+company+date;UUID version=versions.get(key),batch;
        if(version==null) {
            UUID partition=UUID.randomUUID();batch=UUID.randomUUID();version=UUID.randomUUID();versions.put(key,version);
            String module=dataset.equals("expense")?"expense":dataset.equals("revenue_cost")?"revenue":"investment";
            jdbc.update("INSERT INTO fts_import_batch(id,owner_id,template_id,template_version,dataset,module,filename,source_path,source_sha256,source_size,status,company_ids,idempotency_key) VALUES (?,?,?,1,?,?,'synthetic.xlsx','synthetic','hash',1,'APPLIED',?::jsonb,?)",batch,owner,dataset+"-v1",dataset,module,mapper.writeValueAsString(List.of(company)),batch.toString());
            jdbc.update("INSERT INTO fts_data_partition(id,dataset,company_id,partition_key,key_hash,ledger,period,as_of_date) VALUES (?,?,?,'{}',?,'L',?,?)",partition,dataset,company,partition.toString(),snapshot?null:date,snapshot?java.sql.Date.valueOf(date):null);
            jdbc.update("INSERT INTO fts_partition_version(id,partition_id,batch_id) VALUES (?,?,?)",version,partition,batch);
            jdbc.update("UPDATE fts_data_partition SET active_version_id=?,revision=1 WHERE id=?",version,partition);
        } else batch=jdbc.queryForObject("SELECT batch_id FROM fts_partition_version WHERE id=?",UUID.class,version);
        int row=jdbc.queryForObject("SELECT COUNT(*)+2 FROM fts_data_row WHERE batch_id=?",Integer.class,batch);
        Map<String,Object> values=new LinkedHashMap<>(extra);values.put("companyId",company);values.put("reportingCompanyId",company);values.put(snapshot?"asOfDate":"period",date);values.put("ledger","L");values.put("currency",currency);values.put("amountCurrency",currency);values.put("unit","元");values.put("amount",amount);
        if(snapshot) values.put("carryingValue",amount);
        String json=mapper.writeValueAsString(values);UUID id=UUID.randomUUID();
        jdbc.update("INSERT INTO fts_data_row(id,dataset,company_id,ledger,period,as_of_date,currency,account_code,category,project_name,department_name,amount,unit,values_json,source_values_json,batch_id,sheet_name,row_number,partition_version_id) VALUES (?,?,?,'L',?,?,?,?,?,?,?,?,'元',?::jsonb,?::jsonb,?,'数据',?,?)",id,dataset,company,snapshot?null:date,snapshot?java.sql.Date.valueOf(date):null,currency,extra.get("accountCode"),extra.get("category"),extra.get("projectName"),extra.get("departmentName"),amount==null?null:new BigDecimal(amount),json,json,batch,row,version);return id;
    }
    void revenue() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","100.00",Map.of("category","收入","projectName","项目甲"));
        fact("revenue_cost","A","2025-12","CNY","50.00",Map.of("category","收入","projectName","项目乙"));
        fact("revenue_cost","A","2025-12","CNY","90.00",Map.of("category","成本","projectName","项目甲"));
    }
    JsonNode query(String module,Map<String,Object> more) throws Exception {
        Map<String,Object> request=new LinkedHashMap<>(Map.of("periodFrom","2025-12","periodTo","2025-12"));request.putAll(more);
        return http.ok("POST","/analytics/"+module+"/query",request);
    }
    JsonNode metric(JsonNode result,String key) { for(var m:result.path("metrics")) if(m.path("key").asText().equals(key)) return m;throw new AssertionError("Missing metric "+key+": "+result); }
    void money(JsonNode result,String key,String expected) { var value=metric(result,key).path("value");assertThat(value.isTextual()).as("Expected defined decimal for %s: %s",key,result).isTrue();assertThat(new BigDecimal(value.asText())).isEqualByComparingTo(expected); }
    @Test void exactFinancialTotalsAndDimensionsExcludeForeignCompanies() throws Exception {
        revenue();fact("revenue_cost","B","2025-12","CNY","8888.00",Map.of("category","收入"));
        var result=query("revenue",Map.of("dimension","projectName"));
        money(result,"revenue","150.00");money(result,"cost","90.00");money(result,"grossProfit","60.00");money(result,"grossMargin","40");
        assertThat(result.path("table").toString()).contains("项目甲","项目乙").doesNotContain("8888");
        assertThat(result.path("sourceVersions").size()).isGreaterThan(0);
    }
    @Test void unknownClassificationBlocksFormalTotalsAndZeroDenominatorRemainsUndefined() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","0.00",Map.of("category","收入"));fact("revenue_cost","A","2025-12","CNY","10.00",Map.of("category","成本"));
        var zero=query("revenue",Map.of());money(zero,"revenue","0");assertThat(metric(zero,"grossMargin").path("value").isNull()).isTrue();
        assertThat(metric(zero,"grossMargin").path("status").asText()).isEqualTo("UNDEFINED");
        fact("revenue_cost","A","2025-12","CNY","5.00",Map.of("category","未确认"));
        var pending=query("revenue",Map.of());assertThat(metric(pending,"revenue").path("value").isNull()).isTrue();assertThat(metric(pending,"revenue").path("status").asText()).isEqualTo("PENDING");
    }
    @Test void mixedCurrenciesHaveSeparateValuesAndNoCombinedFinancialKpi() throws Exception {
        revenue();fact("revenue_cost","A","2025-12","USD","20",Map.of("category","收入"));fact("revenue_cost","A","2025-12","USD","5",Map.of("category","成本"));
        var result=query("revenue",Map.of());assertThat(metric(result,"revenue").path("value").isNull()).isTrue();
        assertThat(metric(result,"revenue").path("groups").size()).isEqualTo(2);
        assertThat(metric(result,"grossMargin").path("groups").toString()).contains("40.0000","75.0000");
    }
    @Test void releasedAnalyticsUsesPinnedRulesAfterLatestRuleChanges() throws Exception {
        revenue();UUID release=UUID.randomUUID();
        var parts=jdbc.queryForList("SELECT p.id AS \"partitionId\",p.active_version_id AS \"versionId\",p.dataset,p.company_id AS \"companyId\" FROM fts_data_partition p WHERE company_id='A'");
        var rules=jdbc.queryForList("SELECT id AS \"versionId\",rule_key AS \"ruleKey\",version,company_id AS \"companyId\" FROM fts_rule_version WHERE company_id='A'");
        jdbc.update("INSERT INTO fts_month_release(id,company_id,period,manifest,rule_versions,published_by) VALUES (?,'A','2025-12',?::jsonb,?::jsonb,?)",release,mapper.writeValueAsString(Map.of("partitions",parts)),mapper.writeValueAsString(rules),owner);
        rule("revenue-classification",Map.of("revenueCategories",List.of("收入"),"costCategories",List.of("成本"),"revenueSign",-1,"costSign",1));
        money(query("revenue",Map.of()),"revenue","-150");money(query("revenue",Map.of("releaseId",release.toString())),"revenue","150");
    }
    @Test void expenseRateUsesConfirmedRevenueAndDoesNotDoubleCountCosts() throws Exception {
        revenue();fact("expense","A","2025-12","CNY","15",Map.of("departmentName","合成部门"));
        var result=query("expense",Map.of("dimension","departmentName"));money(result,"expense","15");money(result,"expenseRatio","10");
        money(query("revenue",Map.of()),"cost","90");
    }
    @Test void snapshotAsOfSelectionNeverAddsTwoReportingDates() throws Exception {
        fact("investment_position","A","2025-11-30","CNY","100",Map.of("category","股权","investeeName","合成标的"));
        fact("investment_position","A","2025-12-31","CNY","200",Map.of("category","股权","investeeName","合成标的"));
        var result=query("investment",Map.of("periodFrom","2025-11","asOfDate","2025-12-31","metricIds",List.of("carryingValue")));
        money(result,"carryingValue","200");assertThat(metric(result,"carryingValue").path("definition").asText()).contains("快照");
    }
    @Test void snapshotCutoffSelectsLatestAvailablePerOwnerWithoutAddingDates() throws Exception {
        fact("investment_position","A","2025-11-30","CNY","100",Map.of("category","股权","investeeId","I1"));
        fact("investment_position","A","2025-12-20","CNY","200",Map.of("category","股权","investeeId","I1"));
        money(query("investment",Map.of("asOfDate","2025-12-15","metricIds",List.of("carryingValue"))),"carryingValue","100");
        money(query("investment",Map.of("asOfDate","2025-12-31","metricIds",List.of("carryingValue"))),"carryingValue","200");
    }
    @Test void comparisonUsesExplicitPreviousPeriodAndCarriesItsVersion() throws Exception {
        revenue();fact("revenue_cost","A","2025-11","CNY","100",Map.of("category","收入"));fact("revenue_cost","A","2025-11","CNY","80",Map.of("category","成本"));
        var comparison=metric(query("revenue",Map.of("comparison","previous-period")),"revenue").path("comparison");
        assertThat(comparison.path("status").asText()).isEqualTo("READY");
        assertThat(new BigDecimal(comparison.path("change").asText())).isEqualByComparingTo("50");
        assertThat(new BigDecimal(comparison.path("changeRate").asText())).isEqualByComparingTo("50");
        assertThat(comparison.path("periodFrom").asText()).isEqualTo("2025-11");assertThat(comparison.path("version").asText()).hasSize(64);
    }
    @Test void incompatibleRevenueAndCostCurrencyGroupsCannotProduceArtificialMargins() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","150",Map.of("category","收入"));
        fact("revenue_cost","A","2025-12","USD","90",Map.of("category","成本"));
        var result=query("revenue",Map.of());
        assertThat(metric(result,"grossProfit").path("status").asText()).isEqualTo("PENDING");
        for(var group:metric(result,"grossMargin").path("groups")) assertThat(group.path("value").isNull()).isTrue();
    }
    @Test void concentrationUsesFullSqlGroupsAndItsBreakdownShowsExposureShares() throws Exception {
        fact("investment_position","A","2025-12-31","CNY","75",Map.of("investeeId","I1","category","股权"));
        fact("investment_position","A","2025-12-31","CNY","25",Map.of("investeeId","I2","category","股权"));
        var result=query("investment",Map.of("metricIds",List.of("topConcentration"),"dimension","investeeId"));
        money(result,"topConcentration","75");
        var values=new HashMap<String,String>();for(var row:result.path("table")) values.put(row.path("dimension").asText(),row.path("value").asText());
        assertThat(new BigDecimal(values.get("I1"))).isEqualByComparingTo("75");assertThat(new BigDecimal(values.get("I2"))).isEqualByComparingTo("25");
    }
    @Test void companySpecificClassificationsAreNeverUnionedAcrossCompanies() throws Exception {
        revenue();jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);
        for(var entry:Map.of("revenue-classification",Map.of("revenueCategories",List.of("销售"),"costCategories",List.of("支出"),"revenueSign",-1,"costSign",1),"cost-source",Map.of("dataset","revenue_cost")).entrySet())
            jdbc.update("INSERT INTO fts_rule_version(id,company_id,rule_key,version,status,configuration,reason,created_by) VALUES (?,'B',?,1,'ACTIVE',?::jsonb,'合成规则',?)",UUID.randomUUID(),entry.getKey(),mapper.writeValueAsString(entry.getValue()),owner);
        fact("revenue_cost","B","2025-12","CNY","-50",Map.of("category","销售"));fact("revenue_cost","B","2025-12","CNY","30",Map.of("category","支出"));
        var result=query("revenue",Map.of());money(result,"revenue","200");money(result,"cost","120");money(result,"grossMargin","40");
        fact("revenue_cost","A","2025-12","CNY","20",Map.of("category","销售"));
        assertThat(metric(query("revenue",Map.of()),"revenue").path("status").asText()).isEqualTo("PENDING");
    }
    @Test void chartLimitDoesNotLimitFinancialTotalsOrInventDerivedChartValues() throws Exception {
        for(int n=1;n<=205;n++) fact("revenue_cost","A","2025-12","CNY","1",Map.of("category","收入","projectName","P"+n));
        fact("revenue_cost","A","2025-12","CNY","5",Map.of("category","成本","projectName","P1"));
        var result=query("revenue",Map.of("dimension","projectName"));money(result,"revenue","205");money(result,"grossProfit","200");
        assertThat(result.path("readiness").path("groupsTruncated").asBoolean()).isTrue();
        for(var row:result.path("table")) if(row.path("metric").asText().equals("grossProfit")) assertThat(row.path("value").isNull()).isTrue();
    }
    @Test void investmentParentChildAccountOverlapRemainsPendingAndExactScopeWorks() throws Exception {
        fact("investment_pnl","A","2025-12","CNY","100",Map.of("accountCode","6001","accountName","合成父科目"));
        fact("investment_pnl","A","2025-12","CNY","30",Map.of("accountCode","600101","accountName","合成子科目"));
        rule("investment-pnl",Map.of("accountCodes",List.of("6001","600101"),"sign",1));
        assertThat(metric(query("investment",Map.of("metricIds",List.of("investmentPnl"))),"investmentPnl").path("status").asText()).isEqualTo("PENDING");
        rule("investment-pnl",Map.of("accountCodes",List.of("600101"),"sign",1));money(query("investment",Map.of("metricIds",List.of("investmentPnl"))),"investmentPnl","30");
    }
    @Test void authorizationAndInvalidAnalyticsInputsFailClosed() throws Exception {
        assertThat(http.send("POST","/analytics/revenue/query",Map.of("companyIds",List.of("B"))).statusCode()).isEqualTo(403);
        assertThat(http.send("POST","/analytics/revenue/query",Map.of("metricIds",List.of("amount; DROP TABLE"))).statusCode()).isEqualTo(400);
        jdbc.update("DELETE FROM fts_user_module WHERE user_id=? AND module='revenue'",owner);
        assertThat(http.send("POST","/analytics/revenue/query",Map.of()).statusCode()).isEqualTo(403);
    }
    @Test void emptyAggregationHasNoArtificialTotalDimensionOrTrend() throws Exception {
        var result=aggregates.read(owner,"expense",com.youzu.fts.datasets.DataQuery.empty(),"amount","departmentName");
        assertThat(result.totals()).isEmpty();assertThat(result.dimensions()).isEmpty();assertThat(result.trend()).isEmpty();
        assertThat(result.truncated()).isFalse();
        assertThat(metric(query("expense",Map.of("metricIds",List.of("expense"))),"expense").path("status").asText()).isEqualTo("NO_DATA");
    }
    @Test void actualNullDimensionAndMissingAmountsRemainDistinctFromRollupTotals() throws Exception {
        fact("expense","A","2025-12","CNY","10",Map.of());
        fact("expense","A","2025-12","CNY","20",Map.of("departmentName","D"));
        fact("expense","A","2025-12","CNY",null,Map.of());
        var result=aggregates.read(owner,"expense",com.youzu.fts.datasets.DataQuery.empty(),"amount","departmentName");
        assertThat(result.totals()).hasSize(1);assertThat(result.trend()).hasSize(1);assertThat(result.dimensions()).hasSize(2);
        assertThat(result.totals().getFirst().value()).isEqualByComparingTo("30");
        assertThat(result.totals().getFirst().count()).isEqualTo(3);assertThat(result.totals().getFirst().missing()).isEqualTo(1);
        var unnamed=result.dimensions().stream().filter(g->g.dimension()==null).findFirst().orElseThrow();
        assertThat(unnamed.value()).isEqualByComparingTo("10");assertThat(unnamed.count()).isEqualTo(2);assertThat(unnamed.missing()).isEqualTo(1);
        assertThat(result.trend().getFirst().dimension()).isEqualTo("2025-12");
        assertThat(result.trend().getFirst().value()).isEqualByComparingTo("30");
        assertThat(result.trend().getFirst().missing()).isEqualTo(1);
    }
    @Test void aggregationWithoutDimensionReturnsOnlyTotalsAndTrend() throws Exception {
        revenue();
        var result=aggregates.read(owner,"revenue_cost",com.youzu.fts.datasets.DataQuery.empty(),"amount",null);
        assertThat(result.dimensions()).isEmpty();assertThat(result.totals()).hasSize(1);assertThat(result.trend()).hasSize(1);
        assertThat(result.totals().getFirst().value()).isEqualByComparingTo("240");
        assertThat(result.trend().getFirst().value()).isEqualByComparingTo("240");
    }
    @Test void globalChartLimitNeverDropsAnotherCompanyContributionToDisplayedGroup() throws Exception {
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);
        jdbc.update("INSERT INTO fts_rule_version(id,company_id,rule_key,version,status,configuration,reason,created_by) VALUES (?,'B','revenue-classification',1,'ACTIVE',?::jsonb,'合成规则',?)",UUID.randomUUID(),mapper.writeValueAsString(Map.of("revenueCategories",List.of("销售"),"costCategories",List.of("支出"),"revenueSign",1,"costSign",1)),owner);
        fact("revenue_cost","A","2025-12","CNY","10",Map.of("category","收入","projectName","Shared"));
        fact("revenue_cost","B","2025-12","CNY","1",Map.of("category","销售","projectName","Shared"));
        for(int n=0;n<200;n++) fact("revenue_cost","B","2025-12","CNY","2",Map.of("category","销售","projectName","Other"+n));
        var result=query("revenue",Map.of("metricIds",List.of("revenue"),"dimension","projectName"));
        money(result,"revenue","411");
        var shared=new ArrayList<JsonNode>();for(var row:result.path("table")) if(row.path("dimension").asText().equals("Shared")) shared.add(row);
        assertThat(shared).hasSize(1);
        assertThat(new BigDecimal(shared.getFirst().path("value").asText())).isEqualByComparingTo("11");
        assertThat(result.path("table").size()).isEqualTo(200);
    }
    @Test void releasedSnapshotProvenanceRetainsActualCutoffDate() throws Exception {
        fact("investment_position","A","2025-12-15","CNY","75",Map.of("category","股权","investeeId","I1"));
        UUID release=UUID.randomUUID();
        var parts=jdbc.queryForList("SELECT p.id AS \"partitionId\",p.active_version_id AS \"versionId\",p.dataset,p.company_id AS \"companyId\",p.as_of_date::text AS \"asOfDate\" FROM fts_data_partition p WHERE company_id='A'");
        jdbc.update("INSERT INTO fts_month_release(id,company_id,period,manifest,published_by) VALUES (?,'A','2025-12',?::jsonb,?)",release,mapper.writeValueAsString(Map.of("partitions",parts)),owner);
        var result=query("investment",Map.of("releaseId",release.toString(),"metricIds",List.of("carryingValue")));
        money(result,"carryingValue","75");
        assertThat(result.path("sourceVersions").get(0).path("asOfDate").asText()).isEqualTo("2025-12-15");
    }
    @Test void investmentPnlCombinesCompaniesBeforeLimitingDimensionGroups() throws Exception {
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);
        rule("investment-pnl",Map.of("accountCodes",List.of("6001"),"sign",1));
        jdbc.update("INSERT INTO fts_rule_version(id,company_id,rule_key,version,status,configuration,reason,created_by) VALUES (?,'B','investment-pnl',1,'ACTIVE',?::jsonb,'合成规则',?)",UUID.randomUUID(),mapper.writeValueAsString(Map.of("accountCodes",List.of("6002"),"sign",1)),owner);
        fact("investment_pnl","A","2025-12","CNY","10",Map.of("accountCode","6001","ledgerName","Shared"));
        fact("investment_pnl","B","2025-12","CNY","1",Map.of("accountCode","6002","ledgerName","Shared"));
        for(int n=0;n<200;n++) fact("investment_pnl","B","2025-12","CNY","2",Map.of("accountCode","6002","ledgerName","Other"+n));
        var result=query("investment",Map.of("metricIds",List.of("investmentPnl"),"dimension","ledgerName"));
        money(result,"investmentPnl","411");
        var shared=new ArrayList<JsonNode>();for(var row:result.path("table")) if(row.path("dimension").asText().equals("Shared")) shared.add(row);
        assertThat(shared).hasSize(1);assertThat(new BigDecimal(shared.getFirst().path("value").asText())).isEqualByComparingTo("11");
    }
    @Test void explicitlyRequiredMissingMonthIsPendingInsteadOfReadyPartialRange() throws Exception {
        revenue();rule("monthly-requirements",Map.of("requiredDatasets",List.of("revenue_cost"),"requiredRules",List.of("revenue-classification","cost-source")));
        var result=query("revenue",Map.of("periodFrom","2025-11"));
        assertThat(metric(result,"revenue").path("status").asText()).isEqualTo("PENDING");
        assertThat(metric(result,"revenue").path("value").isNull()).isTrue();
        assertThat(result.path("readiness").path("missingCoverage").toString()).contains("2025-11","revenue_cost","A");
        // A present, explicit zero month is complete, and optional datasets are not inferred.
        fact("revenue_cost","A","2025-11","CNY","0",Map.of("category","收入"));
        money(query("revenue",Map.of("periodFrom","2025-11","metricIds",List.of("revenue"))),"revenue","150");
    }
    @Test void monthlyExpenseBreakdownUsesItsOwnMonthsRevenue() throws Exception {
        revenue();fact("expense","A","2025-12","CNY","15",Map.of("departmentName","D"));
        fact("revenue_cost","A","2025-11","CNY","300",Map.of("category","收入"));fact("expense","A","2025-11","CNY","30",Map.of("departmentName","D"));
        var result=query("expense",Map.of("periodFrom","2025-11","dimension","period"));
        money(result,"expenseRatio","10");
        for(var row:result.path("table")) if(row.path("metric").asText().equals("expenseRatio")) assertThat(new BigDecimal(row.path("value").asText())).isEqualByComparingTo("10");
    }
    @Test void ratiosKeepSourceAmountUnitForUnambiguousDrilldown() throws Exception {
        revenue();
        var result=query("revenue",Map.of("metricIds",List.of("grossMargin"),"dimension","projectName"));
        for(var group:metric(result,"grossMargin").path("groups")) {
            assertThat(group.path("unit").asText()).isEqualTo("%");
            assertThat(group.path("sourceUnit").asText()).isEqualTo("元");
        }
        for(var row:result.path("table")) assertThat(row.path("sourceUnit").asText()).isEqualTo("元");
    }
}
