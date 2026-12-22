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
    Map<String,String> syntheticProjectCodes=new HashMap<>();
    @BeforeEach void setup() throws Exception {
        jdbc.execute("TRUNCATE fts_user,fts_company,fts_template CASCADE");templates.register();versions.clear();syntheticProjectCodes.clear();owner=UUID.randomUUID();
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
        String ledger=(String)extra.getOrDefault("ledger","L");boolean snapshot=date.length()==10;String key=dataset+company+date+(ledger.equals("L")?"":ledger);UUID version=versions.get(key),batch;
        if(version==null) {
            UUID partition=UUID.randomUUID();batch=UUID.randomUUID();version=UUID.randomUUID();versions.put(key,version);
            String module=dataset.equals("expense")?"expense":dataset.equals("revenue_cost")?"revenue":"investment";
            jdbc.update("INSERT INTO fts_import_batch(id,owner_id,template_id,template_version,dataset,module,filename,source_path,source_sha256,source_size,status,company_ids,idempotency_key) VALUES (?,?,?,1,?,?,'synthetic.xlsx','synthetic','hash',1,'APPLIED',?::jsonb,?)",batch,owner,dataset+"-v1",dataset,module,mapper.writeValueAsString(List.of(company)),batch.toString());
            jdbc.update("INSERT INTO fts_data_partition(id,dataset,company_id,partition_key,key_hash,ledger,period,as_of_date) VALUES (?,?,?,'{}',?,?,?,?)",partition,dataset,company,partition.toString(),ledger,snapshot?null:date,snapshot?java.sql.Date.valueOf(date):null);
            jdbc.update("INSERT INTO fts_partition_version(id,partition_id,batch_id) VALUES (?,?,?)",version,partition,batch);
            jdbc.update("UPDATE fts_data_partition SET active_version_id=?,revision=1 WHERE id=?",version,partition);
        } else batch=jdbc.queryForObject("SELECT batch_id FROM fts_partition_version WHERE id=?",UUID.class,version);
        int row=jdbc.queryForObject("SELECT COUNT(*)+2 FROM fts_data_row WHERE batch_id=?",Integer.class,batch);
        Map<String,Object> values=new LinkedHashMap<>(extra);values.put("companyId",company);values.put("reportingCompanyId",company);values.put(snapshot?"asOfDate":"period",date);values.put("ledger",ledger);values.put("currency",currency);values.put("amountCurrency",currency);values.put("unit","元");values.put("amount",amount);
        if(snapshot) values.put("carryingValue",amount);
        if(!values.containsKey("projectId") && extra.get("projectName")!=null) values.put("projectId",syntheticProjectCodes.computeIfAbsent(extra.get("projectName").toString(),name->String.valueOf(10000+syntheticProjectCodes.size())));
        String json=mapper.writeValueAsString(values);UUID id=UUID.randomUUID();
        jdbc.update("INSERT INTO fts_data_row(id,dataset,company_id,ledger,period,as_of_date,currency,account_code,category,project_name,department_name,amount,unit,values_json,source_values_json,batch_id,sheet_name,row_number,partition_version_id,counterparty_name,account_name,project_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'元',?::jsonb,?::jsonb,?,'数据',?,?,?,?,?)",id,dataset,company,ledger,snapshot?null:date,snapshot?java.sql.Date.valueOf(date):null,currency,extra.get("accountCode"),extra.get("category"),extra.get("projectName"),extra.get("departmentName"),amount==null?null:new BigDecimal(amount),json,json,batch,row,version,extra.get("counterpartyName"),extra.get("accountName"),values.get("projectId"));return id;
    }
    @Test void investmentWorkspaceUsesCompanyScopedCodesAndDisclosedAmounts() throws Exception {
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);
        fact("investment_position","A","2025-12-31","CNY","30",Map.of("investeeId","X","impairmentLoss","-3"));
        fact("investment_position","B","2025-12-31","CNY","70",Map.of("investeeId","X","impairmentLoss","-2"));
        fact("investment_position","B","2025-12-31","CNY",null,Map.of("investeeId","Y"));
        String path="/analytics/investment/workspace";
        var board=http.ok("POST",path,Map.of()).at("/groups/0");
        assertThat(board.path("projects")).hasSize(3);
        assertThat(board.path("missing").asInt()).isEqualTo(1);
        assertThat(board.at("/projects/0/company").asText()).isEqualTo("B");
        assertThat(new BigDecimal(board.at("/projects/0/cumulative").asText())).isEqualByComparingTo("70");
        assertThat(board.at("/projects/2/cumulative").isNull()).isTrue();
        assertThat(board.at("/losses/0/company").asText()).isEqualTo("A");
        fact("fund_position","A","2025-12-31","CNY","60",Map.of("fundId","F","investmentCost","50"));
        fact("fund_position","B","2025-12-31","CNY","10",Map.of("fundId","F"));
        var fund=http.ok("POST",path,Map.of("dataset","fund_position")).at("/groups/0");
        assertThat(fund.path("missingCost").asInt()).isEqualTo(1);
        assertThat(fund.path("cost").asText()).isEqualTo("50");
        assertThat(fund.path("projects")).hasSize(2);
    }
    @Test void investmentWorkspaceUsesAuthorizedLatestSnapshotsAndCumulativeShares() throws Exception {
        fact("investment_position","A","2025-01-31","CNY","999",Map.of("investeeId","old"));
        fact("investment_position","B","2025-12-31","CNY","999",Map.of("investeeId","hidden"));
        fact("investment_position","A","2025-12-31","CNY","20",Map.of("investeeId","X","accountName","科目甲","category","股权","annualProfitImpact","-2","impairmentLoss","-5"));
        fact("investment_position","A","2025-12-31","CNY","50",Map.of("investeeId","X","accountName","科目乙","category","股权","annualProfitImpact","3","impairmentLoss","-1"));
        fact("investment_position","A","2025-12-31","CNY","30",Map.of("investeeId","Y","accountName","科目乙","category","基金","annualProfitImpact","0"));
        var path="/analytics/investment/workspace";
        var root=http.ok("POST",path,Map.of());
        var board=root.at("/groups/0");
        assertThat(root.at("/query/versionIds")).hasSize(1);
        assertThat(board.at("/total").asText()).isEqualTo("100");
        assertThat(board.at("/accounts")).hasSize(2);
        assertThat(board.at("/assets")).hasSize(3);
        assertThat(board.at("/projects/0/id").asText()).isEqualTo("X");
        assertThat(new BigDecimal(board.at("/projects/0/cumulative").asText())).isEqualByComparingTo("70");
        assertThat(new BigDecimal(board.at("/projects/1/cumulative").asText())).isEqualByComparingTo("100");
        assertThat(board.at("/profit").asText()).isEqualTo("1");
        assertThat(board.at("/losses/0/value").asText()).isEqualTo("-6");
        assertThat(board.at("/losses")).hasSize(1);
        assertThat(http.ok("POST",path,Map.of("asOfDate","2025-06-30")).at("/groups/0/total").asText()).isEqualTo("999");
        assertThat(http.send("POST",path,Map.of("scope",Map.of("companyIds",List.of("B")))).statusCode()).isEqualTo(403);
    }
    @Test void investmentWorkspaceSeparatesUnitsAndRanksOnlyReportedImpairments() throws Exception {
        for(int i=0;i<=12;i++)fact("investment_position","A","2025-12-31","CNY","0",Map.of("investeeId","X"+i,"impairmentLoss",String.valueOf(-i)));
        fact("investment_position","A","2025-12-31","USD","1",Map.of("investeeId","U"));
        var result=http.ok("POST","/analytics/investment/workspace",Map.of());
        assertThat(result.path("groups")).hasSize(2);
        var board=result.at("/groups/0");
        assertThat(board.path("losses")).hasSize(10);
        assertThat(board.at("/losses/0/value").asText()).isEqualTo("-12");
        assertThat(board.at("/losses/9/value").asText()).isEqualTo("-3");
        assertThat(board.at("/projects/0/cumulative").isNull()).isTrue();
        assertThat(board.path("profit").isNull()).isTrue();
        assertThat(result.at("/groups/1/losses")).isEmpty();
    }
    void revenue() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","100.00",Map.of("category","收入","projectName","项目甲"));
        fact("revenue_cost","A","2025-12","CNY","50.00",Map.of("category","收入","projectName","项目乙"));
        fact("revenue_cost","A","2025-12","CNY","90.00",Map.of("category","成本","projectName","项目甲"));
    }
    @Test void monthlySupplierOrderFollowsSignedAmountWithinEachMonth() throws Exception {
        for(String month:List.of("2025-01","2025-02")) {
            for(String name:List.of("A","B","C")) {
                var amount=name.equals("C")?"0":name.equals(month.endsWith("01")?"A":"B")?"23":"-1";
                fact("expense","A",month,"CNY",amount,Map.of("accountCode","66","accountName","66\\管理费用\\中介服务费\\咨询","counterpartyName",name));
            }
        }
        for(String order:List.of("asc","desc","none")) {
            var rows=http.ok("POST","/analytics/expense/workspace",Map.of("view","special","specialty","中介服务费","dimension","counterpartyName","order",order)).path("sections").get(0).path("monthly");
            StringBuilder actual=new StringBuilder();
            rows.forEach(row->actual.append(row.path("dimension").asText()));
            assertThat(actual.toString()).isEqualTo(switch(order){case "asc"->"BCAACB";case "desc"->"ACBBCA";default->"ABCABC";});
        }
    }
    @Test void payrollMatchesAuthorizedCompanyAndMonthOnly() throws Exception {
        for(String m:List.of("01","02","03")) fact("expense","A","2025-"+m,"CNY","101",Map.of("accountCode","66010101","accountName","66010101\\销售费用\\职工薪酬\\工资"));
        fact("expense_staff","A","2025-01",null,null,Map.of("headcount","3"));
        fact("expense_staff","A","2025-02",null,null,Map.of("headcount","0"));
        fact("expense_staff","B","2025-03",null,null,Map.of("headcount","9"));
        var staffId=fact("expense_staff","A","2025-04",null,null,Map.of("headcount","5"));
        var rows=http.ok("POST","/analytics/expense/workspace",Map.of("view","special","specialty","职工薪酬","dimension","companyName","scope",Map.of("periodFrom","2025-01","periodTo","2025-04"))).path("payroll");
        assertThat(rows.size()).isEqualTo(4);
        assertThat(rows.get(3).path("staffRowId").asText()).isEqualTo(staffId.toString());
        assertThat(rows.get(3).path("amount").isNull()).isTrue();
        assertThat(rows.get(0).path("perPerson").asText()).isEqualTo("33.67");
        assertThat(rows.get(1).path("headcount").asText()).isEqualTo("0");
        assertThat(rows.get(1).path("perPerson").isNull()).isTrue();
        assertThat(rows.get(2).path("headcount").isNull()).isTrue();
    }
    @Test void expenseHeatmapUsesSignedSharesInDescendingOrder() throws Exception {
        fact("expense","A","2025-02","CNY","30",Map.of("accountLevel1","销售费用"));
        fact("expense","A","2025-02","CNY","80",Map.of("accountLevel1","管理费用"));
        fact("expense","A","2025-02","CNY","-10",Map.of("accountLevel1","财务费用"));
        var cards=http.ok("POST","/analytics/expense/workspace",Map.of("view","overview")).path("metrics");
        assertThat(cards.at("/1/key").asText()).isEqualTo("管理费用");
        assertThat(cards.at("/1/sourceQuery/periodFrom").asText()).isEqualTo("2025-02");
        assertThat(cards.at("/1/sourceQuery/versionIds")).hasSize(1);
        assertThat(new BigDecimal(cards.at("/1/share").asText())).isEqualByComparingTo("80");
        assertThat(new BigDecimal(cards.at("/3/share").asText())).isEqualByComparingTo("-10");
        assertThat(cards.at("/4/share").isNull()).isTrue();
        fact("expense","A","2025-03","CNY","0",Map.of("accountLevel1","销售费用"));
        var zero=http.ok("POST","/analytics/expense/workspace",Map.of("view","overview"));
        assertThat(zero.at("/metrics/1/share").isNull()).isTrue();
    }
    @Test void expenseTrendKeepsCompleteMonthsAcrossGaps() throws Exception {
        for(String month:List.of("2025-02","2025-04")) {
            fact("expense","A",month,"CNY","20",Map.of("accountLevel1","销售费用"));
            fact("revenue_cost","A",month,"CNY","100",Map.of("category","收入"));
        }
        var result=http.ok("POST","/analytics/expense/workspace",Map.of("view","overview"));
        assertThat(result.path("rateSeries")).hasSize(2);
        for(var row:result.path("rateSeries"))assertThat(new BigDecimal(row.path("value").asText())).isEqualByComparingTo("20");
        var manual=http.ok("POST","/analytics/expense/workspace",Map.of("view","overview","scope",Map.of("periodFrom","2025-02","periodTo","2025-04")));
        assertThat(new BigDecimal(manual.at("/rate/value").asText())).isEqualByComparingTo("20");
        assertThat(manual.path("rateCoverageNotice").asText()).contains("覆盖");
        assertThat(manual.path("rateSeries")).isEqualTo(result.path("rateSeries"));
    }
    @Test void expenseOverviewDefaultsToLatestMonthAndCalendarYear() throws Exception {
        for(String month:List.of("2025-01","2025-02")) {
            fact("expense","A",month,"CNY",month.endsWith("01")?"10":"20",Map.of("accountLevel1","销售费用"));
            fact("revenue_cost","A",month,"CNY","100",Map.of("category","收入"));
        }
        fact("expense","B","2026-02","CNY","80",Map.of("accountLevel1","销售费用"));
        fact("expense","A","2026-01","CNY","10",Map.of("accountLevel1","主营业务成本"));
        var result=http.ok("POST","/analytics/expense/workspace",Map.of("view","overview"));
        assertThat(result.at("/metrics/0/value").asText()).isEqualTo("20");
        assertThat(result.at("/metricScope/periodFrom").asText()).isEqualTo("2025-02");
        assertThat(result.at("/denominatorQuery/periodFrom").asText()).isEqualTo("2025-02");
        assertThat(new BigDecimal(result.at("/rate/value").asText())).isEqualByComparingTo("20");
        assertThat(result.at("/scope/periodFrom").asText()).isEqualTo("2025-01");
        assertThat(result.at("/scope/periodTo").asText()).isEqualTo("2025-12");
        assertThat(result.at("/sections/0/monthly")).hasSize(2);
        assertThat(result.path("rateSeries")).hasSize(2);
        var manual=http.ok("POST","/analytics/expense/workspace",Map.of("view","overview","scope",Map.of("periodFrom","2025-01","periodTo","2025-02")));
        assertThat(manual.at("/metrics/0/value").asText()).isEqualTo("30");
        assertThat(manual.path("metricScope")).isEqualTo(manual.path("scope"));
    }
    @Test void pairedMonthlyUsesCombinedDenominator() throws Exception {
        fact("expense","A","2025-12","CNY","35",Map.of("accountLevel1","销售费用","costBehavior","固定成本","accountCode","66010101","accountName","66010101\\销售费用\\工资\\基本工资"));
        fact("expense","A","2025-12","CNY","25",Map.of("accountLevel1","管理费用","costBehavior","固定成本","accountCode","66020201","accountName","66020201\\管理费用\\办公费\\办公用品"));
        fact("expense","A","2025-12","CNY","40",Map.of("accountLevel1","销售费用","costBehavior","变动成本","accountCode","66010101","accountName","66010101\\销售费用\\工资\\基本工资"));
        fact("expense","A","2025-12","CNY","900",Map.of("accountLevel1","销售费用","costBehavior","混合成本"));
        var paired=http.ok("POST","/analytics/expense/workspace",Map.of("view","behavior","dimension","costBehavior","scope",Map.of("filters",List.of(Map.of("field","costBehavior","operator","in","value",List.of("固定成本","变动成本"))))));
        assertThat(paired.at("/metrics/0/value").asText()).isEqualTo("100");
        assertThat(paired.at("/sections/0/pairedMonthly")).hasSize(3);
        var rows=http.ok("POST","/analytics/expense/workspace",Map.of("view","behavior")).at("/sections/0/pairedMonthly");
        assertThat(rows.size()).isEqualTo(3);
        var values=new java.util.ArrayList<String>();
        for(var r:rows)values.add(r.get("costBehavior").asText()+new BigDecimal(r.get("share").asText()).stripTrailingZeros().toPlainString());
        assertThat(values).containsExactlyInAnyOrder("固定成本35","固定成本25","变动成本40");
    }
    @Test void expenseRateChangesUsePercentagePointsAndLastMonth() throws Exception {
        for(String period:List.of("2024-11","2024-12","2025-11","2025-12")){
            fact("expense","A",period,"CNY",period.equals("2025-12")?"30":"10",Map.of("accountLevel1","销售费用"));
            fact("revenue_cost","A",period,"CNY","100",Map.of("category","收入"));
        }
        var rate=http.ok("POST","/analytics/expense/workspace",Map.of("scope",Map.of("periodFrom","2025-11","periodTo","2025-12"))).path("rate");
        assertThat(new BigDecimal(rate.at("/comparisons/previous-year/change").asText())).isEqualByComparingTo("10");
        assertThat(new BigDecimal(rate.at("/comparisons/previous-period/change").asText())).isEqualByComparingTo("20");
    }
    @Test void expenseWorkspaceSeparatesCostsPreservesHierarchyAndComparisons() throws Exception {
        fact("expense","A","2025-12","CNY","30",Map.of("accountLevel1","销售费用","accountCode","66010101","accountName","66010101\\销售费用\\职工薪酬\\工资"));
        fact("expense","A","2025-12","CNY","20",Map.of("accountLevel1","管理费用","accountCode","66020201","accountName","66020201\\管理费用\\办公费\\办公用品"));
        fact("expense","A","2025-12","CNY","900",Map.of("accountLevel1","主营业务成本","costBehavior","固定成本","accountCode","64010101","accountName","64010101\\主营业务成本\\职工薪酬\\工资"));
        fact("expense","A","2025-11","CNY","10",Map.of("accountLevel1","销售费用","accountCode","66010101","accountName","66010101\\销售费用\\职工薪酬\\工资"));
        fact("expense","A","2024-12","CNY","15",Map.of("accountLevel1","销售费用","accountCode","66010101","accountName","66010101\\销售费用\\职工薪酬\\工资"));
        fact("expense","B","2025-12","CNY","9999",Map.of("accountLevel1","销售费用"));
        fact("revenue_cost","A","2025-12","CNY","200",Map.of("category","收入"));
        fact("revenue_cost","A","2025-12","CNY","300",Map.of("category","收入","ledger","Other"));
        var response=http.send("POST","/analytics/expense/workspace",Map.of("scope",Map.of("periodFrom","2025-12","periodTo","2025-12"),"view","overview"));
        assertThat(response.statusCode()).isEqualTo(200);var result=http.json(response);
        assertThat(result.path("metrics").get(0).path("value").asText()).isEqualTo("50");
        assertThat(new BigDecimal(result.path("rate").path("value").asText())).isEqualByComparingTo("25");
        assertThat(result.at("/denominatorQuery/versionIds")).hasSize(1);
        var income=http.ok("POST","/datasets/revenue_cost/query",result.path("denominatorQuery"));
        assertThat(new BigDecimal(income.at("/totals/metricContribution").asText())).isEqualByComparingTo("200");
        assertThat(new BigDecimal(result.path("metrics").get(1).path("comparisons").path("previous-year").path("change").asText())).isEqualByComparingTo("15");
        assertThat(result.path("sections").get(0).path("query").path("versionIds")).hasSize(1);
        var composition=http.json(http.send("POST","/analytics/expense/workspace",Map.of("scope",Map.of("periodFrom","2025-12","periodTo","2025-12"),"view","composition")));
        assertThat(composition.path("sections").get(0).path("monthly").get(0).path("dimension").asText()).isEqualTo("职工薪酬");
        var special=http.json(http.send("POST","/analytics/expense/workspace",Map.of("scope",Map.of("periodFrom","2025-12","periodTo","2025-12"),"view","special","specialty","职工薪酬","dimension","expenseAccountLevel3")));
        assertThat(new BigDecimal(special.path("sections").get(0).path("totals").get(0).path("value").asText())).isEqualByComparingTo("930");
        assertThat(special.path("sections").get(0).path("rows").get(0).path("dimension").asText()).isEqualTo("工资");
        assertThat(special.at("/metrics/0/value").asText()).isEqualTo("30");
        assertThat(special.at("/metrics/1/value").asText()).isEqualTo("30");
        assertThat(special.at("/metrics/3/value").isNull()).isTrue();
        assertThat(new BigDecimal(special.at("/metrics/0/comparisons/previous-period/change").asText())).isEqualByComparingTo("20");
        assertThat(new BigDecimal(special.at("/rate/value").asText())).isEqualByComparingTo("15");
        var detail=http.ok("POST","/datasets/expense/query",special.at("/metrics/0/sourceQuery"));
        assertThat(detail.path("total").asInt()).isEqualTo(1);
        assertThat(special.at("/scope/filters")).isEmpty();
    }
    @Test void expenseWorkspaceKeepsUnknownBehaviorNegativeSharesAndPermissions() throws Exception {
        fact("expense","A","2025-12","CNY","-5",Map.of("accountLevel1","财务费用","accountCode","660402","accountName","660402\\财务费用\\利息收入"));
        fact("expense","A","2025-12","CNY","20",Map.of("accountLevel1","财务费用","accountCode","660404","accountName","660404\\财务费用\\银行手续费"));
        var result=http.json(http.send("POST","/analytics/expense/workspace",Map.of("view","composition")));
        assertThat(result.path("scope").path("periodFrom").asText()).isEqualTo("2025-01");
        assertThat(result.path("sections").get(3).path("monthly").findValuesAsText("shareStatus")).contains("SIGNED");
        var behavior=http.json(http.send("POST","/analytics/expense/workspace",Map.of("view","behavior")));
        assertThat(behavior.path("sections").get(0).path("rows").get(0).path("dimension").isNull()).isTrue();
        assertThat(behavior.path("rate").path("status").asText()).isEqualTo("PENDING");
        assertThat(behavior.has("denominatorQuery")).isFalse();
        assertThat(http.send("POST","/analytics/expense/workspace",Map.of("scope",Map.of("companyIds",List.of("B")),"view","overview")).statusCode()).isEqualTo(403);
        jdbc.update("DELETE FROM fts_user_module WHERE user_id=? AND module='expense'",owner);
        assertThat(http.send("POST","/analytics/expense/workspace",Map.of("view","overview")).statusCode()).isEqualTo(403);
    }
    @Test void expenseCoverageReflectsDepartmentAfterFiltering() throws Exception {
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);
        for(String company:List.of("A","B"))for(String month:List.of("2025-11","2025-12"))
            fact("expense",company,month,"CNY","10",Map.of("accountLevel1","销售费用","departmentName",company.equals("A")==month.endsWith("11")?"甲部":"乙部"));
        var scope=Map.of("periodFrom","2025-12","periodTo","2025-12","filters",List.of(Map.of("field","departmentName","operator","contains","value","甲部")));
        var result=http.ok("POST","/analytics/expense/workspace",Map.of("view","overview","scope",scope));
        assertThat(result.at("/metrics/0/comparisons/previous-period/reason").asText()).contains("覆盖");
        assertThat(result.at("/sections/0/rows/0/comparisons/previous-period/reason").asText()).contains("覆盖");
    }
    @Test void expenseMonthComparisonKeepsDifferentCoverageAndZeroBase() throws Exception {
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);
        fact("expense","A","2025-11","CNY","10",Map.of("accountLevel1","销售费用"));
        fact("expense","A","2025-11","CNY","0",Map.of("accountLevel1","管理费用"));
        fact("expense","A","2025-12","CNY","20",Map.of("accountLevel1","管理费用"));
        fact("expense","B","2025-12","CNY","30",Map.of("accountLevel1","销售费用"));
        var result=http.ok("POST","/analytics/expense/workspace",Map.of("view","overview","scope",Map.of("periodFrom","2025-12","periodTo","2025-12")));
        var total=result.at("/metrics/0/comparisons/previous-period");
        assertThat(total.path("status").asText()).isEqualTo("READY");
        assertThat(total.path("change").asText()).isEqualTo("40");
        assertThat(new BigDecimal(total.path("changeRate").asText())).isEqualByComparingTo("400");
        assertThat(total.path("reason").asText()).contains("覆盖");
        assertThat(result.at("/metrics/2/comparisons/previous-period/change").asText()).isEqualTo("20");
        assertThat(result.at("/metrics/2/comparisons/previous-period/changeRate").isNull()).isTrue();
        assertThat(result.at("/metrics/0/comparisons/previous-year/status").asText()).isEqualTo("NO_DATA");
        assertThat(result.at("/sections/0/rows/0/comparisons/previous-period/status").asText()).isEqualTo("READY");
    }
    @Test void expenseRatioIncludesExpenseOnlyCompaniesAndTracesIncomeOnlyCompanies() throws Exception {
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);
        fact("expense","A","2025-12","CNY","20",Map.of("accountLevel1","管理费用"));
        fact("expense","B","2025-12","CNY","30",Map.of("accountLevel1","销售费用"));
        fact("revenue_cost","A","2025-12","CNY","200",Map.of("category","收入"));
        fact("revenue_cost","A","2025-11","CNY","300",Map.of("category","收入"));
        var current=http.ok("POST","/analytics/expense/workspace",Map.of("view","overview"));
        assertThat(new BigDecimal(current.at("/rate/value").asText())).isEqualByComparingTo("25");
        assertThat(current.path("rateCoverageNotice").asText()).contains("覆盖");
        assertThat(current.at("/rateSeries/1/value").asText()).isEqualTo("25.0000");
        var year=http.ok("POST","/analytics/expense/workspace",Map.of("view","overview","scope",Map.of("periodFrom","2025-11","periodTo","2025-12")));
        assertThat(new BigDecimal(year.at("/rate/value").asText())).isEqualByComparingTo("10");
        var source=http.ok("POST","/datasets/revenue_cost/query",year.path("denominatorQuery"));
        assertThat(new BigDecimal(source.at("/totals/metricContribution").asText())).isEqualByComparingTo("500");
        var only=http.ok("POST","/analytics/expense/workspace",Map.of("view","overview","scope",Map.of("companyIds",List.of("B"))));
        assertThat(only.at("/rate/value").isNull()).isTrue();
        assertThat(only.has("denominatorQuery")).isFalse();
        fact("revenue_cost","A","2025-12","CNY","-200",Map.of("category","收入"));
        var zero=http.ok("POST","/analytics/expense/workspace",Map.of("view","overview"));
        assertThat(zero.at("/rate/value").isNull()).isTrue();
        assertThat(zero.at("/rate/status").asText()).isEqualTo("UNDEFINED");
        assertThat(zero.has("denominatorQuery")).isFalse();
    }
    @Test void expenseRatioUsesOnlyExpenseLedgersAndWarnsOnDifferentMonthlyCoverage() throws Exception {
        fact("expense","A","2025-12","CNY","100",Map.of("accountLevel1","管理费用"));
        fact("revenue_cost","A","2025-12","CNY","1000",Map.of("category","收入"));
        var other=fact("revenue_cost","A","2025-12","CNY","9000",Map.of("category","收入","ledger","OTHER"));
        var result=http.ok("POST","/analytics/expense/workspace",Map.of("scope",Map.of("periodFrom","2025-12","periodTo","2025-12"),"view","overview"));
        assertThat(new BigDecimal(result.path("rate").path("value").asText())).isEqualByComparingTo("10");
        fact("expense","A","2025-11","CNY","20",Map.of("accountLevel1","管理费用"));
        var missing=http.ok("POST","/analytics/expense/workspace",Map.of("scope",Map.of("periodFrom","2025-11","periodTo","2025-12"),"view","overview"));
        assertThat(new BigDecimal(missing.at("/rate/value").asText())).isEqualByComparingTo("12");
        assertThat(missing.path("rateCoverageNotice").asText()).contains("覆盖");
    }
    @Test void expenseChartReportsPartialHistoryEvenWhenLatestMonthIsComplete() throws Exception {
        for(String month:List.of("2025-11","2025-12"))fact("expense","A",month,"CNY","20",Map.of("accountLevel1","管理费用"));
        fact("revenue_cost","A","2025-12","CNY","100",Map.of("category","收入"));
        var response=http.ok("POST","/analytics/expense/workspace",Map.of("view","overview"));
        assertThat(response.has("rateCoverageNotice")).isFalse();
        assertThat(response.path("trendCoverageNotice").asText()).contains("覆盖");
        assertThat(response.at("/rateSeries/0/value").isNull()).isTrue();
        assertThat(response.at("/rateSeries/1/value").asText()).isEqualTo("20.0000");
    }
    @Test void expenseOnlyFiltersCannotHideMissingIncomeMonths() throws Exception {
        fact("expense","A","2025-11","CNY","100",Map.of("accountLevel1","管理费用","departmentName","X"));
        fact("expense","A","2025-12","CNY","100",Map.of("accountLevel1","管理费用","departmentName","Y"));
        fact("revenue_cost","A","2025-11","CNY","1000",Map.of("category","收入"));
        fact("revenue_cost","A","2025-12","CNY","50",Map.of("category","成本"));
        var scope=Map.of("periodFrom","2025-11","periodTo","2025-12","filters",List.of(Map.of("field","departmentName","operator","eq","value","X")));
        var missing=http.ok("POST","/analytics/expense/workspace",Map.of("scope",scope,"view","overview"));
        assertThat(new BigDecimal(missing.at("/rate/value").asText())).isEqualByComparingTo("10");
        assertThat(missing.path("rateCoverageNotice").asText()).contains("覆盖");
        fact("revenue_cost","A","2025-12","CNY","1000",Map.of("category","收入"));
        var complete=http.ok("POST","/analytics/expense/workspace",Map.of("scope",scope,"view","overview"));
        assertThat(complete.path("rate").path("status").asText()).isEqualTo("READY");
        assertThat(new BigDecimal(complete.path("rate").path("value").asText())).isEqualByComparingTo("5");
    }
    @Test void expenseRatioWarnsWhenAMonthContainsOnlyCosts() throws Exception {
        for(String period:List.of("2025-11","2025-12"))fact("expense","A",period,"CNY","100",Map.of("accountLevel1","管理费用"));
        fact("revenue_cost","A","2025-11","CNY","1000",Map.of("category","收入"));
        fact("revenue_cost","A","2025-12","CNY","50",Map.of("category","成本"));
        var missing=http.ok("POST","/analytics/expense/workspace",Map.of("scope",Map.of("periodFrom","2025-11","periodTo","2025-12"),"view","overview"));
        assertThat(new BigDecimal(missing.at("/rate/value").asText())).isEqualByComparingTo("20");
        assertThat(missing.path("rateCoverageNotice").asText()).contains("覆盖");
        assertThat(missing.at("/rateSeries/1/value").isNull()).isTrue();
        fact("revenue_cost","A","2025-12","CNY","0",Map.of("category","收入"));
        var zero=http.ok("POST","/analytics/expense/workspace",Map.of("scope",Map.of("periodFrom","2025-11","periodTo","2025-12"),"view","overview"));
        assertThat(new BigDecimal(zero.path("rate").path("value").asText())).isEqualByComparingTo("20");
    }
    @Test void expensePriorOnlyGroupsRemainVisibleWithoutInventingChanges() throws Exception {
        fact("expense","A","2024-12","CNY","100",Map.of("accountLevel1","管理费用","departmentName","D"));
        var result=http.ok("POST","/analytics/expense/workspace",Map.of("scope",Map.of("periodFrom","2025-12","periodTo","2025-12"),"view","special","specialty","全部专项","dimension","departmentName"));
        var row=result.path("sections").get(0).path("rows").get(0);
        assertThat(row).isNotNull();assertThat(row.path("value").isNull()).isTrue();
        assertThat(row.path("comparisons").path("previous-year").path("value").asText()).isEqualTo("100");
        assertThat(row.path("comparisons").path("previous-year").path("change").isNull()).isTrue();
    }
    @Test void cancelledSortingUsesStableProjectCodesForEveryMetricAndKeepsAuthorizedScope() throws Exception {
        for(var project:List.of(new String[]{"30000","A","100","90"},new String[]{"10000","Z","50","60"},new String[]{"20000","M","200","20"})) {
            fact("revenue_cost","A","2025-12","CNY",project[2],Map.of("category","收入","projectId",project[0],"projectName",project[1]));
            fact("revenue_cost","A","2025-12","CNY",project[3],Map.of("category","成本","projectId",project[0],"projectName",project[1]));
        }
        fact("revenue_cost","B","2025-12","CNY","999999",Map.of("category","收入","projectId","00001","projectName","未授权"));
        var fixed=versions.get("revenue_costA2025-12");
        for(String metric:List.of("revenue","cost","grossProfit","grossMargin")) {
            var result=query("revenue",Map.of("dimension","projectName","dimensionSort","none","dimensionSortMetric",metric,"dimensionOrder","desc","versionIds",List.of(fixed)));
            for(String displayed:List.of("revenue","cost","grossProfit","grossMargin")) {
                var codes=new ArrayList<String>();
                for(var row:result.path("table"))if(row.path("metric").asText().equals(displayed))codes.add(row.path("projectGroup").asText());
                assertThat(codes).containsExactly("10000","20000","30000");
            }
            money(result,"revenue","350");money(result,"cost","170");money(result,"grossProfit","180");
            assertThat(result.path("sourceVersions").findValuesAsText("versionId")).containsExactly(fixed.toString());
        }
    }
    @Test void cancelledSortingLimitsGroupsByStableIdentityWithoutChangingTotals() throws Exception {
        for(int i=0;i<205;i++) fact("revenue_cost","A","2025-12","CNY",String.valueOf(i+1),Map.of("category","收入","projectId",String.valueOf(10000+i),"projectName","P"+i));
        var result=query("revenue",Map.of("dimension","projectName","dimensionSort","none","dimensionSortMetric","revenue"));
        var codes=new ArrayList<String>();
        for(var row:result.path("table"))if(row.path("metric").asText().equals("revenue"))codes.add(row.path("projectGroup").asText());
        assertThat(codes).hasSize(200);assertThat(codes.getFirst()).isEqualTo("10000");assertThat(codes.getLast()).isEqualTo("10199");
        money(result,"revenue","21115");
        assertThat(result.path("readiness").path("groupsTruncated").asBoolean()).isTrue();
    }
    @Test void projectChildCountsMatchVisibleMetricAndExactRegionalKeysBeforeExpansion() throws Exception {
        for(String code:List.of("2001801","2001801","2001802"))
            fact("revenue_cost","A","2025-12","CNY","10",Map.of("category","收入","projectId",code,"mappedRegion","境内"));
        fact("revenue_cost","A","2025-12","CNY","5",Map.of("category","成本","projectId","2001801","mappedRegion","境外"));
        fact("revenue_cost","A","2025-12","USD","5",Map.of("category","收入","projectId","2001804"));
        fact("revenue_cost","B","2025-12","CNY","5",Map.of("category","收入","projectId","2001805"));
        fact("revenue_cost","A","2025-11","CNY","5",Map.of("category","收入","projectId","2001806"));
        var result=query("revenue",Map.of("dimension","projectName","comparison","previous-period"));
        var counts=Map.of("revenue",2,"cost",1,"grossProfit",3,"grossMargin",3);
        assertThat(result.path("table")).hasSize(7);
        for(var row:result.path("table")) {
            int expected=row.path("currency").asText().equals("USD")?1:counts.get(row.path("metric").asText());
            assertThat(row.path("projectChildCount").asInt()).isEqualTo(expected);
        }
        var filtered=query("revenue",Map.of("dimension","projectName","metricIds",List.of("revenue"),
                "filters",List.of(Map.of("field","projectCode","operator","eq","value","2001801"))));
        assertThat(filtered.at("/table/0/projectChildCount").asInt()).isEqualTo(1);
    }
    @Test void projectCodesMergeAliasesAndExpandRegionsWithWeightedMarginsAndBothComparisons() throws Exception {
        for(String period:List.of("2025-12","2025-11","2024-12")) {
            String income=period.equals("2025-12")?"100":"50";
            fact("revenue_cost","A",period,"CNY",income,Map.of("category","收入","projectId","20018","projectName","合成游戏","mappedRegion","境内"));
            fact("revenue_cost","A",period,"CNY","20",Map.of("category","成本","projectId","20018","projectName","合成游戏","mappedRegion","境内"));
            fact("revenue_cost","A",period,"CNY",income,Map.of("category","收入","projectId","2001804","projectName","合成游戏韩国","mappedRegion","韩国"));
            fact("revenue_cost","A",period,"CNY","60",Map.of("category","成本","projectId","2001804","projectName","韩国别名","mappedRegion","韩国"));
        }
        fact("revenue_cost","A","2025-12","CNY","7",Map.of("category","收入","projectId","30018","projectName","合成游戏","mappedRegion","境内"));
        for(String comparison:List.of("previous-year","previous-period")) {
            var result=query("revenue",Map.of("dimension","projectName","comparison",comparison,"dimensionSort","value","dimensionSortMetric","revenue","expandedProjects",List.of("20018")));
            JsonNode parent=null;int incomes=0;
            for(var row:result.path("table"))if(row.path("metric").asText().equals("revenue")){incomes++;if(row.path("projectGroup").asText().equals("20018"))parent=row;}
            assertThat(incomes).isEqualTo(2);assertThat(parent).isNotNull();
            assertThat(new BigDecimal(parent.path("value").asText())).isEqualByComparingTo("200");
            assertThat(new BigDecimal(parent.path("comparison").path("value").asText())).isEqualByComparingTo("100");
            for(var row:result.path("table"))if(row.path("metric").asText().equals("grossMargin")&&row.path("projectGroup").asText().equals("20018"))assertThat(new BigDecimal(row.path("value").asText())).isEqualByComparingTo("60");
            var children=result.path("projectChildren");assertThat(children.size()).isEqualTo(8);
            var korea=new ArrayList<JsonNode>();for(var row:children)if(row.path("projectId").asText().equals("2001804"))korea.add(row);
            assertThat(korea).hasSize(4);
            assertThat(korea.getFirst().path("dimensionFilters").get(0).path("field").asText()).isEqualTo("projectCode");
            var detail=http.ok("POST","/datasets/revenue_cost/query",Map.of("periodFrom","2025-12","periodTo","2025-12","filters",List.of(Map.of("field","projectGroup","operator","eq","value","20018"))));
            assertThat(detail.path("total").asInt()).isEqualTo(4);
        }
    }
    @Test void trimmedAndBlankProjectCodesDrillToExactlyTheRowsIncludedInTheirRegions() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","10",Map.of("category","收入","projectId"," 2001804 ","projectName","空格编码","mappedRegion","韩国"));
        fact("revenue_cost","A","2025-12","CNY","5",Map.of("category","收入","projectId"," ","projectName","缺码项目","mappedRegion","韩国"));
        var result=query("revenue",Map.of("metricIds",List.of("revenue"),"dimension","projectRegion"));
        assertThat(result.path("table").size()).isEqualTo(2);
        for(var row:result.path("table")) {
            var details=http.ok("POST","/datasets/revenue_cost/query",Map.of("periodFrom","2025-12","periodTo","2025-12","filters",mapper.convertValue(row.path("dimensionFilters"),List.class)));
            assertThat(details.path("total").asInt()).isEqualTo(1);
            assertThat(new BigDecimal(details.path("items").get(0).path("values").path("amount").asText())).isEqualByComparingTo(row.path("value").asText());
        }
    }
    @Test void expenseProjectRatioKeepsItsOriginalNameJoinWhenRevenueWorkspaceUsesCodes() throws Exception {
        fact("expense","A","2025-12","CNY","20",Map.of("projectName","项目甲"));
        fact("revenue_cost","A","2025-12","CNY","100",Map.of("category","收入","projectName","项目甲","projectId","2001804"));
        var result=query("expense",Map.of("metricIds",List.of("expenseRatio"),"dimension","projectName"));
        assertThat(result.path("table").size()).isEqualTo(1);
        assertThat(result.path("table").get(0).path("dimension").asText()).isEqualTo("项目甲");
        assertThat(new BigDecimal(result.path("table").get(0).path("value").asText())).isEqualByComparingTo("20");
    }
    @Test void expenseProjectIdRatioPreservesRawCodeIdentityAcrossDatasets() throws Exception {
        fact("expense","A","2025-12","CNY","20",Map.of("projectName","项目甲","projectId"," 2001804 "));
        fact("revenue_cost","A","2025-12","CNY","100",Map.of("category","收入","projectName","项目甲","projectId"," 2001804 "));
        var result=query("expense",Map.of("metricIds",List.of("expenseRatio"),"dimension","projectId"));
        assertThat(result.path("table").size()).isEqualTo(1);
        assertThat(result.path("table").get(0).path("dimension").asText()).isEqualTo(" 2001804 ");
        assertThat(new BigDecimal(result.path("table").get(0).path("value").asText())).isEqualByComparingTo("20");
    }
    @Test void grossProfitCompositionUsesCompleteServerTotals() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","100",Map.of("category","收入","projectId","20018","projectName","甲"));
        fact("revenue_cost","A","2025-12","CNY","20",Map.of("category","成本","projectId","20018","projectName","甲"));
        fact("revenue_cost","A","2025-12","CNY","50",Map.of("category","收入","projectId","30018","projectName","乙"));
        fact("revenue_cost","A","2025-12","CNY","30",Map.of("category","成本","projectId","30018","projectName","乙"));
        var result=query("revenue",Map.of("dimension","projectName","metricIds",List.of("grossProfit")));
        var first=result.path("table").get(0);
        assertThat(first.path("shareStatus").asText()).isEqualTo("READY");
        assertThat(new BigDecimal(first.path("share").asText())).isEqualByComparingTo("80");
        assertThat(result.at("/series/0/shareStatus").asText()).isEqualTo("READY");
        assertThat(new BigDecimal(result.at("/series/0/share").asText())).isEqualByComparingTo("100");
    }
    JsonNode query(String module,Map<String,Object> more) throws Exception {
        Map<String,Object> request=new LinkedHashMap<>(Map.of("periodFrom","2025-12","periodTo","2025-12"));request.putAll(more);
        return http.ok("POST","/analytics/"+module+"/query",request);
    }
    JsonNode metric(JsonNode result,String key) { for(var m:result.path("metrics")) if(m.path("key").asText().equals(key)) return m;throw new AssertionError("Missing metric "+key+": "+result); }
    void money(JsonNode result,String key,String expected) { var value=metric(result,key).path("value");assertThat(value.isTextual()).as("Expected defined decimal for %s: %s",key,result).isTrue();assertThat(new BigDecimal(value.asText())).isEqualByComparingTo(expected); }
    @Test void derivedRankingUsesAllGroupsBeforeDisplayLimitAndPairsPriorProjects() throws Exception {
        for(int i=0;i<205;i++) {
            String project=String.format("P%03d",i);
            fact("revenue_cost","A","2025-12","CNY",String.valueOf(1000+i),Map.of("category","收入","projectName",project));
            fact("revenue_cost","A","2025-12","CNY",String.valueOf(1000+2*i),Map.of("category","成本","projectName",project));
            fact("revenue_cost","A","2024-12","CNY","1000",Map.of("category","收入","projectName",project));
            fact("revenue_cost","A","2024-12","CNY","1000",Map.of("category","成本","projectName",project));
        }
        var result=query("revenue",Map.of("dimension","projectName","dimensionOrder","asc","dimensionSort","value","dimensionSortMetric","grossProfit","comparison","previous-year"));
        var profits=new ArrayList<JsonNode>();for(var row:result.path("table"))if(row.path("metric").asText().equals("grossProfit"))profits.add(row);
        assertThat(profits).hasSize(200);
        assertThat(profits.getFirst().path("dimension").asText()).isEqualTo("P204");
        assertThat(new BigDecimal(profits.getFirst().path("value").asText())).isEqualByComparingTo("-204");
        assertThat(profits.getFirst().path("comparison").path("status").asText()).isEqualTo("READY");
        assertThat(result.path("readiness").path("groupsTruncated").asBoolean()).isTrue();
        money(result,"grossProfit","-20910");
    }
    @Test void ranksMarginsAndComparativeChangesExactlyWithMissingValuesLast() throws Exception {
        for(String p:List.of("A","B","C")) {
            fact("revenue_cost","A","2025-12","CNY","100",Map.of("category","收入","projectName",p));
            fact("revenue_cost","A","2025-12","CNY",p.equals("B")?"10":"50",Map.of("category","成本","projectName",p));
            if(!p.equals("C")) {
                fact("revenue_cost","A","2024-12","CNY","100",Map.of("category","收入","projectName",p));
                fact("revenue_cost","A","2024-12","CNY",p.equals("A")?"90":"10",Map.of("category","成本","projectName",p));
            }
        }
        for(String sort:List.of("value","change","changeRate","dimension")) {
            var result=query("revenue",Map.of("dimension","projectName","dimensionOrder","desc","dimensionSort",sort,"dimensionSortMetric","grossMargin","comparison","previous-year"));
            var margins=new ArrayList<JsonNode>();for(var row:result.path("table"))if(row.path("metric").asText().equals("grossMargin"))margins.add(row);
            assertThat(margins.getFirst().path("dimension").asText()).isEqualTo(switch(sort){case "value"->"B";case "dimension"->"C";default->"A";});
            if(sort.startsWith("change"))assertThat(margins.getLast().path("dimension").asText()).isEqualTo("C");
        }
    }
    @Test void rankedGroupUnionRetainsCostOnlyProjectsAndUsesExactLargeAmounts() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","9007199254740993.02",Map.of("category","收入","projectName","A"));
        fact("revenue_cost","A","2025-12","CNY","9007199254740993.01",Map.of("category","收入","projectName","B"));
        fact("revenue_cost","A","2025-12","CNY","15",Map.of("category","成本","projectName","C"));
        fact("revenue_cost","A","2025-12","CNY","5",Map.of("category","成本"));
        var result=query("revenue",Map.of("dimension","projectName","dimensionOrder","asc","dimensionSort","value","dimensionSortMetric","revenue"));
        assertThat(result.path("table").get(0).path("dimension").asText()).isEqualTo("B");
        assertThat(result.path("lossProjectsStatus").asText()).isEqualTo("READY");
        assertThat(result.path("lossProjects")).hasSize(2);
        assertThat(result.path("readiness").path("groupsTruncated").asBoolean()).isFalse();
        var empty=query("revenue",Map.of("dimension","projectName","dimensionSort","change","dimensionSortMetric","grossMargin","versionIds",List.of(),"comparison","previous-year"));
        assertThat(empty.path("table")).isEmpty();
    }
    @Test void expenseOnlyCompanyDoesNotBlockRevenueButUnconfiguredRevenueStillDoes() throws Exception {
        revenue();
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);
        fact("expense","B","2025-12","CNY","500",Map.of("accountLevel1","销售费用"));
        var request=Map.of("periodMode","latest-year","dimension","period");
        var result=http.ok("POST","/analytics/revenue/query",request);
        money(result,"revenue","150");money(result,"cost","90");
        money(result,"grossProfit","60");money(result,"grossMargin","40");
        assertThat(result.path("series").findValuesAsText("metric"))
                .containsExactlyInAnyOrder("revenue","cost","grossProfit","grossMargin");
        var details=http.ok("POST","/datasets/revenue_cost/query",Map.of(
                "versionIds",result.path("metricSourceVersions").findValuesAsText("versionId"),
                "revenueSource",Map.of("metric","grossProfit",
                        "ruleVersionIds",result.path("metricRuleVersions").findValuesAsText("versionId"))));
        assertThat(new BigDecimal(details.at("/totals/metricContribution").asText())).isEqualByComparingTo("60");
        var expense=query("expense",Map.of("metricIds",List.of("expenseRatio"),"dimension","period"));
        assertThat(metric(expense,"expenseRatio").path("status").asText()).isEqualTo("PENDING");
        fact("revenue_cost","B","2025-12","CNY","10",Map.of("category","收入"));
        var pending=http.ok("POST","/analytics/revenue/query",request);
        for(String key:List.of("revenue","cost","grossProfit","grossMargin"))
            assertThat(metric(pending,key).path("status").asText()).isEqualTo("PENDING");
    }
    @Test void defaultRevenueCardsUseLatestAuthorizedMonthAndChartsUseItsYear() throws Exception {
        for(var period:List.of("2024-12","2025-01","2025-11","2025-12")) {
            String amount=switch(period) {case "2024-12"->"50";case "2025-01"->"200";case "2025-11"->"100";default->"150";};
            fact("revenue_cost","A",period,"CNY",amount,Map.of("category","收入"));
            fact("revenue_cost","A",period,"CNY","30",Map.of("category","成本"));
        }
        fact("revenue_cost","B","2026-01","CNY","999",Map.of("category","收入"));
        var result=http.ok("POST","/analytics/revenue/query",Map.of("periodMode","latest-year","dimension","period"));
        money(result,"revenue","150");money(result,"cost","30");money(result,"grossProfit","120");money(result,"grossMargin","80");
        assertThat(result.path("scope").path("periodFrom").asText()).isEqualTo("2025-01");
        assertThat(result.path("scope").path("periodTo").asText()).isEqualTo("2025-12");
        assertThat(result.path("metricScope").path("periodFrom").asText()).isEqualTo("2025-12");
        assertThat(result.path("metricSourceVersions").size()).isEqualTo(1);
        assertThat(result.path("sourceVersions").size()).isEqualTo(3);
        assertThat(result.path("series").size()).isEqualTo(12);
        var comparisons=metric(result,"revenue").path("comparisons");
        assertThat(new BigDecimal(comparisons.path("previous-year").path("changeRate").asText())).isEqualByComparingTo("200");
        assertThat(new BigDecimal(comparisons.path("previous-period").path("changeRate").asText())).isEqualByComparingTo("50");
        var selected=query("revenue",Map.of("periodFrom","2025-01","periodMode","selected","dimension","period"));
        money(selected,"revenue","450");money(selected,"cost","90");money(selected,"grossProfit","360");
        assertThat(selected.path("metricScope")).isEqualTo(selected.path("scope"));
        assertThat(selected.path("series")).isEqualTo(result.path("series"));
    }
    @Test void defaultRevenuePeriodsRespectBusinessFiltersEmptyAndPinnedScopes() throws Exception {
        fact("revenue_cost","A","2025-11","CNY","20",Map.of("category","收入","projectName","甲"));
        fact("revenue_cost","A","2025-12","CNY","100",Map.of("category","收入","projectName","乙"));
        var filtered=http.ok("POST","/analytics/revenue/query",Map.of("periodMode","latest-year","dimension","none","filters",List.of(Map.of("field","projectName","operator","eq","value","甲"))));
        money(filtered,"revenue","20");assertThat(filtered.path("metricScope").path("periodTo").asText()).isEqualTo("2025-11");
        var empty=http.ok("POST","/analytics/revenue/query",Map.of("periodMode","latest-year","versionIds",List.of()));
        assertThat(empty.path("metrics").get(0).path("status").asText()).isEqualTo("NO_DATA");
        assertThat(empty.path("sourceVersions").isEmpty()).isTrue();
        var pinned=http.ok("POST","/analytics/revenue/query",Map.of("periodMode","latest-year","versionIds",List.of(versions.get("revenue_costA2025-11"))));
        money(pinned,"revenue","20");assertThat(pinned.path("sourceVersions").size()).isEqualTo(1);
        assertThat(metric(pinned,"revenue").path("comparisons").path("previous-period").path("status").asText()).isEqualTo("PENDING");
    }
    @Test void missingAnnualBaselineNamesItsPeriodWhileAvailableMonthComparisonIsReady() throws Exception {
        for(var period:List.of("2025-11","2025-12")) {
            fact("revenue_cost","A",period,"CNY","100",Map.of("category","收入"));
            fact("revenue_cost","A",period,"CNY","30",Map.of("category","成本"));
        }
        var result=http.ok("POST","/analytics/revenue/query",Map.of("periodMode","latest-year"));
        for(var metric:result.path("metrics")) {
            var comparisons=metric.path("comparisons");
            assertThat(comparisons.path("previous-year").path("reason").asText()).contains("2024-12","缺少");
            assertThat(comparisons.path("previous-period").path("status").asText()).isEqualTo("READY");
        }
    }
    @Test void noRevenueDimensionReturnsOnlyWholeScopeWithExactMetricsAndPreservesFilters() throws Exception {
        revenue();
        fact("revenue_cost","A","2025-11","CNY","50.00",Map.of("category","收入","projectName","项目甲"));
        fact("revenue_cost","A","2025-11","CNY","10.00",Map.of("category","成本","projectName","项目甲"));
        fact("revenue_cost","B","2025-12","CNY","999.00",Map.of("category","收入","projectName","项目甲"));
        var result=query("revenue",Map.of("dimension","none","periodFrom","2025-11"));
        money(result,"revenue","200");money(result,"cost","100");money(result,"grossProfit","100");money(result,"grossMargin","50");
        assertThat(result.path("scope").path("dimension").asText()).isEqualTo("none");
        assertThat(result.path("series").isEmpty()).isTrue();assertThat(result.path("table").size()).isEqualTo(4);
        for(var row:result.path("table"))assertThat(row.path("dimension").asText()).isEqualTo("所选范围");
        assertThat(result.path("sourceVersions").size()).isEqualTo(2);
        var filtered=query("revenue",Map.of("dimension","none","periodFrom","2025-11","filters",List.of(Map.of("field","projectName","operator","eq","value","项目甲"))));
        money(filtered,"revenue","150");money(filtered,"grossProfit","50");
        var fixed=query("revenue",Map.of("dimension","none","versionIds",List.of(versions.get("revenue_costA2025-12")),"comparison","previous-year"));
        money(fixed,"revenue","150");assertThat(metric(fixed,"revenue").path("comparison").path("status").asText()).isEqualTo("PENDING");
        var empty=query("revenue",Map.of("dimension","none","versionIds",List.of()));
        assertThat(empty.path("table").isEmpty()).isTrue();assertThat(empty.path("sourceVersions").isEmpty()).isTrue();
    }
    @Test void noRevenueDimensionStillSeparatesCurrenciesAndComputesComparableScope() throws Exception {
        revenue();
        fact("revenue_cost","A","2024-12","CNY","100.00",Map.of("category","收入"));
        fact("revenue_cost","A","2024-12","CNY","50.00",Map.of("category","成本"));
        var compared=query("revenue",Map.of("dimension","none","comparison","previous-year"));
        assertThat(new BigDecimal(metric(compared,"revenue").path("comparison").path("change").asText())).isEqualByComparingTo("50");
        for(var row:compared.path("table"))assertThat(row.path("comparison").path("status").asText()).isEqualTo("READY");
        fact("revenue_cost","A","2025-12","USD","10.00",Map.of("category","收入"));
        fact("revenue_cost","A","2025-12","USD","5.00",Map.of("category","成本"));
        var mixed=query("revenue",Map.of("dimension","none"));
        assertThat(mixed.path("table").size()).isEqualTo(8);
        assertThat(metric(mixed,"revenue").path("value").isNull()).isTrue();
        assertThat(mixed.path("series").isEmpty()).isTrue();
    }
    @Test void exactAccountClassificationSeparatesSharedCategoriesAndPreservesSignedAmounts() throws Exception {
        rule("revenue-classification",Map.of("classificationField","accountCode","revenueCategories",List.of("6001","6051"),"costCategories",List.of("6401"),"revenueSign",1,"costSign",1));
        fact("revenue_cost","A","2025-12","CNY","120",Map.of("accountCode","6001","category","其他"));
        fact("revenue_cost","A","2025-12","CNY","-20",Map.of("accountCode","6051","category","其他"));
        fact("revenue_cost","A","2025-12","CNY","45",Map.of("accountCode","6401","category","其他"));
        fact("revenue_cost","A","2025-12","CNY","-5",Map.of("accountCode","6401","category","其他"));
        var result=query("revenue",Map.of());
        money(result,"revenue","100");money(result,"cost","40");money(result,"grossProfit","60");money(result,"grossMargin","60");
        rule("monthly-requirements",Map.of("requiredDatasets",List.of("revenue_cost"),"requiredRules",List.of()));
        assertThat(http.ok("GET","/releases/checklist?companyId=A&period=2025-12",null).path("ready").asBoolean()).isTrue();
        fact("revenue_cost","A","2025-12","CNY","1",Map.of("accountCode","600101","category","其他"));
        assertThat(metric(query("revenue",Map.of()),"revenue").path("status").asText()).isEqualTo("PENDING");
        assertThat(http.ok("GET","/releases/checklist?companyId=A&period=2025-12",null).path("ready").asBoolean()).isFalse();
    }
    @Test void unsupportedClassificationFieldCannotSilentlyFallBackToCategory() throws Exception {
        revenue();
        rule("revenue-classification",Map.of("classificationField","projectName","revenueCategories",List.of("收入"),"costCategories",List.of("成本"),"revenueSign",1,"costSign",1));
        assertThat(metric(query("revenue",Map.of()),"revenue").path("status").asText()).isEqualTo("PENDING");
        rule("monthly-requirements",Map.of("requiredDatasets",List.of("revenue_cost"),"requiredRules",List.of()));
        assertThat(http.ok("GET","/releases/checklist?companyId=A&period=2025-12",null).path("ready").asBoolean()).isFalse();
    }
    @Test void revenueCardsReturnBothComparisonsWithoutChangingChartBaseline() throws Exception {
        for(var period:List.of("2025-12","2025-11","2024-12")) {
            String income=period.equals("2025-12")?"150":period.equals("2025-11")?"100":"50";
            fact("revenue_cost","A",period,"CNY",income,Map.of("category","收入","projectName","甲"));
            fact("revenue_cost","A",period,"CNY","30",Map.of("category","成本","projectName","甲"));
        }
        for(var mode:List.of("none","previous-year","previous-period")) {
            var result=query("revenue",Map.of("comparison",mode,"dimension","projectName"));
            var comparisons=metric(result,"revenue").path("comparisons");
            assertThat(new BigDecimal(comparisons.path("previous-year").path("changeRate").asText())).isEqualByComparingTo("200");
            assertThat(new BigDecimal(comparisons.path("previous-period").path("changeRate").asText())).isEqualByComparingTo("50");
            assertThat(new BigDecimal(metric(result,"grossMargin").path("comparisons").path("previous-period").path("change").asText())).isEqualByComparingTo("10");
            assertThat(result.path("cardComparisonSources").path("previous-year").path("sourceVersions").size()).isEqualTo(1);
            var chart=metric(result,"revenue").path("comparison");
            if(mode.equals("none")) {
                assertThat(chart.path("status").asText()).isEqualTo("NOT_REQUESTED");
                assertThat(result.path("series").get(0).path("comparison").path("status").asText()).isEqualTo("NOT_REQUESTED");
                assertThat(result.path("comparisonSourceVersions").size()).isZero();
            } else assertThat(new BigDecimal(chart.path("value").asText())).isEqualByComparingTo(mode.equals("previous-year")?"50":"100");
        }
    }
    @Test void revenueCardsKeepMissingZeroAndFixedBaselinesHonest() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","10",Map.of("category","收入"));
        fact("revenue_cost","A","2025-11","CNY","0",Map.of("category","收入"));
        var result=query("revenue",Map.of("metricIds",List.of("revenue")));
        var comparisons=metric(result,"revenue").path("comparisons");
        assertThat(comparisons.path("previous-year").path("status").asText()).isEqualTo("PENDING");
        assertThat(comparisons.path("previous-period").path("changeRate").isNull()).isTrue();
        var pinned=query("revenue",Map.of("metricIds",List.of("revenue"),"versionIds",List.of(versions.get("revenue_costA2025-12"))));
        for(var mode:List.of("previous-year","previous-period")) {
            assertThat(metric(pinned,"revenue").path("comparisons").path(mode).path("status").asText()).isEqualTo("PENDING");
            assertThat(pinned.path("cardComparisonSources").path(mode).path("sourceVersions").size()).isZero();
        }
    }
    @Test void multiMonthCardsAndChartsUseAnnualComparisonOnly() throws Exception {
        for(var period:List.of("2025-10","2025-11","2025-12","2024-11","2024-12")) {
            String income=switch(period) {case "2025-10"->"90";case "2025-11"->"100";case "2025-12"->"150";case "2024-11"->"20";default->"30";};
            fact("revenue_cost","A",period,"CNY",income,Map.of("category","收入","projectName","甲"));
            fact("revenue_cost","A",period,"CNY","30",Map.of("category","成本","projectName","甲"));
        }
        for(var mode:List.of("none","previous-period","previous-year")) {
            var result=query("revenue",Map.of("periodFrom","2025-11","comparison",mode,"dimension","period"));
            money(result,"revenue","250");
            var comparisons=metric(result,"revenue").path("comparisons");
            assertThat(comparisons.has("previous-period")).isFalse();
            assertThat(result.at("/cardComparisonSources/previous-period").isMissingNode()).isTrue();
            assertThat(new BigDecimal(comparisons.path("previous-year").path("changeRate").asText())).isEqualByComparingTo("400");
            if(!mode.equals("none")) {
                assertThat(result.at("/comparisonScope/periodFrom").asText()).isEqualTo("2024-11");
                assertThat(result.at("/comparisonScope/periodTo").asText()).isEqualTo("2024-12");
                assertThat(result.at("/series/0/comparison/dimension").asText()).isEqualTo("2024-11");
            }
        }
    }
    @Test void incompleteBaselineCannotDriveCardsRowsOrRegionalChanges() throws Exception {
        for(var period:List.of("2025-11","2025-12","2024-12")) {
            fact("revenue_cost","A",period,"CNY","100",Map.of("category","收入","projectId","2001801","projectName","甲"));
            fact("revenue_cost","A",period,"CNY","30",Map.of("category","成本","projectId","2001801","projectName","甲"));
        }
        var result=query("revenue",Map.of("periodFrom","2025-11","comparison","previous-year","dimension","projectName","expandedProjects",List.of("20018")));
        money(result,"grossProfit","140");
        for(var card:result.path("metrics")) {
            var prior=card.at("/comparisons/previous-year");
            assertThat(prior.path("status").asText()).isEqualTo("PENDING");
            assertThat(prior.path("reason").asText()).contains("2024-11","基期");
            assertThat(prior.path("value").isNull()).isTrue();
        }
        for(String field:List.of("table","series","projectChildren")) {
            assertThat(result.path(field).size()).isPositive();
            for(var row:result.path(field)) {
                assertThat(row.at("/comparison/status").asText()).isEqualTo("PENDING");
                assertThat(row.at("/comparison/value").isNull()).isTrue();
                assertThat(row.at("/comparison/change").isNull()).isTrue();
            }
        }
    }
    @Test void filteredCurrencyCannotUseAnIncompleteBaseline() throws Exception {
        for(String period:List.of("2025-11","2025-12","2024-12"))
            fact("revenue_cost","A",period,"CNY","50",Map.of("category","收入"));
        fact("revenue_cost","A","2024-11","USD","20",Map.of("category","收入"));
        var result=query("revenue",Map.of("periodFrom","2025-11","currency","CNY","dimension","none",
                "comparison","previous-year","metricIds",List.of("revenue")));
        assertThat(result.at("/metrics/0/comparisons/previous-year/status").asText()).isEqualTo("PENDING");
        assertThat(result.path("comparisonNotice").asText()).contains("2024-11");
        assertThat(result.at("/table/0/comparison/value").isNull()).isTrue();
    }
    @Test void expenseDepartmentHierarchyRollsUpAndDrillsExactly() throws Exception {
        for(String name:List.of("甲-研发-一组","甲-研发-二组","乙-研发-一组","甲","甲-研发部"))
            fact("expense","A","2025-12","CNY","10",Map.of("departmentName",name,"accountCode","66","accountName","66\\销售费用\\职工薪酬\\工资","accountLevel1","销售费用"));
        var request=new HashMap<String,Object>(Map.of("view","special","specialty","职工薪酬","dimension","departmentLevel2"));
        var result=http.ok("POST","/analytics/expense/workspace",request);
        var section=result.at("/sections/0");
        assertThat(section.path("rows")).hasSize(4);
        assertThat(section.path("monthly")).hasSize(4);
        for(var row:section.path("rows"))if(row.path("dimension").asText().equals("甲-研发"))
            assertThat(new BigDecimal(row.path("value").asText())).isEqualByComparingTo("20");
        var q=(com.fasterxml.jackson.databind.node.ObjectNode)section.path("query");
        q.withArray("filters").addObject().put("field","departmentLevel2").put("operator","eq").put("value","甲-研发");
        assertThat(http.ok("POST","/datasets/expense/query",q).path("total").asInt()).isEqualTo(2);
        request.put("dimension","departmentLevel1");
        assertThat(http.ok("POST","/analytics/expense/workspace",request).at("/sections/0/rows")).hasSize(2);
        request.put("dimension","departmentLevel5");
        assertThat(http.ok("POST","/analytics/expense/workspace",request).at("/sections/0/rows")).hasSize(5);
        request.put("dimension","departmentLevel6");
        assertThat(http.send("POST","/analytics/expense/workspace",request).statusCode()).isEqualTo(400);
    }
    @Test void monthlyComparisonUsesActualCompanySetsWithWarning() throws Exception {
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);
        for(String key:List.of("revenue-classification","cost-source"))
            jdbc.update("INSERT INTO fts_rule_version(id,company_id,rule_key,version,status,configuration,reason,created_by) SELECT ?,'B',rule_key,version,status,configuration,reason,created_by FROM fts_rule_version WHERE company_id='A' AND rule_key=?",UUID.randomUUID(),key);
        var project=Map.<String,Object>of("category","收入","projectId","1234501","projectName","项目一","mappedRegion","地区一");
        fact("revenue_cost","A","2025-11","CNY","40",project);
        fact("revenue_cost","A","2025-12","CNY","50",project);
        fact("revenue_cost","B","2025-12","CNY","30",project);
        var result=query("revenue",Map.of("comparison","previous-period","metricIds",List.of("revenue"),"dimension","none","companyIds",List.of("A","B")));
        var mom=result.at("/metrics/0/comparisons/previous-period");
        assertThat(mom.path("status").asText()).isEqualTo("READY");
        assertThat(new BigDecimal(mom.path("change").asText())).isEqualByComparingTo("40");
        assertThat(new BigDecimal(mom.path("changeRate").asText())).isEqualByComparingTo("100");
        assertThat(result.path("companyCoverageNotice").asText()).contains("公司覆盖","B");
        assertThat(result.has("comparisonNotice")).isFalse();
        assertThat(result.at("/table/0/comparison/value").asText()).isEqualTo("40");
        fact("revenue_cost","B","2025-11","CNY","10",Map.of("category","收入","projectId","9999901","projectName","项目二"));
        var expanded=query("revenue",Map.of("comparison","previous-period","metricIds",List.of("revenue"),"dimension","projectName","expandedProjects",List.of("12345")));
        assertThat(expanded.path("companyCoverageNotice").asText()).contains("展开项目","12345","仅本期 B");
    }
    @Test void baselineCannotBorrowAnotherLedgersMonth() throws Exception {
        for(String ledger:List.of("L","other"))
            fact("revenue_cost","A","2025-12","CNY","50",Map.of("category","收入","ledger",ledger));
        fact("revenue_cost","A","2025-11","CNY","20",Map.of("category","收入"));
        var result=query("revenue",Map.of("comparison","previous-period","dimension","period","metricIds",List.of("revenue")));
        assertThat(result.at("/metrics/0/comparisons/previous-period/status").asText()).isEqualTo("PENDING");
        assertThat(result.at("/metrics/0/comparisons/previous-period/reason").asText())
                .contains("2025-11","1/2","A","other").doesNotContain("缺少 2025-11");
        assertThat(result.at("/table/0/comparison/value").isNull()).isTrue();
    }
    @Test void periodGroupLimitKeepsSeriesAndTableAlignedWhenAmountOrderIsAscending() throws Exception {
        for(int i=0;i<205;i++) fact("revenue_cost","A",java.time.YearMonth.of(2000,1).plusMonths(i).toString(),"CNY",String.valueOf(i+1),Map.of("category","收入"));
        var result=query("revenue",Map.of("metricIds",List.of("revenue"),"dimension","period","dimensionOrder","asc","periodFrom","2000-01","periodTo","2017-01"));
        assertThat(result.path("readiness").path("groupsTruncated").asBoolean()).isTrue();
        assertThat(result.path("table").findValuesAsText("dimension")).isEqualTo(result.path("series").findValuesAsText("dimension"));
    }
    @Test void revenueAmountOrderRanksCompleteGroupsBeforeChartLimit() throws Exception {
        for(int i=1;i<=205;i++) fact("revenue_cost","A","2025-12","CNY",String.valueOf(i),Map.of("category","收入","projectName","P"+i));
        var asc=query("revenue",Map.of("metricIds",List.of("revenue"),"dimension","projectName","dimensionOrder","asc"));
        assertThat(asc.path("table").size()).isEqualTo(200);
        assertThat(asc.path("table").get(0).path("dimension").asText()).isEqualTo("P1");
        assertThat(asc.path("table").get(199).path("dimension").asText()).isEqualTo("P200");
        money(asc,"revenue","21115");
        assertThat(asc.path("readiness").path("groupsTruncated").asBoolean()).isTrue();
        var desc=query("revenue",Map.of("metricIds",List.of("revenue"),"dimension","projectName","dimensionOrder","desc"));
        assertThat(desc.path("table").get(0).path("dimension").asText()).isEqualTo("P205");
    }
    @Test void costAmountOrderPreservesExactDecimalsScopeAndChronologicalTrend() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","9007199254740993.02",Map.of("category","成本","counterpartyName","甲"));
        fact("revenue_cost","A","2025-12","CNY","9007199254740993.01",Map.of("category","成本","counterpartyName","乙"));
        fact("revenue_cost","B","2025-12","CNY","0.01",Map.of("category","成本","counterpartyName","无权限"));
        var result=query("revenue",Map.of("metricIds",List.of("cost"),"dimension","counterpartyName","dimensionOrder","asc","versionIds",List.of(versions.get("revenue_costA2025-12"))));
        assertThat(result.path("table").get(0).path("dimension").asText()).isEqualTo("乙");
        assertThat(result.path("table").get(0).path("value").asText()).isEqualTo("9007199254740993.01");
        assertThat(result.path("table").size()).isEqualTo(2);
        var empty=query("revenue",Map.of("metricIds",List.of("cost"),"dimensionOrder","asc","versionIds",List.of()));
        assertThat(empty.path("table").size()).isZero();
    }
    @Test void revenueGroupsReturnExactSharesRankAndAnnualChanges() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","30",Map.of("category","收入","counterpartyName","甲"));
        fact("revenue_cost","A","2025-12","CNY","70",Map.of("category","收入","counterpartyName","乙"));
        fact("revenue_cost","A","2024-12","CNY","20",Map.of("category","收入","counterpartyName","甲"));
        fact("revenue_cost","A","2024-12","CNY","35",Map.of("category","收入","counterpartyName","乙"));
        fact("revenue_cost","B","2025-12","CNY","900",Map.of("category","收入","counterpartyName","乙"));
        var result=query("revenue",Map.of("metricIds",List.of("revenue"),"dimension","counterpartyName","comparison","previous-year"));
        var rows=result.path("table");
        assertThat(rows.get(0).path("dimension").asText()).isEqualTo("乙");
        assertThat(new BigDecimal(rows.get(0).path("share").asText())).isEqualByComparingTo("70");
        var comparison=rows.get(0).path("comparison");
        assertThat(comparison.path("status").asText()).isEqualTo("READY");
        assertThat(new BigDecimal(comparison.path("value").asText())).isEqualByComparingTo("35");
        assertThat(new BigDecimal(comparison.path("change").asText())).isEqualByComparingTo("35");
        assertThat(new BigDecimal(comparison.path("changeRate").asText())).isEqualByComparingTo("100");
        assertThat(result.path("comparisonSourceVersions").size()).isEqualTo(1);
    }
    @Test void missingPriorGroupAndZeroShareDenominatorAreNotInventedAsZero() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","0",Map.of("category","收入","projectName","新项目"));
        fact("revenue_cost","A","2024-12","CNY","10",Map.of("category","收入","projectName","旧项目"));
        var row=query("revenue",Map.of("metricIds",List.of("revenue"),"dimension","projectName","comparison","previous-year")).path("table").get(0);
        assertThat(row.path("share").isNull()).isTrue();
        assertThat(row.path("shareStatus").asText()).isEqualTo("UNDEFINED");
        assertThat(row.path("comparison").path("status").asText()).isEqualTo("PENDING");
        assertThat(row.path("comparison").path("change").isNull()).isTrue();
    }
    @Test void sameProjectCanSplitByMappedRegionAndDrillToExactNullableFields() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","60",Map.of("category","收入","projectName","游戏 / 一","mappedRegion","境内"));
        fact("revenue_cost","A","2025-12","CNY","30",Map.of("category","收入","projectName","游戏 / 一","mappedRegion","境外"));
        fact("revenue_cost","A","2025-12","CNY","10",Map.of("category","收入","projectName","游戏 / 一"));
        var split=query("revenue",Map.of("metricIds",List.of("revenue"),"dimension","projectRegion"));
        assertThat(split.path("table").size()).isEqualTo(3);
        var filters=split.path("table").get(0).path("dimensionFilters");
        assertThat(filters.get(0).path("field").asText()).isEqualTo("projectCode");
        assertThat(filters.get(0).path("value").asText()).isEqualTo(syntheticProjectCodes.get("游戏 / 一"));
        assertThat(filters.get(1).path("value").asText()).isEqualTo("境内");
        assertThat(split.path("table").get(2).path("dimensionFilters").get(1).path("value").isNull()).isTrue();
        var detail=http.ok("POST","/datasets/revenue_cost/query",Map.of("companyIds",List.of("A"),"periodFrom","2025-12","periodTo","2025-12","versionIds",List.of(versions.get("revenue_costA2025-12").toString()),"filters",mapper.convertValue(split.path("table").get(2).path("dimensionFilters"),List.class)));
        assertThat(detail.path("total").asInt()).isEqualTo(1);
        assertThat(detail.path("items").get(0).path("values").path("amount").asText()).isEqualTo("10");
        var merged=query("revenue",Map.of("metricIds",List.of("revenue"),"dimension","projectName"));
        assertThat(merged.path("table").size()).isEqualTo(1);money(merged,"revenue","100");
    }
    @Test void analyticsHonorsExplicitEmptyAndHistoricalSourceVersionScopes() throws Exception {
        revenue();UUID version=versions.get("revenue_costA2025-12");
        var empty=query("revenue",Map.of("versionIds",List.of(),"metricIds",List.of("revenue")));
        assertThat(metric(empty,"revenue").path("status").asText()).isEqualTo("NO_DATA");
        assertThat(empty.path("sourceVersions").size()).isZero();
        jdbc.update("UPDATE fts_data_partition SET active_version_id=NULL WHERE active_version_id=?",version);
        money(query("revenue",Map.of("versionIds",List.of(version.toString()))),"revenue","150");
    }
    @Test void fixedSourcesDoNotGuessComparableScopeAndExpenseDoesNotReadUnselectedDenominator() throws Exception {
        revenue();fact("revenue_cost","A","2024-12","CNY","100",Map.of("category","收入"));
        var pinned=query("revenue",Map.of("versionIds",List.of(versions.get("revenue_costA2025-12").toString()),"comparison","previous-year"));
        assertThat(metric(pinned,"revenue").path("comparison").path("status").asText()).isEqualTo("PENDING");
        assertThat(pinned.path("comparisonSourceVersions").size()).isZero();
        fact("expense","A","2025-12","CNY","23",Map.of("departmentName","合成部门"));
        money(query("expense",Map.of("metricIds",List.of("expense"),"versionIds",List.of(versions.get("expenseA2025-12").toString()))),"expense","23");
        var unsupported=http.send("POST","/analytics/expense/query",Map.of("metricIds",List.of("expenseRatio"),"versionIds",List.of(versions.get("expenseA2025-12").toString())));
        assertThat(unsupported.statusCode()).isEqualTo(400);assertThat(http.json(unsupported).path("code").asText()).isEqualTo("MULTI_DATASET_FIXED_SCOPE");
    }
    @Test void monthlyComparisonAlignsPeriodsAndKeepsZeroBaseRateUndefined() throws Exception {
        fact("revenue_cost","A","2025-11","CNY","30",Map.of("category","收入"));
        fact("revenue_cost","A","2025-12","CNY","10",Map.of("category","收入"));
        fact("revenue_cost","A","2024-11","CNY","15",Map.of("category","收入"));
        fact("revenue_cost","A","2024-12","CNY","0",Map.of("category","收入"));
        var result=query("revenue",Map.of("metricIds",List.of("revenue"),"dimension","period","periodFrom","2025-11","comparison","previous-year"));
        assertThat(result.path("table").get(0).path("dimension").asText()).isEqualTo("2025-11");
        assertThat(result.path("series").get(0).path("comparison").path("dimension").asText()).isEqualTo("2024-11");
        assertThat(new BigDecimal(result.path("table").get(0).path("comparison").path("changeRate").asText())).isEqualByComparingTo("100");
        assertThat(result.path("table").get(1).path("comparison").path("changeRate").isNull()).isTrue();
    }
    @Test void exactFinancialTotalsAndDimensionsExcludeForeignCompanies() throws Exception {
        revenue();fact("revenue_cost","B","2025-12","CNY","8888.00",Map.of("category","收入"));
        var result=query("revenue",Map.of("dimension","projectName"));
        money(result,"revenue","150.00");money(result,"cost","90.00");money(result,"grossProfit","60.00");money(result,"grossMargin","40");
        assertThat(result.path("table").toString()).contains("项目甲","项目乙").doesNotContain("8888");
        assertThat(result.path("sourceVersions").size()).isGreaterThan(0);
    }
    @Test void unknownShareDenominatorStaysPendingAndLossGroupsRemainUnallocated() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","0",Map.of("category","收入","projectName","缺数"));
        fact("revenue_cost","A","2025-12","CNY",null,Map.of("category","收入","projectName","缺数"));
        var pending=query("revenue",Map.of("metricIds",List.of("revenue")));
        assertThat(pending.path("table").get(0).path("shareStatus").asText()).isEqualTo("PENDING");
    }
    @Test void projectProfitDistinguishesMissingCostFromExplicitZero() throws Exception {
        revenue();
        var request=Map.<String,Object>of("dimension","projectName");
        var result=query("revenue",request);
        money(result,"grossProfit","60");money(result,"grossMargin","40");
        var pending=new HashSet<String>();
        for(var row:result.path("table")) {
            var metric=row.path("metric").asText();
            if(!row.path("dimension").asText().equals("项目乙") || !Set.of("grossProfit","grossMargin").contains(metric)) continue;
            assertThat(row.path("status").asText()).isEqualTo("PENDING");
            assertThat(row.path("value").isNull()).isTrue();
            pending.add(metric);
        }
        assertThat(pending).containsExactlyInAnyOrder("grossProfit","grossMargin");
        fact("revenue_cost","A","2025-12","CNY","0",Map.of("category","成本","projectName","项目乙"));
        var complete=query("revenue",request);
        for(var row:complete.path("table")) {
            var metric=row.path("metric").asText();
            if(!row.path("dimension").asText().equals("项目乙") || !pending.remove(metric)) continue;
            assertThat(row.path("status").asText()).isEqualTo("READY");
            assertThat(new BigDecimal(row.path("value").asText())).isEqualByComparingTo(metric.equals("grossProfit")?"50":"100");
        }
        assertThat(pending).isEmpty();
    }
    @Test void negativeGrossProfitListDoesNotAllocateUnassignedCosts() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","100",Map.of("category","收入","projectName","亏损项目"));
        fact("revenue_cost","A","2025-12","CNY","110",Map.of("category","成本","projectName","亏损项目"));
        fact("revenue_cost","A","2025-12","CNY","20",Map.of("category","成本"));
        var result=query("revenue",Map.of("dimension","projectName"));
        assertThat(result.path("lossProjectsStatus").asText()).isEqualTo("READY");
        assertThat(result.path("lossProjects").size()).isEqualTo(2);
        var losses=new ArrayList<JsonNode>();result.path("lossProjects").forEach(losses::add);
        assertThat(losses.stream().filter(row->row.path("dimension").asText().equals("亏损项目")).findFirst().orElseThrow().path("value").asText()).isEqualTo("-10");
        assertThat(losses.stream().anyMatch(row->row.path("dimension").isNull() && row.path("value").asText().equals("-20"))).isTrue();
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

    @Test void expenseAccountsAreNotRevenueAccounts() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","450",Map.of("category","收入","accountCode","6001","accountName","主营"));
        fact("expense","A","2025-12","CNY","45",Map.of("accountCode","6601","accountName","销售"));
        for(var dim: List.of("accountCode","accountName")) {
            var result=query("expense",Map.of("dimension",dim));
            money(result,"expenseRatio","10");
            assertThat(result.path("table").size()).isEqualTo(1);
            assertThat(result.path("table").get(0).path("metric").asText()).isEqualTo("expense");
            assertThat(metric(result,"expenseRatio").path("dimensionNotice").asText()).contains("科目");
            assertThat(result.path("series").size()).isEqualTo(2);
        }
        var filtered=query("expense",Map.of("dimension","period","filters",List.of(Map.of("field","accountCode","operator","eq","value","6601"))));
        assertThat(metric(filtered,"expenseRatio").path("status").asText()).isEqualTo("PENDING");
        assertThat(metric(filtered,"expenseRatio").path("reasons").toString()).contains("科目");
    }

    @Test void incompatibleInvestmentDimensionsDoNotSubstituteFundNamesOrAccounts() throws Exception {
        fact("investment_position","A","2025-12-31","CNY","100",Map.of("investeeName","甲企业","investeeId","I1"));
        fact("fund_position","A","2025-12-31","CNY","20",Map.of("fundName","乙基金","fundId","F1"));
        fact("investment_pnl","A","2025-12","CNY","5",Map.of("accountCode","6101","accountName","投资收益"));
        rule("investment-pnl",Map.of("accountCodes",List.of("6101"),"sign",1));
        var result=query("investment",Map.of("dimension","investeeName"));
        money(result,"carryingValue","100"); money(result,"fundCarryingValue","20"); money(result,"investmentPnl","5");
        assertThat(result.path("table").size()).isEqualTo(2);
        for(var row:result.path("table")) assertThat(row.path("dimension").asText()).isEqualTo("甲企业");
        for(var name:List.of("fundCarryingValue","investmentPnl"))
            assertThat(metric(result,name).path("dimensionNotice").asText()).isNotBlank();
        var funds=query("investment",Map.of("dimension","fundName","metricIds",List.of("fundCarryingValue")));
        assertThat(funds.path("table").get(0).path("dimension").asText()).isEqualTo("乙基金");
    }

    @Test void projectPanelUsesCardMonthAndDoesNotInventMissingCosts() throws Exception {
        revenue();
        fact("revenue_cost","A","2025-11","CNY","900",Map.of("category","收入","projectName","上月项目"));
        var result=http.ok("POST","/analytics/revenue/query",Map.of("periodMode","latest-year","dimension","period"));
        var projects=result.path("cardProjects");
        assertThat(projects.path("status").asText()).isEqualTo("READY");
        assertThat(projects.path("rows").size()).isEqualTo(2);
        var first=projects.path("rows").get(0);
        assertThat(first.path("dimension").asText()).isEqualTo("项目甲");
        assertThat(new BigDecimal(first.path("value").asText())).isEqualByComparingTo("100");
        assertThat(new BigDecimal(first.path("profit").asText())).isEqualByComparingTo("10");
        assertThat(new BigDecimal(first.path("share").asText())).isEqualByComparingTo("66.6667");
        assertThat(projects.path("rows").get(1).path("profit").isNull()).isTrue();
        assertThat(projects.path("rows").get(1).path("costPresent").asBoolean()).isFalse();
        var pinned=query("revenue",Map.of("versionIds",List.of(),"dimension","period"));
        assertThat(pinned.path("cardProjects").path("rows").size()).isZero();
    }

    @Test void projectPanelUsesTheSameCodeGroupsAndPinnedFiltersAsProfitDrilldown() throws Exception {
        fact("revenue_cost","A","2025-12","CNY","100",Map.of("category","收入","projectId","20018","projectName","合成项目"));
        fact("revenue_cost","A","2025-12","CNY","60",Map.of("category","收入","projectId"," 2001804 ","projectName","地区别名"));
        fact("revenue_cost","A","2025-12","CNY","50",Map.of("category","成本","projectId","2001804","projectName","成本别名"));
        fact("revenue_cost","A","2025-12","CNY","40",Map.of("category","收入","projectId","30018","projectName","合成项目"));
        var result=query("revenue",Map.of("dimension","period"));
        var projects=result.path("cardProjects");
        assertThat(projects.path("count").asInt()).isEqualTo(2);
        var first=projects.at("/rows/0");
        var second=projects.at("/rows/1");
        assertThat(first.path("dimension").asText()).isEqualTo("合成项目");
        assertThat(second.path("dimension").asText()).isEqualTo("合成项目");
        assertThat(first.path("projectGroup").asText()).isEqualTo("20018");
        assertThat(second.path("projectGroup").asText()).isEqualTo("30018");
        assertThat(first.path("dimensionKey").asText()).isNotEqualTo(second.path("dimensionKey").asText());
        assertThat(new BigDecimal(first.path("value").asText())).isEqualByComparingTo("160");
        assertThat(new BigDecimal(first.path("share").asText())).isEqualByComparingTo("80");
        assertThat(new BigDecimal(first.path("profit").asText())).isEqualByComparingTo("110");
        assertThat(second.path("profit").isNull()).isTrue();
        assertThat(first.at("/dimensionFilters/0/field").asText()).isEqualTo("projectGroup");
        var details=http.ok("POST","/datasets/revenue_cost/query",Map.of(
                "periodFrom","2025-12","periodTo","2025-12","filters",first.path("dimensionFilters"),
                "versionIds",result.path("metricSourceVersions").findValuesAsText("versionId"),
                "revenueSource",Map.of("metric","grossProfit",
                        "ruleVersionIds",result.path("metricRuleVersions").findValuesAsText("versionId"))));
        assertThat(details.path("total").asInt()).isEqualTo(3);
        assertThat(new BigDecimal(details.at("/totals/metricContribution").asText())).isEqualByComparingTo("110");
    }

    @Test void annualGapsDoNotSuppressCompleteMonthsOrCreateZeroAmounts() throws Exception {
        revenue();
        rule("monthly-requirements",Map.of("requiredDatasets",List.of("revenue_cost")));
        var result=query("revenue",Map.of("periodFrom","2025-11","dimension","period"));
        assertThat(metric(result,"revenue").path("status").asText()).isEqualTo("PENDING");
        assertThat(result.path("series").size()).isEqualTo(4);
        for(var row:result.path("series")) {
            assertThat(row.path("dimension").asText()).isEqualTo("2025-12");
            assertThat(row.path("status").asText()).isEqualTo("READY");
            assertThat(row.path("share").isTextual()).isFalse();
        }
        assertThat(result.path("table").get(0).path("status").asText()).isEqualTo("READY");
        fact("revenue_cost","A","2025-11","CNY","150",Map.of("category","收入"));
        var complete=query("revenue",Map.of("periodFrom","2025-11","dimension","period"));
        assertThat(new BigDecimal(complete.path("series").get(0).path("share").asText())).isEqualByComparingTo("50");
    }
    @Test void confirmedRulesCannotSubstituteForMissingCompanyIncome() throws Exception {
        revenue();
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);
        jdbc.update("INSERT INTO fts_rule_version(id,company_id,rule_key,version,status,configuration,reason,created_by) SELECT ?,'B',rule_key,version,status,configuration,reason,created_by FROM fts_rule_version WHERE company_id='A' AND rule_key='revenue-classification'",UUID.randomUUID());
        fact("expense","B","2025-12","CNY","15",Map.of("departmentName","合成部门"));
        var result=query("expense",Map.of("dimension","period"));
        assertThat(metric(result,"expenseRatio").path("status").asText()).isEqualTo("PENDING");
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
