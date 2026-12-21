package com.youzu.fts.releases;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.datasets.DatasetCatalog;
import com.youzu.fts.jobs.DurableWorker;
import com.youzu.fts.jobs.JobHandler;
import com.youzu.fts.jobs.JobQueue;
import java.io.ByteArrayInputStream;
import java.math.BigDecimal;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={"server.servlet.session.cookie.secure=false","fts.bootstrap.enabled=false","fts.worker.enabled=false"})
class WorkflowHttpIntegrationTest {
    @DynamicPropertySource static void database(DynamicPropertyRegistry r) {
        String url=System.getenv().getOrDefault("FTS_TEST_DB_URL","jdbc:postgresql://127.0.0.1:55432/fts_test");
        r.add("spring.datasource.url",()->url+(url.contains("?")?"&":"?")+"currentSchema=fts_workflow_test");
        r.add("spring.datasource.username",()->System.getenv().getOrDefault("FTS_TEST_DB_USER","fts"));
        r.add("spring.datasource.password",()->System.getenv().getOrDefault("FTS_TEST_DB_PASSWORD",""));
        r.add("spring.flyway.schemas",()->"fts_workflow_test");r.add("spring.flyway.default-schema",()->"fts_workflow_test");
    }
    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    @Autowired DatasetCatalog catalog;
    @Autowired JobQueue jobs;
    @Autowired List<JobHandler> handlers;
    @Autowired org.springframework.beans.factory.config.AutowireCapableBeanFactory beanFactory;
    UUID owner,partition,version,fxRule;
    Browser reviewer,other,maintainer;
    static final String PASSWORD="Synthetic-workflow-2026!";
    @BeforeEach void fixture() throws Exception {
        jdbc.execute("TRUNCATE fts_user,fts_company,fts_template CASCADE");
        jdbc.update("INSERT INTO fts_company(id,name) VALUES ('A','合成甲'),('B','合成乙')");
        owner=user("reviewer","REVIEWER","A");user("other","REVIEWER","A");user("maintainer","MAINTAINER","A");user("foreign","REVIEWER","B");
        for(var definition:catalog.datasets())jdbc.update("INSERT INTO fts_template(id,dataset,version,manifest,manifest_hash) VALUES (?,?,?,?::jsonb,?)",definition.manifest().path("id").asText(),definition.id(),definition.version(),definition.manifest().toString(),com.youzu.fts.imports.ImportJson.hash(definition.manifest().toString()));
        partition=partition("expense","A","2025-12",null,"L");version=version(partition,"expense","A",List.of("0.10","0.20","7.00"));
        var foreign=partition("expense","B","2025-12",null,"L");version(foreign,"expense","B",List.of("8888.88"));
        reviewer=new Browser("reviewer");other=new Browser("other");maintainer=new Browser("maintainer");
    }
    UUID user(String name,String role,String company) {
        UUID id=UUID.randomUUID();jdbc.update("INSERT INTO fts_user(id,username,display_name,password_hash) VALUES (?,?,?,?)",id,name,name,new BCryptPasswordEncoder(4).encode(PASSWORD));
        jdbc.update("INSERT INTO fts_user_role VALUES (?,?)",id,role);jdbc.update("INSERT INTO fts_user_company VALUES (?,?)",id,company);
        for(String module:List.of("releases","expense","investment","master"))jdbc.update("INSERT INTO fts_user_module VALUES (?,?)",id,module);return id;
    }
    UUID partition(String dataset,String company,String period,String date,String ledger) {
        UUID id=UUID.randomUUID();jdbc.update("INSERT INTO fts_data_partition(id,dataset,company_id,partition_key,key_hash,period,as_of_date,ledger) VALUES (?,?,?,'{}',?,?,?::date,?)",id,dataset,company,id.toString(),period,date,ledger);return id;
    }
    UUID version(UUID part,String dataset,String company,List<String> amounts) throws Exception {
        return version(part,dataset,company,amounts,java.util.Collections.nCopies(amounts.size(),null));
    }
    UUID createVersion(UUID part,String dataset,String company,int rowCount,UUID batch) throws Exception {
        UUID id=UUID.randomUUID();var def=catalog.dataset(dataset);
        jdbc.update("INSERT INTO fts_import_batch(id,owner_id,template_id,template_version,dataset,module,filename,source_path,source_sha256,source_size,status,company_ids,idempotency_key) VALUES (?,?,?,?,?,?,'synthetic.xlsx','synthetic','synthetic',1,'APPLIED',?::jsonb,?)",batch,owner,def.manifest().path("id").asText(),def.version(),dataset,def.module(),mapper.writeValueAsString(List.of(company)),batch.toString());
        jdbc.update("INSERT INTO fts_partition_version(id,partition_id,batch_id,row_count) VALUES (?,?,?,?)",id,part,batch,rowCount);
        return id;
    }
    UUID version(UUID part,String dataset,String company,List<String> amounts,List<String> categories) throws Exception {
        UUID batch=UUID.randomUUID(),id=createVersion(part,dataset,company,amounts.size(),batch);
        var context=jdbc.queryForMap("SELECT period,as_of_date,ledger FROM fts_data_partition WHERE id=?",part);
        for(int index=0;index<amounts.size();index++) {
            String department=index<2?"D1":"D2";var values=new java.util.LinkedHashMap<String,Object>();values.put("companyId",company);values.put("period",context.get("period"));values.put("asOfDate",context.get("as_of_date")==null?null:context.get("as_of_date").toString());values.put("departmentId",department);values.put("category",categories.get(index));values.put("amount",amounts.get(index));values.put("unit","元");values.put("amountCurrency","CNY");String json=mapper.writeValueAsString(values);
            jdbc.update("INSERT INTO fts_data_row(id,dataset,company_id,ledger,period,as_of_date,currency,department_id,category,amount,unit,values_json,source_values_json,batch_id,sheet_name,row_number,partition_version_id) VALUES (?,?,?,?,?,?,'CNY',?,?,?,'元',?::jsonb,?::jsonb,?,'数据',?,?)",UUID.randomUUID(),dataset,company,context.get("ledger"),context.get("period"),context.get("as_of_date"),department,categories.get(index),amounts.get(index)==null?null:new BigDecimal(amounts.get(index)),json,json,batch,index+2,id);
        }
        jdbc.update("UPDATE fts_data_partition SET active_version_id=?,revision=revision+1 WHERE id=?",id,part);return id;
    }
    UUID rule(String key,String status,Map<String,Object> configuration) throws Exception {
        UUID id=UUID.randomUUID();int v=jdbc.queryForObject("SELECT coalesce(max(version),0)+1 FROM fts_rule_version WHERE company_id='A' AND rule_key=?",Integer.class,key);
        jdbc.update("INSERT INTO fts_rule_version(id,company_id,rule_key,version,status,configuration,reason,created_by) VALUES (?,'A',?,?,?,?::jsonb,'合成规则',?)",id,key,v,status,mapper.writeValueAsString(configuration),owner);return id;
    }
    void readyRules() throws Exception {fxRule=rule("fx-policy","ACTIVE",Map.of("confirmed",true));rule("monthly-requirements","ACTIVE",Map.of("requiredDatasets",List.of("expense"),"requiredRules",List.of("fx-policy")));}
    UUID taxVersion(String dataset,List<Map<String,String>> rows) throws Exception {
        UUID part=partition(dataset,"A","2025-12",null,null),batch=UUID.randomUUID();
        UUID id=createVersion(part,dataset,"A",rows.size(),batch);
        int number=2;
        for(var row:rows) {
            var fields=new java.util.LinkedHashMap<>(Map.of("companyId","A","period","2025-12","category","合成地区",
                "sourceFile","synthetic.xlsx","sourceSheet","原表","sourceCell","A2","sourcePeriod","2025","basis","原表源值"));
            fields.putAll(row);
            var json=mapper.writeValueAsString(fields);
            jdbc.update("""
                INSERT INTO fts_data_row(id,dataset,company_id,period,currency,unit,values_json,source_values_json,batch_id,sheet_name,row_number,partition_version_id)
                VALUES (?,?,'A','2025-12',?,?,?::jsonb,?::jsonb,?,'数据',?,?)
                """,UUID.randomUUID(),dataset,row.get("currency"),row.get("unit"),json,json,batch,number++,id);
        }
        jdbc.update("UPDATE fts_data_partition SET active_version_id=?,revision=revision+1 WHERE id=?",id,part);
        return id;
    }
    @Test void taxSourceRowsPublishAndReplayWithoutInventingMonetaryAmounts() throws Exception {
        readyRules();
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'tax')",owner);
        var cases=taxVersion("tax_case",List.of(Map.of("caseId","T1","description","合成事项","status","待处理")));
        var observations=taxVersion("tax_observation",List.of(
            Map.of("report","payments","metric","inflow","value","10.25","currency","CNY","unit","元"),
            Map.of("report","research","metric","staffRatio","value","0","unit","%"),
            Map.of("report","risk-overview","metric","riskCount","value","2","unit","项")));
        var check=checklist();
        assertThat(check.path("ready").asBoolean()).as(check.path("blockingReasons").toString()).isTrue();
        assertThat(checklistDataset(check,"tax_case").path("required").asBoolean()).isFalse();
        var release=reviewer.ok("POST","/releases",publishBody(check),201);
        assertThat(release.path("manifest").toString()).contains(cases.toString(),observations.toString());
        var replay=reviewer.ok("POST","/tax/tax_observation/query",Map.of("releaseId",release.path("id").asText()),200);
        assertThat(replay.path("total").asInt()).isEqualTo(3);
        assertThat(replay.path("items").toString()).contains("10.25");
    }
    @ParameterizedTest @ValueSource(strings={"value","currency","unit"})
    void taxUnconfirmedObservationsBlockPublicationWithAnActionableReason(String field) throws Exception {
        readyRules();
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'tax')",owner);
        var row=new java.util.HashMap<>(Map.of("report","payments","metric","inflow","value","10","currency","CNY","unit","元"));
        if(field.equals("unit"))row.put(field,"未确认");else row.remove(field);
        taxVersion("tax_observation",List.of(row));
        var check=checklist();
        assertThat(check.path("blockingReasons").toString()).contains("税务指标源值",Map.of("value","源表数值","currency","原表币种","unit","原表单位").get(field));
        assertThat(checklistDataset(check,"tax_observation").path("status").asText()).isEqualTo("PENDING");
        assertThat(reviewer.send("POST","/releases",publishBody(check)).statusCode()).isEqualTo(422);
    }
    @ParameterizedTest
    @CsvSource({"payments,inflow,%,,金额", "payments,inflow,项,CNY,金额", "research,staffRatio,万元,CNY,百分比",
        "risk-overview,completion,项,,百分比", "risk-details,categoryCount,人,,事项数量",
        "payments,staffRatio,%,,专题", "invoice,unknownMetric,元,CNY,专题"})
    void taxUnitsMustMatchTheApprovedReportAndMetric(String report,String metric,String unit,String currency,String expected) throws Exception {
        readyRules();
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'tax')",owner);
        var row=new java.util.HashMap<>(Map.of("report",report,"metric",metric,"value","100","unit",unit));
        if(currency!=null)row.put("currency",currency);
        taxVersion("tax_observation",List.of(row,
            Map.of("report","payments","metric","outflow","value","10","unit","万元","currency","CNY")));
        var check=checklist();
        assertThat(check.path("blockingReasons").toString()).contains("税务指标源值",expected);
        assertThat(checklistDataset(check,"tax_observation").path("status").asText()).isEqualTo("PENDING");
        assertThat(reviewer.send("POST","/releases",publishBody(check)).statusCode()).isEqualTo(422);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_month_release",Long.class)).isZero();
    }
    @Test void invalidRuleActivationCannotSupersedeTheLastConfirmedVersion() throws Exception {
        var rule="revenue-classification";
        var body=new java.util.HashMap<String,Object>(Map.of("id",rule,"companyId","A","name","合成分类","reason","核对"));
        body.put("data",Map.of("status","ACTIVE","revenueCategories",List.of("收入"),"costCategories",List.of("成本"),"revenueSign",1,"costSign",1));
        var original=maintainer.ok("POST","/master/rules",body,201);
        body.put("expectedVersion",1);
        body.put("data",Map.of("status","ACTIVE","revenueCategories",List.of("收入"),"costCategories",List.of("收入"),"revenueSign",1,"costSign",1));
        var error=maintainer.ok("PUT","/master/rules/"+rule,body,422);
        assertThat(error.toString()).contains("INVALID_RULE_CONFIGURATION","收入");
        var history=maintainer.ok("GET","/master/rules/"+rule+"/versions?companyId=A",null,200);
        assertThat(history.path("total").asInt()).isOne();
        assertThat(jdbc.queryForList("SELECT id::text FROM fts_rule_version WHERE company_id='A' AND rule_key=?",String.class,rule))
            .containsExactly(original.path("versionId").asText());
    }
    @Test void invalidRuleCreationFailsOnlyOnActivation() throws Exception {
        var body=new java.util.HashMap<String,Object>(Map.of("id","investment-pnl","companyId","A","name","合成损益","reason","核对"));
        body.put("data",Map.of("status","ACTIVE","accountCodes",List.of("6001","600101"),"sign",1));
        maintainer.ok("POST","/master/rules",body,422);
        body.put("data",Map.of("status","PENDING","accountCodes",List.of("6001","600101"),"sign",1));
        assertThat(maintainer.ok("POST","/master/rules",body,201).path("version").asInt()).isOne();
    }
    JsonNode checklist() throws Exception{return reviewer.ok("GET","/releases/checklist?companyId=A&period=2025-12",null,200);}
    Map<String,Object> publishBody(JsonNode checklist){return Map.of("companyId","A","period","2025-12","note","合成发布","expectedVersions",checklist.path("expectedVersions").asText());}
    // Guessing requirements or treating an empty dataset as complete must fail.
    @Test void missingRequirementsAndMissingRequiredDatasetPreventPublication() throws Exception {
        var absent=checklist();assertThat(absent.path("ready").asBoolean()).isFalse();assertThat(absent.path("requirementsConfigured").asBoolean()).isFalse();assertThat(reviewer.send("POST","/releases",publishBody(absent)).statusCode()).isEqualTo(422);
        rule("monthly-requirements","ACTIVE",Map.of("requiredDatasets",List.of("expense","investment_pnl"),"requiredRules",List.of()));var incomplete=checklist();assertThat(incomplete.path("ready").asBoolean()).isFalse();assertThat(reviewer.send("POST","/releases",publishBody(incomplete)).statusCode()).isEqualTo(422);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_month_release",Long.class)).isZero();
    }
    @Test void unknownDatasetRequirementsRemainAnExplicitPendingChecklist() throws Exception {
        rule("monthly-requirements","ACTIVE",Map.of("requiredDatasets",List.of("unknown-dataset"),"requiredRules",List.of()));var check=checklist();assertThat(check.path("ready").asBoolean()).isFalse();assertThat(check.path("requirementsConfigured").asBoolean()).isFalse();assertThat(reviewer.send("POST","/releases",publishBody(check)).statusCode()).isEqualTo(422);
    }
    @Test void pendingLatestRequiredRuleCannotFallBackToAnOlderActiveRule() throws Exception {
        readyRules();rule("fx-policy","PENDING",Map.of("confirmed",false));var check=checklist();assertThat(check.path("ready").asBoolean()).isFalse();assertThat(check.path("missingRules").toString()).contains("fx-policy","PENDING");assertThat(reviewer.send("POST","/releases",publishBody(check)).statusCode()).isEqualTo(422);
    }
    @Test void reviewerPublishesPinsRulesReopensWithReasonAndOldFactsRemainReadable() throws Exception {
        readyRules();UUID disabled=rule("optional-risk","DISABLED",Map.of("confirmed",false));var check=checklist();assertThat(check.path("ready").asBoolean()).isTrue();assertThat(maintainer.send("POST","/releases",publishBody(check)).statusCode()).isEqualTo(403);
        var release=reviewer.ok("POST","/releases",publishBody(check),201);String id=release.path("id").asText();assertThat(release.path("manifest").path("partitions").toString()).contains(version.toString());assertThat(release.path("ruleVersions").toString()).contains(fxRule.toString(),disabled.toString());assertThat(checklist().path("status").asText()).isEqualTo("LOCKED");
        assertThat(reviewer.send("POST","/releases/"+id+"/reopen",Map.of("reason","")).statusCode()).isEqualTo(400);assertThat(checklist().path("status").asText()).isEqualTo("LOCKED");
        reviewer.ok("POST","/releases/"+id+"/reopen",Map.of("reason","经批准修订"),200);version(partition,"expense","A",List.of("99.00"));rule("fx-policy","ACTIVE",Map.of("confirmed",true,"revised",true));
        var replay=reviewer.ok("POST","/datasets/expense/query",Map.of("releaseId",id,"filters",List.of(Map.of("field","departmentId","operator","eq","value","D1"))),200);assertThat(new BigDecimal(replay.path("totals").path("amount").asText())).isEqualByComparingTo("0.30");
        var history=reviewer.ok("GET","/releases/"+id,null,200);assertThat(history.path("ruleVersions").toString()).contains(fxRule.toString());assertThat(history.path("status").asText()).isEqualTo("HISTORICAL");assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_audit_event WHERE action='MONTH_REOPENED'",Long.class)).isEqualTo(1L);
    }
    @Test void activeButInvalidKnownMetricConfigurationStillBlocksPublication() throws Exception {
        readyRules();rule("cost-source","ACTIVE",Map.of("source","UNSUPPORTED"));rule("monthly-requirements","ACTIVE",Map.of("requiredDatasets",List.of("expense"),"requiredRules",List.of("cost-source")));
        var check=checklist();assertThat(check.path("ready").asBoolean()).isFalse();assertThat(check.path("missingRules").toString()).contains("cost-source");assertThat(reviewer.send("POST","/releases",publishBody(check)).statusCode()).isEqualTo(422);
    }
    void revenueRequirements() throws Exception {
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'revenue')",owner);
        rule("revenue-classification","ACTIVE",Map.of("revenueCategories",List.of("销售"),"costCategories",List.of("支出"),"revenueSign",1,"costSign",1));
        rule("cost-source","ACTIVE",Map.of("dataset","revenue_cost"));
        rule("monthly-requirements","ACTIVE",Map.of("requiredDatasets",List.of("revenue_cost"),"requiredRules",List.of("revenue-classification")));
    }
    UUID categorizedVersion(UUID partition,String company,String... categories) throws Exception {
        return version(partition,"revenue_cost",company,java.util.Collections.nCopies(categories.length,"1.00"),java.util.Arrays.asList(categories));
    }
    @ParameterizedTest @NullSource @ValueSource(strings={"未确认"})
    void validClassificationRulesCannotPublishUnknownOrNullCategories(String category) throws Exception {
        revenueRequirements();categorizedVersion(partition("revenue_cost","A","2025-12",null,"L"),"A","销售",category);
        jdbc.update("INSERT INTO fts_rule_version(id,company_id,rule_key,version,status,configuration,reason,created_by) VALUES (?,'B','revenue-classification',1,'ACTIVE',?::jsonb,'合成规则',?)",UUID.randomUUID(),mapper.writeValueAsString(Map.of("revenueCategories",List.of("未确认"),"costCategories",List.of("成本"),"revenueSign",1,"costSign",1)),owner);
        var check=checklist();assertThat(check.path("requirementsConfigured").asBoolean()).isTrue();assertThat(check.path("missingRules")).isEmpty();assertThat(check.path("ready").asBoolean()).isFalse();assertThat(checklistDataset(check,"revenue_cost").path("status").asText()).isEqualTo("PENDING");assertThat(check.path("blockingReasons").toString()).contains("分类");
        assertThat(reviewer.send("POST","/releases",publishBody(check)).statusCode()).isEqualTo(422);assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_month_release",Long.class)).isZero();
    }
    @Test void classificationReadinessUsesOnlyTheCompanyMonthSelectedVersions() throws Exception {
        revenueRequirements();UUID part=partition("revenue_cost","A","2025-12",null,"L");UUID replaced=categorizedVersion(part,"A","未确认");UUID selected=categorizedVersion(part,"A","销售","支出");
        UUID prior=categorizedVersion(partition("revenue_cost","A","2025-11",null,"L"),"A","未确认");UUID future=categorizedVersion(partition("revenue_cost","A","2026-01",null,"L"),"A","未确认");UUID foreign=categorizedVersion(partition("revenue_cost","B","2025-12",null,"L"),"B","未确认");
        var check=checklist();assertThat(check.path("ready").asBoolean()).isTrue();assertThat(checklistDataset(check,"revenue_cost").path("status").asText()).isEqualTo("READY");var release=reviewer.ok("POST","/releases",publishBody(check),201);String pinned=release.path("manifest").toString();assertThat(pinned).contains(selected.toString()).doesNotContain(replaced.toString(),prior.toString(),future.toString(),foreign.toString());
    }
    JsonNode checklistDataset(JsonNode checklist,String dataset){for(var item:checklist.path("datasets"))if(item.path("id").asText().equals(dataset))return item;throw new AssertionError("Missing checklist dataset "+dataset);}
    @ParameterizedTest @ValueSource(strings={"revenue_cost","investment_pnl"})
    void intrinsicDatasetRulesCannotBeBypassedByAnEmptyConfiguredList(String dataset) throws Exception {
        if(dataset.equals("revenue_cost"))jdbc.update("INSERT INTO fts_user_module VALUES (?,'revenue')",owner);
        version(partition(dataset,"A","2025-12",null,"L"),dataset,"A",List.of("1.00"));
        rule("monthly-requirements","ACTIVE",Map.of("requiredDatasets",List.of(dataset),"requiredRules",List.of()));
        var check=checklist();assertThat(check.path("ready").asBoolean()).isFalse();String missing=check.path("missingRules").toString();
        if(dataset.equals("revenue_cost"))assertThat(missing).contains("revenue-classification","cost-source");else assertThat(missing).contains("investment-pnl");
        assertThat(reviewer.send("POST","/releases",publishBody(check)).statusCode()).isEqualTo(422);assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_month_release",Long.class)).isZero();
    }
    @ParameterizedTest @ValueSource(strings={"PENDING","DISABLED","INVALID_CONFIGURATION"})
    void latestIntrinsicRuleMustBeSemanticallyReadyEvenWhenNotListed(String state) throws Exception {
        revenueRequirements();categorizedVersion(partition("revenue_cost","A","2025-12",null,"L"),"A","销售");
        rule("monthly-requirements","ACTIVE",Map.of("requiredDatasets",List.of("revenue_cost"),"requiredRules",List.of()));
        rule("revenue-classification",state.equals("INVALID_CONFIGURATION")?"ACTIVE":state,Map.of("revenueCategories",List.of("销售"),"costCategories",List.of("销售"),"revenueSign",1,"costSign",1));
        var check=checklist();assertThat(check.path("ready").asBoolean()).isFalse();assertThat(check.path("missingRules").toString()).contains("revenue-classification",state);assertThat(reviewer.send("POST","/releases",publishBody(check)).statusCode()).isEqualTo(422);
    }
    @Test void confirmedRevenueClassificationDoesNotReplaceTheIntrinsicCostSourceRule() throws Exception {
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'revenue')",owner);categorizedVersion(partition("revenue_cost","A","2025-12",null,"L"),"A","销售");
        rule("revenue-classification","ACTIVE",Map.of("revenueCategories",List.of("销售"),"costCategories",List.of("支出"),"revenueSign",1,"costSign",1));rule("monthly-requirements","ACTIVE",Map.of("requiredDatasets",List.of("revenue_cost"),"requiredRules",List.of()));
        var check=checklist();assertThat(check.path("ready").asBoolean()).isFalse();assertThat(check.path("missingRules").toString()).contains("cost-source").doesNotContain("revenue-classification");assertThat(reviewer.send("POST","/releases",publishBody(check)).statusCode()).isEqualTo(422);
    }
    @Test void existingOptionalFinancialDataCannotBypassItsIntrinsicRules() throws Exception {
        readyRules();jdbc.update("INSERT INTO fts_user_module VALUES (?,'revenue')",owner);categorizedVersion(partition("revenue_cost","A","2025-12",null,"L"),"A","未确认");
        var check=checklist();assertThat(check.path("ready").asBoolean()).isFalse();assertThat(check.path("missingRules").toString()).contains("revenue-classification","cost-source");assertThat(reviewer.send("POST","/releases",publishBody(check)).statusCode()).isEqualTo(422);
    }
    @Test void existingOptionalIncompleteDataBlocksPublicationInsteadOfBeingOmitted() throws Exception {
        readyRules();version(partition("investment_position","A",null,"2025-12-15","L"),"investment_position","A",java.util.Collections.singletonList(null));
        var check=checklist();assertThat(check.path("ready").asBoolean()).isFalse();assertThat(checklistDataset(check,"investment_position").path("status").asText()).isEqualTo("PENDING");assertThat(reviewer.send("POST","/releases",publishBody(check)).statusCode()).isEqualTo(422);
    }
    @Test void releasePinsOptionalMonthlySnapshotAndReferenceDataAndReplaysItAfterRevision() throws Exception {
        revenueRequirements();rule("monthly-requirements","ACTIVE",Map.of("requiredDatasets",List.of("expense"),"requiredRules",List.of()));
        UUID revenuePart=partition("revenue_cost","A","2025-12",null,"L"),revenueVersion=categorizedVersion(revenuePart,"A","销售","支出");
        UUID prior=version(partition("investment_position","A",null,"2025-11-30","L"),"investment_position","A",List.of("10.00"));UUID snapshot=version(partition("investment_position","A",null,"2025-12-15","L"),"investment_position","A",List.of("20.00"));UUID future=version(partition("investment_position","A",null,"2026-01-01","L"),"investment_position","A",List.of("30.00"));
        UUID reference=version(partition("account_chart","A",null,null,null),"account_chart","A",List.of("0.00"));
        var check=checklist();assertThat(check.path("ready").asBoolean()).isTrue();String selected=check.path("currentVersions").toString();assertThat(selected).contains(version.toString(),revenueVersion.toString(),snapshot.toString(),reference.toString()).doesNotContain(prior.toString(),future.toString());assertThat(checklistDataset(check,"revenue_cost").path("status").asText()).isEqualTo("READY");
        var release=reviewer.ok("POST","/releases",publishBody(check),201);String id=release.path("id").asText();reviewer.ok("POST","/releases/"+id+"/reopen",Map.of("reason","修订合成收入"),200);categorizedVersion(revenuePart,"A","销售");
        var replay=reviewer.ok("POST","/datasets/revenue_cost/query",Map.of("releaseId",id),200);assertThat(replay.path("total").asInt()).isEqualTo(2);assertThat(new BigDecimal(replay.path("totals").path("amount").asText())).isEqualByComparingTo("2.00");assertThat(reviewer.ok("GET","/releases/"+id,null,200).path("manifest").toString()).contains(revenueVersion.toString(),snapshot.toString(),reference.toString());
    }
    @Test void optionalVersionChangesInvalidatePublicationPreview() throws Exception {
        readyRules();UUID part=partition("investment_position","A",null,"2025-12-15","L");version(part,"investment_position","A",List.of("10.00"));var stale=checklist();version(part,"investment_position","A",List.of("20.00"));
        assertThat(reviewer.send("POST","/releases",publishBody(stale)).statusCode()).isEqualTo(409);assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_month_release",Long.class)).isZero();
    }
    @Test void publicationCannotSilentlyExcludeAnExistingUngrantableDataset() throws Exception {
        readyRules();var before=checklist();categorizedVersion(partition("revenue_cost","A","2025-12",null,"L"),"A","销售");
        int checklistStatus=reviewer.send("GET","/releases/checklist?companyId=A&period=2025-12",null).statusCode();int publishStatus=reviewer.send("POST","/releases",publishBody(before)).statusCode();assertThat(List.of(checklistStatus,publishStatus)).containsExactly(403,403);assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_month_release",Long.class)).isZero();
    }
    @Test void staleDataAndRulePreviewTokensNeverPublish() throws Exception {
        readyRules();var stale=checklist();version(partition,"expense","A",List.of("1.00"));assertThat(reviewer.send("POST","/releases",publishBody(stale)).statusCode()).isEqualTo(409);
        stale=checklist();rule("fx-policy","ACTIVE",Map.of("confirmed",true,"new",true));assertThat(reviewer.send("POST","/releases",publishBody(stale)).statusCode()).isEqualTo(409);assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_month_release",Long.class)).isZero();
    }
    @Test void concurrentPublishCreatesOneImmutableRelease() throws Exception {
        readyRules();var body=publishBody(checklist());try(var pool=Executors.newFixedThreadPool(2)){var a=pool.submit(()->reviewer.send("POST","/releases",body).statusCode());var b=pool.submit(()->other.send("POST","/releases",body).statusCode());assertThat(List.of(a.get(),b.get())).containsExactlyInAnyOrder(201,409);}
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_month_release",Long.class)).isEqualTo(1L);
    }
    @Test void snapshotReleaseSelectsLatestPerLedgerBeforeMonthEndWithoutAddingEarlierSnapshots() throws Exception {
        UUID old=version(partition("investment_position","A",null,"2025-11-30","L"),"investment_position","A",List.of("10.00"));UUID selected=version(partition("investment_position","A",null,"2025-12-15","L"),"investment_position","A",List.of("20.00"));UUID future=version(partition("investment_position","A",null,"2026-01-01","L"),"investment_position","A",List.of("30.00"));
        rule("monthly-requirements","ACTIVE",Map.of("requiredDatasets",List.of("investment_position"),"requiredRules",List.of()));var release=reviewer.ok("POST","/releases",publishBody(checklist()),201);var parts=release.path("manifest").path("partitions");assertThat(parts.toString()).contains(selected.toString(),"2025-12-15").doesNotContain(old.toString(),future.toString());
    }
    @Test void releasesCannotExposeAnotherCompanyOrAnUngrantedDataset() throws Exception {
        readyRules();var release=reviewer.ok("POST","/releases",publishBody(checklist()),201);var foreign=new Browser("foreign");assertThat(foreign.send("GET","/releases/"+release.path("id").asText(),null).statusCode()).isEqualTo(403);
        jdbc.update("DELETE FROM fts_user_module WHERE user_id=? AND module='expense'",owner);assertThat(reviewer.send("GET","/releases/"+release.path("id").asText(),null).statusCode()).isEqualTo(403);assertThat(reviewer.ok("GET","/releases",null,200).path("total").asInt()).isZero();
    }
    Map<String,Object> viewBody(){return Map.of("name","我的费用筛选","module","expense","configuration",Map.of("dataset","expense","query",Map.of("companyIds",List.of("A"),"periodFrom","2025-12"),"columns",List.of("amount"),"widgetPreferences",Map.of("displayMode","table")));}
    @Test void viewsArePrivateVersionedAndCurrentGrantsConstrainLoadedConfiguration() throws Exception {
        var view=reviewer.ok("POST","/views",viewBody(),201);String id=view.path("id").asText();assertThat(other.send("GET","/views/"+id,null).statusCode()).isEqualTo(404);assertThat(other.send("PUT","/views/"+id,viewBody()).statusCode()).isEqualTo(404);assertThat(other.send("DELETE","/views/"+id,null).statusCode()).isEqualTo(404);
        var change=new java.util.LinkedHashMap<>(viewBody());change.put("expectedVersion",1);reviewer.ok("PUT","/views/"+id,change,200);assertThat(reviewer.send("PUT","/views/"+id,change).statusCode()).isEqualTo(409);
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=?",owner);assertThat(reviewer.send("GET","/views/"+id,null).statusCode()).isEqualTo(403);assertThat(reviewer.ok("GET","/views",null,200).path("total").asInt()).isZero();
    }
    @Test void savedViewsRejectForeignScopesAndArbitraryCalculationConfiguration() throws Exception {
        var body=new java.util.LinkedHashMap<>(viewBody());body.put("configuration",Map.of("query",Map.of("companyIds",List.of("B"))));assertThat(reviewer.send("POST","/views",body).statusCode()).isEqualTo(403);
        body.put("configuration",Map.of("sql","SELECT * FROM fts_user"));assertThat(reviewer.send("POST","/views",body).statusCode()).isEqualTo(400);assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_saved_view",Long.class)).isZero();
    }
    Map<String,Object> currentScopeViewBody(){return Map.of("name","当前公司筛选","module","expense","configuration",Map.of("dataset","expense","query",Map.of("companyIds",List.of())));}
    @Test void noCompanyGrantCannotCreateAViewThatLaterExpands() throws Exception {
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=?",owner);int status=reviewer.send("POST","/views",currentScopeViewBody()).statusCode();jdbc.update("INSERT INTO fts_user_company VALUES (?,'A')",owner);
        assertThat(status).isEqualTo(403);assertThat(reviewer.ok("GET","/views",null,200).path("total").asInt()).isZero();assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_saved_view",Long.class)).isZero();
    }
    @Test void legacyEmptyScopeViewsAreRejectedAndHiddenAfterACompanyGrant() throws Exception {
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=?",owner);UUID id=UUID.randomUUID();jdbc.update("INSERT INTO fts_saved_view(id,user_id,name,module,configuration) VALUES (?,?,'旧空范围','expense',?::jsonb)",id,owner,mapper.writeValueAsString(currentScopeViewBody().get("configuration")));jdbc.update("INSERT INTO fts_user_company VALUES (?,'A')",owner);
        assertThat(reviewer.send("GET","/views/"+id,null).statusCode()).isEqualTo(409);assertThat(reviewer.ok("GET","/views",null,200).path("total").asInt()).isZero();
    }
    @Test void savedCurrentScopeRemainsExplicitAfterAnotherCompanyIsGranted() throws Exception {
        var view=reviewer.ok("POST","/views",currentScopeViewBody(),201);jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);var loaded=reviewer.ok("GET","/views/"+view.path("id").asText(),null,200);var query=loaded.path("configuration").path("query");assertThat(query.path("companyIds").toString()).isEqualTo("[\"A\"]");assertThat(reviewer.ok("POST","/datasets/expense/query",query,200).path("total").asInt()).isEqualTo(3);
    }
    Map<String,Object> exportBody(){return Map.of("dataset","expense","query",Map.of("companyIds",List.of("A"),"periodFrom","2025-12","periodTo","2025-12","filters",List.of(Map.of("field","departmentId","operator","eq","value","D1")),"pageSize",1,"sort",List.of(Map.of("field","amount","direction","desc"))));}
    @Test void browserVersionsPinTheDisplayedRowsBeforeExportCreation() throws Exception {
        var displayed=reviewer.ok("POST","/datasets/expense/query",Map.of(),200);
        var empty=reviewer.ok("POST","/datasets/expense/query",Map.of("periodFrom","2026-01"),200);
        assertThat(displayed.path("versionIds").toString()).isEqualTo(mapper.writeValueAsString(List.of(version)));
        assertThat(empty.path("versionIds").toString()).isEqualTo("[]");
        version(partition,"expense","A",List.of("99"));
        var job=reviewer.ok("POST","/exports",Map.of("dataset","expense","query",Map.of("versionIds",displayed.get("versionIds"))),202);
        assertThat(job.path("totalRows").asInt()).isEqualTo(3);
        var noRows=reviewer.ok("POST","/exports",Map.of("dataset","expense","query",Map.of("versionIds",empty.get("versionIds"))),202);
        assertThat(noRows.path("totalRows").asInt()).isZero();
    }
    private Map<String,Object> revenueSource(String metric) throws Exception {
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'revenue')",owner);
        var part=partition("revenue_cost","A","2025-12",null,"L");
        var facts=version(part,"revenue_cost","A",List.of("-200.00","-100.00","180.00"),List.of("销售","服务","支出"));
        var category=rule("revenue-classification","ACTIVE",Map.of("revenueCategories",List.of("销售","服务"),"costCategories",List.of("支出"),"revenueSign",-1,"costSign",1));
        var cost=rule("cost-source","ACTIVE",Map.of("dataset","revenue_cost"));
        return new java.util.LinkedHashMap<>(Map.of("versionIds",List.of(facts),"revenueSource",Map.of("metric",metric,"ruleVersionIds",List.of(category,cost))));
    }
    @Test void revenueSourceUsesExactClassificationsAndRuleSignsEvenAfterRuleReplacement() throws Exception {
        var query=revenueSource("revenue");
        rule("revenue-classification","ACTIVE",Map.of("revenueCategories",List.of("支出"),"costCategories",List.of("销售","服务"),"revenueSign",1,"costSign",-1));
        query.put("pageSize",1);
        var result=reviewer.ok("POST","/datasets/revenue_cost/query",query,200);
        assertThat(result.path("total").asInt()).isEqualTo(2);
        assertThat(result.at("/items/0/values/amount").asText()).isEqualTo("-200.00");
        assertThat(result.at("/items/0/values/sourceKind").asText()).isEqualTo("营业收入");
        assertThat(result.at("/items/0/values/metricContribution").isTextual()).isTrue();
        assertThat(new BigDecimal(result.at("/items/0/values/metricContribution").asText())).isEqualByComparingTo("200");
        assertThat(new BigDecimal(result.at("/totals/metricContribution").asText())).isEqualByComparingTo("300");
        query.put("filters",List.of(Map.of("field","category","operator","eq","value","服务")));
        var filtered=reviewer.ok("POST","/datasets/revenue_cost/query",query,200);
        assertThat(new BigDecimal(filtered.at("/totals/metricContribution").asText())).isEqualByComparingTo("100");
    }
    @Test void isolatedCostOnlyIncludesCostAndRejectsMissingOrUnpinnedClassifications() throws Exception {
        var query=revenueSource("cost");
        var result=reviewer.ok("POST","/datasets/revenue_cost/query",query,200);
        assertThat(result.path("total").asInt()).isEqualTo(1);
        assertThat(new BigDecimal(result.at("/totals/metricContribution").asText())).isEqualByComparingTo("180");
        var source=query.get("revenueSource");
        assertThat(reviewer.send("POST","/datasets/revenue_cost/query",Map.of("revenueSource",source)).statusCode()).isEqualTo(400);
        query.put("revenueSource",Map.of("metric","cost","ruleVersionIds",List.of()));
        assertThat(reviewer.send("POST","/datasets/revenue_cost/query",query).statusCode()).isEqualTo(400);
    }
    @Test void releasedGrossSourceRejectsSubstitutingALaterClassification() throws Exception {
        var query=revenueSource("grossProfit");
        readyRules();
        var release=reviewer.ok("POST","/releases",publishBody(checklist()),201);
        query.remove("versionIds");
        query.put("releaseId",release.path("id").asText());
        var newer=rule("revenue-classification","ACTIVE",Map.of("revenueCategories",List.of("支出"),"costCategories",List.of("销售","服务"),"revenueSign",1,"costSign",-1));
        var result=reviewer.ok("POST","/datasets/revenue_cost/query",query,200);
        assertThat(new BigDecimal(result.at("/totals/metricContribution").asText())).isEqualByComparingTo("120");
        var cost=jdbc.queryForObject("SELECT id FROM fts_rule_version WHERE rule_key='cost-source'",UUID.class);
        query.put("revenueSource",Map.of("metric","grossProfit","ruleVersionIds",List.of(newer,cost)));
        assertThat(reviewer.send("POST","/datasets/revenue_cost/query",query).statusCode()).isEqualTo(400);
    }
    @Test void revenueSourceAppliesCompanySpecificFieldsAndSeparatesCurrencies() throws Exception {
        var query=revenueSource("revenue");
        var codeRule=UUID.randomUUID();
        var config=Map.of("classificationField","accountCode","revenueCategories",List.of("6001"),"costCategories",List.of("6401"),"revenueSign",1,"costSign",1);
        jdbc.update("INSERT INTO fts_rule_version(id,company_id,rule_key,version,status,configuration,reason,created_by) VALUES (?,'B','revenue-classification',1,'ACTIVE',?::jsonb,'合成规则',?)",codeRule,mapper.writeValueAsString(config),owner);
        var part=partition("revenue_cost","B","2025-12",null,"L");
        var batch=UUID.randomUUID();var bVersion=createVersion(part,"revenue_cost","B",2,batch);
        for(int row=1;row<=2;row++) {
            String code=row==1?"6001":"6401";
            var json=mapper.writeValueAsString(Map.of("accountCode",code,"category","销售","amount","10"));
            jdbc.update("""
                INSERT INTO fts_data_row(id,dataset,company_id,ledger,period,currency,account_code,category,amount,unit,values_json,source_values_json,batch_id,sheet_name,row_number,partition_version_id)
                VALUES (?,'revenue_cost','B','L','2025-12','USD',?,'销售',10,'元',?::jsonb,?::jsonb,?,'数据',?,?)
                """,UUID.randomUUID(),code,json,json,batch,row,bVersion);
        }
        jdbc.update("UPDATE fts_data_partition SET active_version_id=? WHERE id=?",bVersion,part);
        query.put("versionIds",jdbc.queryForList("SELECT active_version_id FROM fts_data_partition WHERE dataset='revenue_cost'",UUID.class));
        query.put("revenueSource",Map.of("metric","revenue","ruleVersionIds",jdbc.queryForList("SELECT id FROM fts_rule_version WHERE rule_key='revenue-classification'",UUID.class)));
        assertThat(reviewer.send("POST","/datasets/revenue_cost/query",query).statusCode()).isEqualTo(403);
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);
        var result=reviewer.ok("POST","/datasets/revenue_cost/query",query,200);
        assertThat(result.path("total").asInt()).isEqualTo(3);
        assertThat(result.at("/totals/metricContribution").isNull()).isTrue();
        assertThat(result.at("/totalsByCurrency/0/currency").asText()).isEqualTo("CNY");
        assertThat(new BigDecimal(result.at("/totalsByCurrency/0/totals/metricContribution").asText())).isEqualByComparingTo("300");
        assertThat(result.at("/totalsByCurrency/1/currency").asText()).isEqualTo("USD");
        assertThat(new BigDecimal(result.at("/totalsByCurrency/1/totals/metricContribution").asText())).isEqualByComparingTo("10");
    }
    @Test void grossSourceMissingACostRowMustNotInventFullMargin() throws Exception {
        var query=revenueSource("grossMargin");
        query.put("filters",List.of(Map.of("field","category","operator","eq","value","销售")));
        var result=reviewer.ok("POST","/datasets/revenue_cost/query",query,200);
        assertThat(result.path("total").asInt()).isEqualTo(1);
        assertThat(result.at("/totals/metricContribution").isNull()).isTrue();
        assertThat(result.at("/totals/grossMargin").isNull()).isTrue();
        assertThat(result.at("/readiness/status").asText()).isEqualTo("PARTIAL_DATA");
    }
    @Test void grossContributionsReconcileToTheMarginAndStreamToTheWorkbookWithoutChangingSourceValues() throws Exception {
        var query=revenueSource("grossMargin");
        var result=reviewer.ok("POST","/datasets/revenue_cost/query",query,200);
        assertThat(result.path("total").asInt()).isEqualTo(3);
        assertThat(result.at("/items/2/values/sourceKind").asText()).isEqualTo("营业成本");
        assertThat(new BigDecimal(result.at("/items/2/values/metricContribution").asText())).isEqualByComparingTo("-180");
        assertThat(new BigDecimal(result.at("/totals/metricContribution").asText())).isEqualByComparingTo("120");
        assertThat(new BigDecimal(result.at("/totals/grossMargin").asText())).isEqualByComparingTo("40");
        var job=reviewer.ok("POST","/exports",Map.of("dataset","revenue_cost","query",query),202);
        runWorker();
        var download=reviewer.send("GET","/exports/"+job.path("id").asText()+"/download",null);
        assertThat(download.statusCode()).isEqualTo(200);
        try(var workbook=new XSSFWorkbook(new ByteArrayInputStream(download.body()))) {
            assertThat(workbook.getSheetName(0)).isEqualTo("数据明细");
            var data=workbook.getSheetAt(0);
            assertThat(data.getPaneInformation().isFreezePane()).isTrue();
            assertThat(data.getCTWorksheet().isSetAutoFilter()).isTrue();
            var columns=new java.util.HashMap<String,Integer>();
            for(var cell:data.getRow(0)) columns.put(cell.getStringCellValue(),cell.getColumnIndex());
            assertThat(data.getLastRowNum()).isEqualTo(3);
            assertThat(columns).containsKeys("指标分类","毛利贡献","人民币金额","来源记录ID","原表行号");
            assertThat(data.getRow(3).getCell(columns.get("来源记录ID")).getStringCellValue()).isEqualTo(result.at("/items/2/id").asText());
            assertThat(data.getRow(3).getCell(columns.get("指标分类")).getStringCellValue()).isEqualTo("营业成本");
            assertThat(new BigDecimal(data.getRow(3).getCell(columns.get("毛利贡献")).getStringCellValue())).isEqualByComparingTo("-180");
            assertThat(data.getRow(3).getCell(columns.get("人民币金额")).getStringCellValue()).isEqualTo("180.00");
        }
    }
    void runWorker(){var worker=new DurableWorker(jobs,handlers,1000);try{worker.poll();}finally{beanFactory.destroyBean(worker);}}
    @Test void exportHistoryIsPaginatedPrivateAndHidesRevokedScopes() throws Exception {
        var first=reviewer.ok("POST","/exports",exportBody(),202);
        var second=reviewer.ok("POST","/exports",exportBody(),202);
        other.ok("POST","/exports",exportBody(),202);
        var page=reviewer.ok("GET","/exports?page=1&pageSize=1",null,200);
        assertThat(page.path("total").asInt()).isEqualTo(2);
        assertThat(page.path("items").size()).isEqualTo(1);
        assertThat(page.path("items").get(0).path("id").asText()).isEqualTo(second.path("id").asText());
        assertThat(page.path("items").get(0).has("query")).isFalse();
        assertThat(page.path("items").get(0).has("file_path")).isFalse();
        assertThat(reviewer.ok("GET","/exports?page=2&pageSize=1",null,200).path("items").get(0).path("id").asText()).isEqualTo(first.path("id").asText());
        assertThat(reviewer.ok("GET","/exports?status=READY",null,200).path("total").asInt()).isZero();
        assertThat(reviewer.send("GET","/exports?pageSize=101",null).statusCode()).isEqualTo(400);
        jdbc.update("DELETE FROM fts_user_module WHERE user_id=? AND module='expense'",owner);
        assertThat(reviewer.ok("GET","/exports",null,200).path("total").asInt()).isZero();
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'expense')",owner);
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=?",owner);
        assertThat(reviewer.ok("GET","/exports",null,200).path("items").isEmpty()).isTrue();
        assertThat(other.ok("GET","/exports",null,200).path("total").asInt()).isEqualTo(1);
    }
    @Test void exportResumesExpiredLeaseUsesPinnedFullFilterAndRechecksDownloadAccess() throws Exception {
        var export=reviewer.ok("POST","/exports",exportBody(),202);String id=export.path("id").asText();var abandoned=jobs.claim();assertThat(abandoned).isNotNull();jdbc.update("UPDATE fts_job SET lease_until=now()-interval '1 second' WHERE id=?",abandoned.jobId());version(partition,"expense","A",List.of("99.00"));runWorker();
        var ready=reviewer.ok("GET","/exports/"+id,null,200);assertThat(ready.path("status").asText()).isEqualTo("READY");assertThat(ready.path("totalRows").asInt()).isEqualTo(2);assertThat(jdbc.queryForObject("SELECT attempts FROM fts_job WHERE resource_id=?",Integer.class,UUID.fromString(id))).isEqualTo(2);
        var download=reviewer.send("GET","/exports/"+id+"/download",null);assertThat(download.statusCode()).isEqualTo(200);try(var workbook=new XSSFWorkbook(new ByteArrayInputStream(download.body()))){var data=workbook.getSheet("数据明细");assertThat(data.getLastRowNum()).isEqualTo(2);int column=-1;for(var cell:data.getRow(0))if(cell.getStringCellValue().equals("缩小金额-本位币"))column=cell.getColumnIndex();assertThat(column).isGreaterThanOrEqualTo(0);assertThat(data.getRow(1).getCell(column).getStringCellValue()).isEqualTo("0.20");assertThat(data.getRow(2).getCell(column).getStringCellValue()).isEqualTo("0.10");assertThat(workbook.getSheet("导出说明").getLastRowNum()).isGreaterThan(3);}
        assertThat(other.send("GET","/exports/"+id+"/download",null).statusCode()).isEqualTo(404);jdbc.update("DELETE FROM fts_user_company WHERE user_id=?",owner);assertThat(reviewer.send("GET","/exports/"+id+"/download",null).statusCode()).isEqualTo(403);
    }
    @Test void exportOpensAllFilteredDetailsWithBusinessHeadersBeyondPageAndChartLimits() throws Exception {
        var amounts=new ArrayList<String>();
        for(int index=0;index<205;index++)amounts.add(new BigDecimal(index).movePointLeft(2).toPlainString());
        version(partition,"expense","A",amounts);
        version(partition("expense","A","2025-11",null,"L"),"expense","A",List.of("999.00"));
        var query=Map.of("companyIds",List.of("A"),"periodFrom","2025-12","periodTo","2025-12",
            "filters",List.of(Map.of("field","departmentId","operator","eq","value","D2")),
            "sort",List.of(Map.of("field","amount","direction","desc")),"page",2,"pageSize",1);
        var export=reviewer.ok("POST","/exports",Map.of("dataset","expense","query",query),202);
        assertThat(export.path("totalRows").asInt()).isEqualTo(203);
        runWorker();
        var download=reviewer.send("GET","/exports/"+export.path("id").asText()+"/download",null);
        assertThat(download.statusCode()).isEqualTo(200);
        try(var workbook=new XSSFWorkbook(new ByteArrayInputStream(download.body()))){
            assertThat(workbook.getSheetName(0)).isEqualTo("数据明细");
            assertThat(workbook.getActiveSheetIndex()).isZero();
            var sheet=workbook.getSheetAt(0);
            assertThat(sheet.getLastRowNum()).isEqualTo(203);
            var headers=new ArrayList<String>();for(var cell:sheet.getRow(0))headers.add(cell.getStringCellValue());
            assertThat(headers).contains("财务组织编码","年月","缩小金额-本位币","来源工作表","原表行号");
            assertThat(headers).doesNotContain("amount","_rowId");
            int amount=headers.indexOf("缩小金额-本位币"),company=headers.indexOf("财务组织编码"),period=headers.indexOf("年月");
            assertThat(sheet.getRow(1).getCell(amount).getStringCellValue()).isEqualTo("2.04");
            assertThat(sheet.getRow(203).getCell(amount).getStringCellValue()).isEqualTo("0.02");
            for(int row=1;row<=203;row++){
                assertThat(sheet.getRow(row).getCell(company).getStringCellValue()).isEqualTo("A");
                assertThat(sheet.getRow(row).getCell(period).getStringCellValue()).isEqualTo("2025-12");
            }
            assertThat(workbook.getSheetName(workbook.getNumberOfSheets()-1)).isEqualTo("导出说明");
        }
    }
    @Test void partiallyRevokedMultiCompanyExportsDoNotConsumeHistoryPages() throws Exception {
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);
        reviewer.ok("POST","/exports",Map.of("dataset","expense","query",Map.of("companyIds",List.of("A","B"))),202);
        var allowed=reviewer.ok("POST","/exports",exportBody(),202);
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=? AND company_id='B'",owner);
        var page=reviewer.ok("GET","/exports?page=1&pageSize=1",null,200);
        assertThat(page.path("total").asInt()).isEqualTo(1);
        assertThat(page.path("items").size()).isEqualTo(1);
        assertThat(page.path("items").get(0).path("id").asText()).isEqualTo(allowed.path("id").asText());
        assertThat(reviewer.ok("GET","/exports?page=2&pageSize=1",null,200).path("items").isEmpty()).isTrue();
    }
    @Test void exportHistoryRechecksReleaseGrantAndRetainsReplacedPinnedVersions() throws Exception {
        readyRules();var release=reviewer.ok("POST","/releases",publishBody(checklist()),201);
        reviewer.ok("POST","/exports",Map.of("dataset","expense","query",Map.of("companyIds",List.of("A"),"releaseId",release.path("id").asText())),202);
        var ordinary=reviewer.ok("POST","/exports",exportBody(),202);
        runWorker();runWorker();
        version(partition,"expense","A",List.of("99.00"));
        var before=reviewer.ok("GET","/exports?status=READY",null,200);
        assertThat(before.path("total").asInt()).isEqualTo(2);
        before.path("items").forEach(item->assertThat(item.path("canDownload").asBoolean()).isTrue());
        jdbc.update("DELETE FROM fts_user_module WHERE user_id=? AND module='releases'",owner);
        var after=reviewer.ok("GET","/exports",null,200);
        assertThat(after.path("total").asInt()).isEqualTo(1);
        assertThat(after.path("items").get(0).path("id").asText()).isEqualTo(ordinary.path("id").asText());
        assertThat(reviewer.send("GET","/exports/"+ordinary.path("id").asText()+"/download",null).statusCode()).isEqualTo(200);
    }
    @Test void exportMetadataRetainsEveryVersionWhenTheManifestExceedsOneExcelCell() throws Exception {
        var expected=new ArrayList<String>();expected.add(version.toString());for(int index=0;index<300;index++)expected.add(version(partition("expense","A","2025-12",null,"LEDGER_"+index),"expense","A",List.of("0.01")).toString());
        var export=reviewer.ok("POST","/exports",exportBody(),202);String id=export.path("id").asText();runWorker();var download=reviewer.send("GET","/exports/"+id+"/download",null);assertThat(download.statusCode()).isEqualTo(200);
        try(var workbook=new XSSFWorkbook(new ByteArrayInputStream(download.body()))){var metadata=new StringBuilder();for(var row:workbook.getSheet("导出说明"))if(row.getCell(1)!=null)metadata.append(row.getCell(1).getStringCellValue());String text=metadata.toString();assertThat(expected.stream().allMatch(text::contains)).as("Every pinned partition version must remain in the exported metadata").isTrue();assertThat(workbook.getSheet("数据明细").getLastRowNum()).isEqualTo(302);}
    }
    @Test void exhaustedExpiredExportLeaseTerminatesTheResourceInsteadOfLeavingItQueued() throws Exception {
        var export=reviewer.ok("POST","/exports",exportBody(),202);UUID id=UUID.fromString(export.path("id").asText());var crashed=jobs.claim();jdbc.update("UPDATE fts_job SET attempts=max_attempts,lease_until=now()-interval '1 second' WHERE id=?",crashed.jobId());runWorker();
        assertThat(jdbc.queryForObject("SELECT status FROM fts_job WHERE resource_id=?",String.class,id)).isEqualTo("FAILED");assertThat(jdbc.queryForObject("SELECT status FROM fts_export WHERE id=?",String.class,id)).isEqualTo("FAILED");assertThat(jdbc.queryForObject("SELECT file_path FROM fts_export WHERE id=?",String.class,id)).isNull();
    }
    @Test void revokedExportOwnerCannotGenerateAFileAndForeignQueryCannotQueueAJob() throws Exception {
        var bad=new java.util.LinkedHashMap<>(exportBody());bad.put("query",Map.of("companyIds",List.of("B")));assertThat(reviewer.send("POST","/exports",bad).statusCode()).isEqualTo(403);assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_export",Long.class)).isZero();
        var export=reviewer.ok("POST","/exports",exportBody(),202);jdbc.update("DELETE FROM fts_user_module WHERE user_id=? AND module='expense'",owner);runWorker();assertThat(jdbc.queryForObject("SELECT status FROM fts_export WHERE id=?",String.class,UUID.fromString(export.path("id").asText()))).isEqualTo("FAILED");assertThat(jdbc.queryForObject("SELECT file_path FROM fts_export WHERE id=?",String.class,UUID.fromString(export.path("id").asText()))).isNull();
    }
    class Browser {
        final HttpClient client=HttpClient.newBuilder().cookieHandler(new CookieManager(null,CookiePolicy.ACCEPT_ALL)).build();String csrf;
        Browser(String user) throws Exception {csrf=json(send("GET","/auth/csrf",null)).path("token").asText();ok("POST","/auth/login",Map.of("username",user,"password",PASSWORD),200);csrf=json(send("GET","/auth/csrf",null)).path("token").asText();}
        HttpResponse<byte[]> send(String method,String path,Object body) throws Exception {var r=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api"+path)).timeout(Duration.ofSeconds(20)).header("Content-Type","application/json");if(csrf!=null)r.header("X-CSRF-TOKEN",csrf);r.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)));return client.send(r.build(),HttpResponse.BodyHandlers.ofByteArray());}
        JsonNode json(HttpResponse<byte[]> response)throws Exception{return mapper.readTree(response.body());}
        JsonNode ok(String method,String path,Object body,int status)throws Exception{var r=send(method,path,body);assertThat(r.statusCode()).as(new String(r.body(),StandardCharsets.UTF_8)).isEqualTo(status);return json(r);}
    }
}
