package com.youzu.fts.datasets;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.support.HttpTestClient;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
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
class DatasetHttpIntegrationTest {
    @DynamicPropertySource static void database(DynamicPropertyRegistry r) {
        String url=System.getenv().getOrDefault("FTS_TEST_DB_URL","jdbc:postgresql://127.0.0.1:55432/fts_test");
        r.add("spring.datasource.url",()->url+(url.contains("?")?"&":"?")+"currentSchema=fts_dataset_test");
        r.add("spring.datasource.username",()->System.getenv().getOrDefault("FTS_TEST_DB_USER","fts"));
        r.add("spring.datasource.password",()->System.getenv().getOrDefault("FTS_TEST_DB_PASSWORD",""));
        r.add("spring.flyway.schemas",()->"fts_dataset_test"); r.add("spring.flyway.default-schema",()->"fts_dataset_test");
    }
    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    @Autowired DatasetCatalog catalog;
    UUID owner,oldVersion,currentVersion,foreignRow,localRow,release;
    static final String PASSWORD="Synthetic-query-2026!";
    HttpTestClient http;
    @BeforeEach void fixture() throws Exception {
        jdbc.execute("TRUNCATE fts_user,fts_company,fts_template CASCADE");
        owner=UUID.randomUUID();
        jdbc.update("INSERT INTO fts_company(id,name) VALUES ('A','合成甲'),('B','合成乙')");
        jdbc.update("INSERT INTO fts_user(id,username,display_name,password_hash) VALUES (?,'viewer','合成查看者',?)",owner,new BCryptPasswordEncoder(4).encode(PASSWORD));
        jdbc.update("INSERT INTO fts_user_role VALUES (?,'VIEWER')",owner);
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'A')",owner);
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'expense')",owner);
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'releases')",owner);
        insertTemplate("expense");
        var partition=UUID.randomUUID();
        jdbc.update("INSERT INTO fts_data_partition(id,dataset,company_id,partition_key,key_hash,ledger,period) VALUES (?,'expense','A','{}',?,'L','2025-12')",partition,partition.toString());
        oldVersion=version(partition,"A"); row(oldVersion,"A","CNY","old","999.99",1);
        currentVersion=version(partition,"A");
        localRow=row(currentVersion,"A","CNY","D1","0.10",1);
        row(currentVersion,"A","CNY","D1","0.20",2);
        row(currentVersion,"A","CNY","D2","-0.05",3);
        row(currentVersion,"A","USD","D2","2.00",4);
        jdbc.update("UPDATE fts_data_partition SET active_version_id=?,revision=2 WHERE id=?",currentVersion,partition);
        var other=UUID.randomUUID();
        jdbc.update("INSERT INTO fts_data_partition(id,dataset,company_id,partition_key,key_hash,ledger,period) VALUES (?,'expense','B','{}',?,'L','2025-12')",other,other.toString());
        UUID foreignVersion=version(other,"B"); foreignRow=row(foreignVersion,"B","CNY","private","8888.88",1);
        jdbc.update("UPDATE fts_data_partition SET active_version_id=? WHERE id=?",foreignVersion,other);
        release=UUID.randomUUID();
        jdbc.update("INSERT INTO fts_month_release(id,company_id,period,manifest,published_by) VALUES (?,'A','2025-12',?::jsonb,?)",release,mapper.writeValueAsString(Map.of("partitions",List.of(Map.of("partitionId",partition.toString(),"versionId",oldVersion.toString(),"dataset","expense","companyId","A")))),owner);
        http=new HttpTestClient(port,mapper); http.login("viewer",PASSWORD);
    }
    private UUID version(UUID partition,String company) {
        UUID batch=UUID.randomUUID(),version=UUID.randomUUID();
        jdbc.update("INSERT INTO fts_import_batch(id,owner_id,template_id,template_version,dataset,module,filename,source_path,source_sha256,source_size,status,company_ids,idempotency_key) VALUES (?,?,'expense-v1',1,'expense','expense','synthetic.xlsx','synthetic','hash',1,'APPLIED',?::jsonb,?)",batch,owner,"[\""+company+"\"]",batch.toString());
        jdbc.update("INSERT INTO fts_partition_version(id,partition_id,batch_id) VALUES (?,?,?)",version,partition,batch); return version;
    }
    private void insertTemplate(String dataset) throws Exception {
        var definition=catalog.dataset(dataset);String json=definition.manifest().toString();
        String hash=java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(json.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        jdbc.update("INSERT INTO fts_template(id,dataset,version,manifest,manifest_hash) VALUES (?,?,?,?::jsonb,?)",definition.manifest().path("id").asText(),dataset,definition.version(),json,hash);
    }
    private UUID row(UUID version,String company,String currency,String department,String amount,int index) throws Exception {
        return row(version,company,currency,department,amount,index,"元","USD","0.05");
    }
    private UUID row(UUID version,String company,String currency,String department,String amount,int index,String unit,String originalCurrency,String originalAmount) throws Exception {
        UUID id=UUID.randomUUID(); UUID batch=jdbc.queryForObject("SELECT batch_id FROM fts_partition_version WHERE id=?",UUID.class,version);
        var values=new java.util.LinkedHashMap<String,Object>(Map.of("period","2025-12","companyId",company,"ledger","L","departmentId",department,"originalAmount",originalAmount,"currency",originalCurrency,"amountCurrency",currency,"unit",unit));
        values.put("amount",amount);String json=mapper.writeValueAsString(values);
        jdbc.update("INSERT INTO fts_data_row(id,dataset,company_id,ledger,period,currency,original_currency,department_id,amount,original_amount,unit,values_json,source_values_json,batch_id,sheet_name,row_number,partition_version_id) VALUES (?,'expense',?,'L','2025-12',?,?,?,?,?,?,?::jsonb,?::jsonb,?,'数据',?,?)",id,company,currency,originalCurrency,department,amount==null?null:new BigDecimal(amount),new BigDecimal(originalAmount),unit,json,json,batch,index,version);
        return id;
    }
    // Removing active-version joins or applying pagination before totals breaks these literal totals.
    @Test void filtersPaginateActiveFactsAndReturnWholeFilteredExactTotals() throws Exception {
        var result=http.ok("POST","/datasets/expense/query",Map.of("currency","CNY","filters",List.of(Map.of("field","departmentId","operator","eq","value","D1")),"page",2,"pageSize",1));
        assertThat(result.path("total").asInt()).isEqualTo(2); assertThat(result.path("items").size()).isEqualTo(1);
        assertThat(new BigDecimal(result.path("totals").path("amount").asText())).isEqualByComparingTo("0.30");
        assertThat(result.toString()).doesNotContain("999.99","8888.88");
        assertThat(result.path("items").get(0).path("values").path("amount").isTextual()).isTrue();
    }
    @Test void mixedReportingCurrenciesAreSeparateAndOriginalAmountsHaveTheirOwnGroups() throws Exception {
        var result=http.ok("POST","/datasets/expense/query",Map.of());
        assertThat(result.path("total").asInt()).isEqualTo(4); assertThat(result.path("totals").path("amount").isNull()).isTrue();
        var groups=result.path("totalsByCurrency");
        assertThat(groups.size()).isEqualTo(3);
        assertThat(groups.toString()).contains("REPORTING","ORIGINAL","CNY","USD","0.25","2.00","0.20");
    }
    @Test void financialSummaryPreservesCurrencyUnitCrossGroupsAndMissingAmountCounts() throws Exception {
        UUID partition=jdbc.queryForObject("SELECT partition_id FROM fts_partition_version WHERE id=?",UUID.class,currentVersion),revision=version(partition,"A");
        row(revision,"A","CNY","D1","0.10",1);
        row(revision,"A","CNY","D1","0.20",2);
        row(revision,"A","CNY","D2","-0.05",3,"万元","USD","0.05");
        row(revision,"A","USD","D2","2.00",4,"元","EUR","0.05");
        row(revision,"A","CNY","missing",null,5,"元","GBP","1");
        jdbc.update("UPDATE fts_data_partition SET active_version_id=? WHERE id=?",revision,partition);
        var result=http.ok("POST","/datasets/expense/query",Map.of());
        assertThat(result.path("total").asInt()).isEqualTo(5);
        assertThat(result.path("readiness").path("missingAmounts").asInt()).isEqualTo(1);
        assertThat(result.path("readiness").path("status").asText()).isEqualTo("PARTIAL_DATA");
        assertThat(result.path("totals").path("amount").isNull()).isTrue();
        assertThat(result.path("totals").path("originalAmount").isNull()).isTrue();
        var expected=Map.of("REPORTING|CNY|元","0.30","REPORTING|CNY|万元","-0.05","REPORTING|USD|元","2.00",
            "ORIGINAL|USD|元","0.10","ORIGINAL|USD|万元","0.05","ORIGINAL|EUR|元","0.05","ORIGINAL|GBP|元","1");
        assertThat(result.path("totalsByCurrency").size()).isEqualTo(expected.size());
        for(var group:result.path("totalsByCurrency")) {
            String kind=group.path("kind").asText(),key=kind+"|"+group.path("currency").asText()+"|"+group.path("unit").asText();
            assertThat(expected).containsKey(key);
            assertThat(new BigDecimal(group.path("totals").path(kind.equals("REPORTING")?"amount":"originalAmount").asText())).isEqualByComparingTo(expected.get(key));
        }
    }
    @Test void emptySummaryDoesNotInventAZeroMonetaryGroup() throws Exception {
        var result=http.ok("POST","/datasets/expense/query",Map.of("currency","JPY"));
        assertThat(result.path("total").asInt()).isZero();
        assertThat(result.path("totalsByCurrency").isEmpty()).isTrue();
        assertThat(result.path("totals").path("amount").isNull()).isTrue();
        assertThat(result.path("totals").path("originalAmount").isNull()).isTrue();
        assertThat(result.path("readiness").path("status").asText()).isEqualTo("NO_DATA");
    }
    @Test void missingReportingAmountsRetainOnlyTheIndependentOriginalCurrencyGroup() throws Exception {
        UUID partition=jdbc.queryForObject("SELECT partition_id FROM fts_partition_version WHERE id=?",UUID.class,currentVersion),revision=version(partition,"A");
        for(int index=1;index<=4;index++) row(revision,"A",index==4?"USD":"CNY","D",null,index);
        jdbc.update("UPDATE fts_data_partition SET active_version_id=? WHERE id=?",revision,partition);
        var result=http.ok("POST","/datasets/expense/query",Map.of());
        assertThat(result.path("total").asInt()).isEqualTo(4);
        assertThat(result.path("readiness").path("missingAmounts").asInt()).isEqualTo(4);
        assertThat(result.path("totals").path("amount").isNull()).isTrue();
        assertThat(new BigDecimal(result.path("totals").path("originalAmount").asText())).isEqualByComparingTo("0.20");
        assertThat(result.path("totalsByCurrency").size()).isEqualTo(1);
        assertThat(result.path("totalsByCurrency").get(0).path("kind").asText()).isEqualTo("ORIGINAL");
    }
    @Test void explicitUnauthorizedCompanyAndForeignLineageAreForbidden() throws Exception {
        assertThat(http.send("POST","/datasets/expense/query",Map.of("companyIds",List.of("B"))).statusCode()).isEqualTo(403);
        assertThat(http.send("GET","/datasets/expense/rows/"+foreignRow+"/lineage",null).statusCode()).isEqualTo(403);
        assertThat(http.ok("GET","/datasets/expense/rows/"+localRow+"/lineage",null).path("normalizedValues").path("amount").asText()).isEqualTo("0.10");
    }
    @Test void releasePinsOldVersionEvenAfterDraftPointerChanges() throws Exception {
        var result=http.ok("POST","/datasets/expense/query",Map.of("releaseId",release.toString()));
        assertThat(result.path("total").asInt()).isEqualTo(1);
        assertThat(new BigDecimal(result.path("totals").path("amount").asText())).isEqualByComparingTo("999.99");
    }
    @Test void dashboardDrilldownPinsTheAuthorizedVersionAndRejectsForeignPins() throws Exception {
        var result=http.ok("POST","/datasets/expense/query",Map.of("versionIds",List.of(oldVersion.toString())));
        assertThat(result.path("total").asInt()).isEqualTo(1);
        assertThat(new BigDecimal(result.path("totals").path("amount").asText())).isEqualByComparingTo("999.99");
        UUID foreignVersion=jdbc.queryForObject("SELECT partition_version_id FROM fts_data_row WHERE id=?",UUID.class,foreignRow);
        assertThat(http.send("POST","/datasets/expense/query",Map.of("versionIds",List.of(foreignVersion.toString()))).statusCode()).isEqualTo(403);
    }
    @Test void unrecognizedFieldsOperatorsAndInvalidPeriodsAreRejected() throws Exception {
        assertThat(http.send("POST","/datasets/expense/query",Map.of("filters",List.of(Map.of("field","amount) OR 1=1 --","operator","eq","value",1)))).statusCode()).isEqualTo(400);
        assertThat(http.send("POST","/datasets/expense/query",Map.of("sort",List.of(Map.of("field","amount","direction","desc; delete from fts_user")))).statusCode()).isEqualTo(400);
        assertThat(http.send("POST","/datasets/expense/query",Map.of("periodFrom","2025-13")).statusCode()).isEqualTo(400);
    }
    @Test void conflictingPinsCannotCountTwoVersionsOfOnePartition() throws Exception {
        var response=http.send("POST","/datasets/expense/query",Map.of("versionIds",List.of(currentVersion.toString(),oldVersion.toString())));
        assertThat(response.statusCode()).isEqualTo(400);
        assertThat(response.body()).contains("CONFLICTING_PARTITION_VERSIONS");
        // Duplicate references to the same immutable version are harmless.
        assertThat(http.ok("POST","/datasets/expense/query",Map.of("versionIds",List.of(currentVersion.toString(),currentVersion.toString()))).path("total").asInt()).isEqualTo(4);
    }
    @Test void moduleRevocationAffectsExistingSessionAndCatalog() throws Exception {
        var catalog=http.ok("GET","/datasets",null); assertThat(catalog.toString()).contains("expense").doesNotContain("revenue_cost");
        jdbc.update("DELETE FROM fts_user_module WHERE user_id=?",owner);
        assertThat(http.send("POST","/datasets/expense/query",Map.of()).statusCode()).isEqualTo(403);
        assertThat(http.ok("GET","/datasets",null).size()).isZero();
    }
    @Test void malformedScopesAndImpossibleCalendarDatesReturnClientErrors() throws Exception {
        assertThat(http.send("POST","/datasets/expense/query",Map.of("companyIds",java.util.Arrays.asList((String)null))).statusCode()).isEqualTo(400);
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'investment')",owner);
        assertThat(http.send("POST","/datasets/investment_position/query",Map.of("filters",List.of(Map.of("field","asOfDate","operator","eq","value","2025-02-30")))).statusCode()).isEqualTo(400);
    }
    @Test void snapshotDatasetsUseAsOfMonthWhenFilteringPeriods() throws Exception {
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'investment')",owner);
        UUID partition=UUID.randomUUID(),version=UUID.randomUUID(),batch=UUID.randomUUID();
        insertTemplate("investment_position");
        jdbc.update("INSERT INTO fts_data_partition(id,dataset,company_id,partition_key,key_hash,ledger,as_of_date) VALUES (?,'investment_position','A','{}',?,'L','2025-12-31')",partition,partition.toString());
        jdbc.update("INSERT INTO fts_import_batch(id,owner_id,template_id,template_version,dataset,module,filename,source_path,source_sha256,source_size,status,company_ids,idempotency_key) VALUES (?,?,'investment_position-v1',1,'investment_position','investment','synthetic.xlsx','synthetic','hash',1,'APPLIED','[\"A\"]',?)",batch,owner,batch.toString());
        jdbc.update("INSERT INTO fts_partition_version(id,partition_id,batch_id) VALUES (?,?,?)",version,partition,batch);
        jdbc.update("INSERT INTO fts_data_row(id,dataset,company_id,ledger,as_of_date,currency,amount,unit,values_json,source_values_json,batch_id,sheet_name,row_number,partition_version_id) VALUES (?,'investment_position','A','L','2025-12-31','CNY',10.10,'元','{\"carryingValue\":\"10.10\"}','{}',?,'数据',2,?)",UUID.randomUUID(),batch,version);
        jdbc.update("UPDATE fts_data_partition SET active_version_id=? WHERE id=?",version,partition);
        var result=http.ok("POST","/datasets/investment_position/query",Map.of("periodFrom","2025-12","periodTo","2025-12"));
        assertThat(result.path("total").asInt()).isEqualTo(1);
        assertThat(http.ok("POST","/datasets/investment_position/query",Map.of("periodFrom","2026-01")).path("total").asInt()).isZero();
    }
}
