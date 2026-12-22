package com.youzu.fts.imports;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.datasets.DatasetCatalog;
import com.youzu.fts.storage.SourceStorage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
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

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={"server.servlet.session.cookie.secure=false","fts.bootstrap.enabled=false","fts.worker.enabled=true","fts.worker.poll-delay-ms=100","fts.import.feedback-summary-rows=200"})
class ImportHttpIntegrationTest {
    @DynamicPropertySource static void database(DynamicPropertyRegistry registry) throws Exception {
        String url=System.getenv().getOrDefault("FTS_TEST_DB_URL","jdbc:postgresql://127.0.0.1:55432/fts_test");
        registry.add("spring.datasource.url",()->url+(url.contains("?")?"&":"?")+"currentSchema=fts_import_test");
        registry.add("spring.datasource.username",()->System.getenv().getOrDefault("FTS_TEST_DB_USER","fts"));
        registry.add("spring.datasource.password",()->System.getenv().getOrDefault("FTS_TEST_DB_PASSWORD",""));
        registry.add("spring.flyway.schemas",()->"fts_import_test"); registry.add("spring.flyway.default-schema",()->"fts_import_test");
        String storage=Files.createTempDirectory("fts-import-test-").toString(); registry.add("fts.storage-root",()->storage);
    }
    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    @Autowired DatasetCatalog catalog;
    @Autowired SourceStorage storage;
    HttpClient client;
    String csrf;
    UUID owner;
    @BeforeEach void fixture() throws Exception {
        jdbc.execute("TRUNCATE fts_user,fts_company CASCADE");
        owner=UUID.randomUUID();
        jdbc.update("INSERT INTO fts_company(id,name) VALUES ('A','合成甲'),('B','合成乙')");
        jdbc.update("INSERT INTO fts_user(id,username,display_name,password_hash) VALUES (?,'importer','合成导入员',?)",owner,new BCryptPasswordEncoder(4).encode("Synthetic-import-2026!"));
        jdbc.update("INSERT INTO fts_user_role VALUES (?,'MAINTAINER')",owner);
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'A'),(?,'B')",owner,owner);
        for(String module:List.of("imports","expense","master","investment")) jdbc.update("INSERT INTO fts_user_module VALUES (?,?)",owner,module);
        for(String company:List.of("A","B")) jdbc.update("INSERT INTO fts_master_record(id,type,record_id,company_id,version,name,data,reason,created_by) VALUES (?,'accounts','660201',?,1,'合成科目','{}','synthetic fixture',?)",UUID.randomUUID(),company,owner);
        client=HttpClient.newBuilder().cookieHandler(new CookieManager(null,CookiePolicy.ACCEPT_ALL)).build();
        csrf=json(request("GET","/auth/csrf",null)).path("token").asText();
        assertThat(request("POST","/auth/login",Map.of("username","importer","password","Synthetic-import-2026!")).statusCode()).isEqualTo(200);
        csrf=json(request("GET","/auth/csrf",null)).path("token").asText();
    }
    @Test void originalExpenseImportsAllSourceFieldsWithoutDoubleCountingTotal() throws Exception {
        var batch=finished(originalExpense(),"expense-v1");
        assertThat(batch.path("status").asText()).as(batch.toString()).isEqualTo("READY");
        assertThat(batch.path("totalRows").asInt()).isEqualTo(2);
        assertThat(apply(batch).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT SUM(amount) FROM fts_data_row WHERE dataset='expense'",java.math.BigDecimal.class)).isEqualByComparingTo("25");
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM fts_data_row WHERE period='2025-12' AND ledger='基准账簿' AND currency='CNY' AND unit='元'",Integer.class)).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT source_values_json->>'period' FROM fts_data_row LIMIT 1",String.class)).isEqualTo("2025.12");
    }
    @Test void originalExpenseDoesNotIgnoreMalformedTotalsOrExtraColumns() throws Exception {
        assertIssue(finished(mutate(originalExpense(),book->book.getSheetAt(0).getRow(3).getCell(26).setCellFormula("SUM(AA2:AA2)")),"expense-v1"),"REQUIRED_FIELD");
        assertIssue(finished(mutate(originalExpense(),book->book.getSheetAt(0).getRow(1).createCell(29).setCellValue("extra")),"expense-v1"),"UNMAPPED_COLUMN");
    }
    @Test void expenseCounterpartyCodesWithInternalSpacesRemainExact() throws Exception {
        var created=request("POST","/master/counterparties",Map.of("id","0012 3456","companyId","A","name","合成带空格编码","data",Map.of("active",true),"reason","保留原表编码"));
        assertThat(created.statusCode()).isEqualTo(201);
        var source=mutate(originalExpense(),book->book.getSheetAt(0).getRow(1).createCell(17).setCellValue("0012 3456"));
        var batch=finished(source,"expense-v1");assertThat(batch.path("status").asText()).isEqualTo("READY");
        assertThat(apply(batch).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT counterparty_id FROM fts_data_row WHERE counterparty_id IS NOT NULL",String.class)).isEqualTo("0012 3456");
    }
    private byte[] originalExpense() throws Exception {
        try(var book=new XSSFWorkbook();var out=new ByteArrayOutputStream()) {
            var sheet=book.createSheet("Sheet1");var header=sheet.createRow(0);int c=0;
            for(var value:catalog.template("expense-v1").manifest().path("sourceLayouts").get(0).path("headerSignature"))header.createCell(c++).setCellValue(value.asText());
            for(int i=1;i<=2;i++){
                var row=sheet.createRow(i);row.createCell(0).setCellValue("2025.12");row.createCell(1).setCellValue("A");row.createCell(3).setCellValue("660201");row.createCell(4).setCellValue("660201\\管理费用\\职工薪酬");
                row.createCell(21).setCellValue("管理费用");row.createCell(24).setCellValue("CNY");row.createCell(25).setCellValue(1);row.createCell(26).setCellValue(i==1?30:-5);row.createCell(27).setCellValue(i==1?30:-5);
            }
            var total=sheet.createRow(3);total.createCell(26).setCellFormula("SUM(AA2:AA3)");total.createCell(27).setCellFormula("SUM(AB2:AB3)");book.getCreationHelper().createFormulaEvaluator().evaluateAll();book.write(out);return out.toByteArray();
        }
    }
    @Test void dataVersionsPublishMonotonicNumbersAndPinHistoricalRows() throws Exception {
        var first=ready(List.of(expense("A","660201","10.10")));
        assertThat(apply(first).statusCode()).isEqualTo(200);
        var second=ready(List.of(expense("A","660201","20.20"),expense("A","660201","30.30")));
        assertThat(apply(second).statusCode()).isEqualTo(200);
        var response=request("GET","/data-versions?dataset=expense",null);
        assertThat(response.statusCode()).as(new String(response.body(),StandardCharsets.UTF_8)).isEqualTo(200);
        var items=json(response).path("items");assertThat(items).hasSize(2);
        assertThat(items.get(0).path("versionNumber").asLong()).isEqualTo(2);
        assertThat(items.get(0).path("rowCount").asLong()).isEqualTo(2);
        assertThat(items.get(0).path("status").asText()).isEqualTo("ACTIVE");
        assertThat(items.get(0).path("publishedByName").asText()).isEqualTo("合成导入员");
        assertThat(items.get(0).path("publishedAt").asText()).isNotBlank();
        var previous=items.get(1);assertThat(previous.path("status").asText()).isEqualTo("HISTORICAL");
        var detail=json(request("GET","/data-versions/"+previous.path("id").asText(),null));
        var rows=json(request("POST","/datasets/expense/query",detail.path("query")));
        assertThat(rows.path("total").asLong()).isEqualTo(1);
        assertThat(rows.toString()).contains("10.10");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_data_row",Long.class)).isEqualTo(3);
    }
    @Test void dataVersionDeletionRequiresReasonsIsAtomicAndPreservesEvidence() throws Exception {
        for(String amount:List.of("10.10","20.20","30.30"))assertThat(apply(ready(List.of(expense("A","660201",amount)))).statusCode()).isEqualTo(200);
        var listed=request("GET","/data-versions?dataset=expense",null);assertThat(listed.statusCode()).as(new String(listed.body(),StandardCharsets.UTF_8)).isEqualTo(200);
        var items=json(listed).path("items");String active=items.get(0).path("id").asText(),old=items.get(1).path("id").asText(),oldest=items.get(2).path("id").asText();
        assertThat(request("POST","/data-versions/delete",Map.of("ids",List.of(old),"reason","   ")).statusCode()).isEqualTo(400);
        assertThat(request("POST","/data-versions/delete",Map.of("ids",List.of(old,active),"reason","合成删除理由")).statusCode()).isEqualTo(409);
        assertThat(json(request("GET","/data-versions?dataset=expense",null)).path("total").asInt()).isEqualTo(3);
        var deleted=request("POST","/data-versions/delete",Map.of("ids",List.of(old,oldest),"reason","合成历史版本清理"));
        assertThat(deleted.statusCode()).as(new String(deleted.body(),StandardCharsets.UTF_8)).isEqualTo(200);
        assertThat(json(request("GET","/data-versions?dataset=expense",null)).path("total").asInt()).isEqualTo(1);
        var history=json(request("GET","/data-versions?dataset=expense&includeDeleted=true",null));
        assertThat(history.path("total").asInt()).isEqualTo(3);
        assertThat(history.toString()).contains("合成历史版本清理","DELETED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_data_row",Long.class)).isEqualTo(3);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_audit_event WHERE action='DATA_VERSION_DELETED' AND company_id='A' AND details->>'reason'='合成历史版本清理'",Long.class)).isEqualTo(2);
    }
    @Test void dataVersionRestoreCreatesNewNumberPreservesOtherScopesAndRejectsStaleOrLockedChanges() throws Exception {
        assertThat(apply(ready(List.of(expense("A","660201","10.10")))).statusCode()).isEqualTo(200);
        var list=request("GET","/data-versions?dataset=expense",null);assertThat(list.statusCode()).as(new String(list.body(),StandardCharsets.UTF_8)).isEqualTo(200);
        String old=json(list).path("items").get(0).path("id").asText();
        assertThat(apply(ready(List.of(expense("B","660201","88.88")))).statusCode()).isEqualTo(200);
        assertThat(apply(ready(List.of(expense("A","660201","20.20")))).statusCode()).isEqualTo(200);
        var detail=json(request("GET","/data-versions/"+old,null));
        var input=Map.of("expectedRevision",detail.path("expectedRevision").asText(),"reason","恢复合成历史数据");
        jdbc.update("UPDATE fts_month_state SET status='LOCKED' WHERE company_id='A'");
        assertThat(request("POST","/data-versions/"+old+"/restore",input).statusCode()).isEqualTo(409);
        jdbc.update("UPDATE fts_month_state SET status='DRAFT' WHERE company_id='A'");
        var restored=request("POST","/data-versions/"+old+"/restore",input);
        assertThat(restored.statusCode()).as(new String(restored.body(),StandardCharsets.UTF_8)).isEqualTo(200);
        assertThat(json(restored).path("versionNumber").asLong()).isEqualTo(4);
        assertThat(json(restored).path("status").asText()).isEqualTo("ACTIVE");
        assertThat(json(restored).path("sourceVersionId").asText()).isEqualTo(old);
        assertThat(json(request("GET","/data-versions/"+old,null)).path("status").asText()).isEqualTo("HISTORICAL");
        assertThat(jdbc.queryForObject("SELECT sum(d.amount) FROM fts_data_row d JOIN fts_data_partition p ON p.active_version_id=d.partition_version_id WHERE p.company_id='A'",java.math.BigDecimal.class)).isEqualByComparingTo("10.10");
        assertThat(jdbc.queryForObject("SELECT sum(d.amount) FROM fts_data_row d JOIN fts_data_partition p ON p.active_version_id=d.partition_version_id WHERE p.company_id='B'",java.math.BigDecimal.class)).isEqualByComparingTo("88.88");
        assertThat(request("POST","/data-versions/"+old+"/restore",input).statusCode()).isEqualTo(409);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_data_row",Long.class)).isEqualTo(3);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_audit_event WHERE action='DATA_VERSION_RESTORED' AND company_id='A'",Long.class)).isEqualTo(1);
    }
    @Test void dataVersionListsAndDeletesRecheckAllCompanyAndModulePermissions() throws Exception {
        assertThat(apply(ready(List.of(expense("A","660201","1"),expense("B","660201","2")))).statusCode()).isEqualTo(200);
        var listed=request("GET","/data-versions?dataset=expense",null);assertThat(listed.statusCode()).as(new String(listed.body(),StandardCharsets.UTF_8)).isEqualTo(200);
        var id=json(listed).path("items").get(0).path("id").asText();
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=? AND company_id='B'",owner);
        assertThat(json(request("GET","/data-versions?dataset=expense",null)).path("total").asInt()).isZero();
        assertThat(request("GET","/data-versions/"+id,null).statusCode()).isEqualTo(403);
        assertThat(request("POST","/data-versions/delete",Map.of("ids",List.of(id),"reason","越权尝试")).statusCode()).isEqualTo(403);
        jdbc.update("DELETE FROM fts_user_module WHERE user_id=? AND module='expense'",owner);
        assertThat(request("GET","/data-versions?dataset=expense",null).statusCode()).isEqualTo(403);
    }
    @Test void dataVersionReferenceRestoreRetiresCodesRemovedFromAllReplacedSets() throws Exception {
        var original=finished(workbook("account_chart-v1",List.of(chartAt("A","S1","0100"),chartAt("A","S2","0200"))),"account_chart-v1");
        assertThat(apply(original).statusCode()).isEqualTo(200);
        for(String reference:List.of("S1","S2")) {
            var batch=finished(workbook("account_chart-v1",List.of(chartAt("A",reference,reference.equals("S1")?"0100":"0200"),chartAt("A",reference,"0300"))),"account_chart-v1");
            assertThat(apply(batch).statusCode()).isEqualTo(200);
        }
        String id=original.path("id").asText();var detail=json(request("GET","/data-versions/"+id,null));
        var restored=request("POST","/data-versions/"+id+"/restore",Map.of("expectedRevision",detail.path("expectedRevision").asText(),"reason","恢复两套参考集"));
        assertThat(restored.statusCode()).as(new String(restored.body(),StandardCharsets.UTF_8)).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT data->>'active' FROM fts_master_record WHERE type='accounts' AND company_id='A' AND record_id='0300' ORDER BY version DESC LIMIT 1",String.class)).isEqualTo("false");
        assertThat(jdbc.queryForObject("SELECT data->>'sourceBatchId' FROM fts_master_record WHERE type='accounts' AND company_id='A' AND record_id='0100' ORDER BY version DESC LIMIT 1",String.class)).isEqualTo(id);
        assertIssue(finished(workbook("expense-v1",List.of(expense("A","0300","5.00"))),"expense-v1"),"UNKNOWN_ACCOUNT");
    }
    @Test void dataVersionReferenceRestoreRetiresLastSourceAfterOtherSetWasReplaced() throws Exception {
        var original=finished(workbook("account_chart-v1",List.of(chartAt("A","S1","0100"))),"account_chart-v1");
        assertThat(apply(original).statusCode()).isEqualTo(200);
        for(var rows:List.of(List.of(chartAt("A","S1","0100"),chartAt("A","S1","0300")),List.of(chartAt("A","S2","0200"),chartAt("A","S2","0300")),List.of(chartAt("A","S2","0200")))) {
            assertThat(apply(finished(workbook("account_chart-v1",rows),"account_chart-v1")).statusCode()).isEqualTo(200);
        }
        assertThat(jdbc.queryForObject("SELECT data->>'active' FROM fts_master_record WHERE company_id='A' AND record_id='0300' ORDER BY version DESC LIMIT 1",String.class)).isEqualTo("true");
        String id=original.path("id").asText();var detail=json(request("GET","/data-versions/"+id,null));
        assertThat(request("POST","/data-versions/"+id+"/restore",Map.of("expectedRevision",detail.path("expectedRevision").asText(),"reason","恢复最后一个引用来源")).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT data->>'active' FROM fts_master_record WHERE company_id='A' AND record_id='0300' ORDER BY version DESC LIMIT 1",String.class)).isEqualTo("false");
    }
    @Test void dataVersionReadOnlyAndDeletedVersionsCannotMutateAndNumbersAreNotReused() throws Exception {
        var first=ready(List.of(expense("A","660201","10.10")));assertThat(apply(first).statusCode()).isEqualTo(200);
        assertThat(apply(ready(List.of(expense("A","660201","20.20")))).statusCode()).isEqualTo(200);
        String id=first.path("id").asText();var detail=json(request("GET","/data-versions/"+id,null));
        jdbc.update("UPDATE fts_user_role SET role='VIEWER' WHERE user_id=?",owner);
        var input=Map.of("expectedRevision",detail.path("expectedRevision").asText(),"reason","合成恢复");
        assertThat(request("GET","/data-versions/"+id,null).statusCode()).isEqualTo(200);
        assertThat(request("POST","/data-versions/"+id+"/restore",input).statusCode()).isEqualTo(403);
        assertThat(request("POST","/data-versions/delete",Map.of("ids",List.of(id),"reason","合成删除")).statusCode()).isEqualTo(403);
        jdbc.update("UPDATE fts_user_role SET role='MAINTAINER' WHERE user_id=?",owner);
        assertThat(request("POST","/data-versions/delete",Map.of("ids",List.of(id),"reason","合成删除")).statusCode()).isEqualTo(200);
        assertThat(request("POST","/data-versions/"+id+"/restore",input).statusCode()).isEqualTo(409);
        assertThat(json(request("POST","/datasets/expense/query",detail.path("query"))).path("total").asInt()).isEqualTo(1);
        assertThat(apply(ready(List.of(expense("A","660201","30.30")))).statusCode()).isEqualTo(200);
        assertThat(json(request("GET","/data-versions?dataset=expense",null)).path("items").get(0).path("versionNumber").asInt()).isEqualTo(3);
    }
    @Test void originalRevenueWorkbookUsesDeclaredLayoutPreservesEvidenceAndAllowsLargeFactSheet() throws Exception {
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'revenue')",owner);
        var batch=finished(originalRevenue(1001,false),"revenue_cost-v1");
        assertThat(batch.path("status").asText()).isEqualTo("READY");
        assertThat(batch.path("totalRows").asInt()).isEqualTo(1001);
        String id=batch.path("id").asText();
        var preview=json(request("GET","/imports/"+id+"/preview",null));
        var first=preview.path("items").get(0);
        assertThat(first.toString()).contains("2025-12","基准账簿","70.07","7","CNY");
        var raw=jdbc.queryForObject("SELECT raw_values::text FROM fts_import_row WHERE batch_id=? AND row_number=2",String.class,UUID.fromString(id));
        assertThat(raw).contains("202512","ROUND(R2*T2,2)","#N/A");
        assertThat(request("GET","/imports/"+id+"/source",null).statusCode()).isEqualTo(403);
        assertThat(apply(batch).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT sum(amount) FROM fts_data_row WHERE batch_id=?",java.math.BigDecimal.class,UUID.fromString(id))).isEqualByComparingTo("70140.07");
    }
    @Test void originalRevenueMissingCompanyStaysInvalidWithDownloadableFailures() throws Exception {
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'revenue')",owner);
        var batch=awaitFinished(json(upload(originalRevenue(2,true),"revenue_cost-v1",UUID.randomUUID().toString(),Map.of("companyId","A"))).path("id").asText());
        assertThat(batch.path("status").asText()).isEqualTo("INVALID");
        assertThat(batch.path("totalRows").asInt()).isEqualTo(2);
        assertThat(batch.path("errorRows").asInt()).isEqualTo(1);
        assertIssue(batch,"REQUIRED_FIELD");
        assertThat(request("GET","/imports/"+batch.path("id").asText()+"/failures",null).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_data_row",Integer.class)).isZero();
    }
    private byte[] originalRevenue(int count,boolean missingCompany) throws Exception {
        try(var book=new XSSFWorkbook();var output=new ByteArrayOutputStream()) {
            for(int i=0;i<5;i++)book.createSheet("附表"+i).createRow(0).createCell(0).setCellValue("仅作来源证据");
            var sheet=book.createSheet("合成收入主表");var header=sheet.createRow(0);int c=0;
            for(var name:catalog.template("revenue_cost-v1").manifest().path("sourceLayouts").get(0).path("headerSignature"))header.createCell(c++).setCellValue(name.asText());
            for(int i=1;i<=count;i++) {
                var row=sheet.createRow(i);
                row.createCell(0).setCellValue("202512");if(!(missingCompany&&i==count))row.createCell(2).setCellValue("A");
                row.createCell(3).setCellValue("合成公司");row.createCell(4).setCellValue("660201");row.createCell(5).setCellValue("收入");
                row.createCell(6).setCellValue("N/A");row.createCell(15).setCellValue("USD");row.createCell(17).setCellValue(10.01);row.createCell(19).setCellValue(7);
                var amount=row.createCell(18);amount.setCellFormula("ROUND(R"+(i+1)+"*T"+(i+1)+",2)");amount.getCTCell().setV("70.07");
                row.createCell(20).setCellErrorValue(org.apache.poi.ss.usermodel.FormulaError.NA.getCode());
            }
            book.write(output);return output.toByteArray();
        }
    }
    @Test void originalRevenueRejectsWrongHeaderExtraContentAndMissingAmountCache() throws Exception {
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'revenue')",owner);
        var source=originalRevenue(1,false);
        assertIssue(finished(mutate(source,book->book.getSheetAt(5).getRow(0).getCell(0).setCellValue("错误表头")),"revenue_cost-v1"),"SOURCE_HEADER_MISMATCH");
        assertIssue(finished(mutate(source,book->book.getSheetAt(5).getRow(1).createCell(23).setCellValue("不能丢弃")),"revenue_cost-v1"),"UNMAPPED_COLUMN");
        assertIssue(finished(mutate(source,book->book.getSheetAt(5).getRow(1).getCell(18).getCTCell().unsetV()),"revenue_cost-v1"),"FORMULA_CACHE_MISSING");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_data_row",Integer.class)).isZero();
    }
    @Test void automaticReferenceVersionCanBeRestoredAndInvalidatesPendingCrossSetReview() throws Exception {
        var original=workbook("account_chart-v1",List.of(chartAt("A","S1","0100")));
        var upload=upload(original,"account_chart-v1",UUID.randomUUID().toString(),Map.of("autoApplyNew","true"));
        var id=json(upload).path("id").asText();
        assertThat(awaitFinished(id).path("status").asText()).isEqualTo("APPLIED");
        assertThat(jdbc.queryForObject("SELECT published_by FROM fts_dataset_version WHERE id=?",UUID.class,UUID.fromString(id))).isEqualTo(owner);
        var replacement=finished(workbook("account_chart-v1",List.of(chartAt("A","S1","0200"))),"account_chart-v1");
        assertThat(apply(replacement).statusCode()).isEqualTo(200);
        // Another reference set leaves S1's partition untouched but shares its master code.
        var pending=finished(workbook("account_chart-v1",List.of(chartAt("A","S2","0100"))),"account_chart-v1");
        assertThat(pending.path("requiresOverwriteConfirmation").asBoolean()).isTrue();
        var detail=json(request("GET","/data-versions/"+id,null));
        var restored=request("POST","/data-versions/"+id+"/restore",Map.of("expectedRevision",detail.path("expectedRevision").asText(),"reason","恢复自动导入的科目表"));
        assertThat(restored.statusCode()).as(new String(restored.body(),StandardCharsets.UTF_8)).isEqualTo(200);
        assertThat(json(restored).path("versionNumber").asInt()).isEqualTo(3);
        assertThat(json(apply(pending)).path("code").asText()).isEqualTo("STALE_REVISION");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_dataset_version",Long.class)).isEqualTo(3);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_data_partition WHERE reference_set_id='S2'",Long.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT data->>'sourceBatchId' FROM fts_master_record WHERE company_id='A' AND record_id='0100' ORDER BY version DESC LIMIT 1",String.class)).isEqualTo(id);
    }
    @Test void automaticApplyCompletesOnceWithoutAnyBrowserFollowUp() throws Exception {
        var source=workbook("expense-v1",List.of(expense("A","660201","12.25")));
        String key=UUID.randomUUID().toString();
        var options=Map.of("autoApplyNew","true");
        var response=upload(source,"expense-v1",key,options);
        assertThat(response.statusCode()).isEqualTo(202);
        UUID id=UUID.fromString(json(response).path("id").asText());
        // No HTTP requests, including polling, while the worker validates and applies.
        long deadline=System.nanoTime()+Duration.ofSeconds(20).toNanos();
        String state;
        do {
            state=jdbc.queryForObject("SELECT status FROM fts_import_batch WHERE id=?",String.class,id);
            if(List.of("READY","APPLIED","FAILED","INVALID").contains(state))break;
            Thread.sleep(50);
        } while(System.nanoTime()<deadline);
        assertThat(state).isEqualTo("APPLIED");
        assertThat(jdbc.queryForObject("SELECT published_by FROM fts_dataset_version WHERE batch_id=?",UUID.class,id)).isEqualTo(owner);
        assertThat(jdbc.queryForObject("SELECT active_record_id FROM fts_data_partition WHERE dataset='expense'",UUID.class)).isEqualTo(id);
        assertThat(json(upload(source,"expense-v1",key,options)).path("id").asText()).isEqualTo(id.toString());
        assertThat(upload(source,"expense-v1",key).statusCode()).isEqualTo(409);
        assertThat(jdbc.queryForObject("SELECT r.amount FROM fts_data_row r JOIN fts_data_partition p ON p.active_version_id=r.partition_version_id",java.math.BigDecimal.class)).isEqualByComparingTo("12.25");
        assertThat(jdbc.queryForObject("SELECT actor_id FROM fts_audit_event WHERE action='IMPORT_APPLIED' AND target_id=?",UUID.class,id.toString())).isEqualTo(owner);
    }
    @Test void automaticApplyNeverConfirmsOverwriteOrDuplicateOrInvalidRows() throws Exception {
        var a=expense("A","660201","12.25");
        var b=expense("B","660201","21.30");
        assertThat(apply(ready(List.of(a))).statusCode()).isEqualTo(200);
        for(var upload:List.of(List.of(a,b),List.of(b,b))){
            var batch=uploadAutomatic(upload);
            assertThat(batch.path("status").asText()).isEqualTo("READY");
            assertThat(batch.path("requiresOverwriteConfirmation").asBoolean()).isTrue();
        }
        assertThat(uploadAutomatic(List.of(b,expense("B","660201","not-a-number"))).path("status").asText()).isEqualTo("INVALID");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_partition_version",Long.class)).isOne();
    }
    @Test void automaticApplyKeepsLockedBatchForExplicitReview() throws Exception {
        jdbc.update("INSERT INTO fts_month_state(company_id,period,status) VALUES ('B','2025-12','LOCKED')");
        var batch=uploadAutomatic(List.of(expense("A","660201","12.25"),expense("B","660201","21.30")));
        assertThat(batch.path("status").asText()).isEqualTo("READY");
        assertThat(batch.path("failureCode").asText()).isEqualTo("MONTH_LOCKED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_month_state",Long.class)).isOne();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_partition_version",Long.class)).isZero();
        jdbc.update("UPDATE fts_month_state SET status='DRAFT' WHERE company_id='B'");
        var applied=json(apply(batch));
        assertThat(applied.path("status").asText()).isEqualTo("APPLIED");
        assertThat(applied.path("failureCode").isNull()).isTrue();
    }
    @Test void automaticApplyRechecksRoleAfterUpload() throws Exception {
        String id;
        // Hold the worker at the reference snapshot until the uploader loses the role.
        try(var gate=jdbc.getDataSource().getConnection()){
            gate.setAutoCommit(false);
            try(var statement=gate.createStatement()){
                statement.execute("LOCK TABLE fts_import_reference_snapshot IN ACCESS EXCLUSIVE MODE");
                var source=workbook("expense-v1",List.of(expense("A","660201","12.25")));
                var response=upload(source,"expense-v1",UUID.randomUUID().toString(),Map.of("autoApplyNew","true"));
                assertThat(response.statusCode()).isEqualTo(202);
                id=json(response).path("id").asText();
                jdbc.update("UPDATE fts_user_role SET role='VIEWER' WHERE user_id=?",owner);
            } finally {
                gate.rollback();
            }
        }
        var batch=awaitFinished(id);
        assertThat(batch.path("status").asText()).isEqualTo("READY");
        assertThat(batch.path("failureCode").asText()).isEqualTo("ROLE_FORBIDDEN");
        assertThat(batch.path("canApply").asBoolean()).isFalse();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_partition_version",Long.class)).isZero();
    }
    @Test void automaticApplyAttributesNewMasterRecordsToTheBatchOwner() throws Exception {
        manualMaster("accounts","B","0100",1);
        manualMaster("funds","A","0100",1);
        var source=workbook("account_chart-v1",List.of(chart("0100")));
        var response=upload(source,"account_chart-v1",UUID.randomUUID().toString(),Map.of("autoApplyNew","true"));
        assertThat(response.statusCode()).isEqualTo(202);
        var applied=awaitFinished(json(response).path("id").asText());
        assertThat(applied.path("status").asText()).isEqualTo("APPLIED");
        assertThat(jdbc.queryForObject("SELECT created_by FROM fts_master_record WHERE record_id='0100' AND company_id='A' AND type='accounts'",UUID.class)).isEqualTo(owner);
    }
    void manualMaster(String type,String company,String record,int version){
        jdbc.update("INSERT INTO fts_master_record(id,type,record_id,company_id,version,name,data,reason,created_by) VALUES (?,?,?,?,?,'手工维护名称','{}','synthetic',?)",
            UUID.randomUUID(),type,record,company,version,owner);
    }
    @Test void automaticApplyRequiresMasterReviewEvenWhenNoReferencePartitionExists() throws Exception {
        for(boolean account:List.of(true,false)){
            String template=account?"account_chart-v1":"fund_master-v1";
            String type=account?"accounts":"funds";
            manualMaster(type,"A","0100",1);
            var record=account?chart("0100"):Map.of("reportingCompanyId","A","fundId","0100","referenceSetId","OTHER","fundName","新基金");
            var response=upload(workbook(template,List.of(record)),template,UUID.randomUUID().toString(),Map.of("autoApplyNew","true"));
            var batch=awaitFinished(json(response).path("id").asText());
            String path="/imports/"+batch.path("id").asText();
            assertThat(batch.path("status").asText()).isEqualTo("READY");
            assertThat(batch.path("requiresOverwriteConfirmation").asBoolean()).isTrue();
            var preview=json(request("GET",path+"/preview?change=replacement",null));
            assertThat(preview.path("total").asInt()).isOne();
            assertThat(preview.path("items").get(0).path("masterReplacement").asText()).contains("手工维护名称","0100");
            assertThat(json(request("POST",path+"/apply",Map.of("expectedRevision",batch.path("expectedRevision").asText()))).path("code").asText()).isEqualTo("OVERWRITE_CONFIRMATION_REQUIRED");
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_master_record WHERE type=? AND record_id='0100'",Long.class,type)).isOne();
            assertThat(apply(batch).statusCode()).isEqualTo(200);
            assertThat(jdbc.queryForObject("SELECT name FROM fts_master_record WHERE type=? AND record_id='0100' AND version=2",String.class,type)).isEqualTo(account?"合成科目 0100":"新基金");
        }
    }
    @Test void automaticApplyCannotUseOutdatedConsentWhenMasterIsCreatedOrChangedAfterValidation() throws Exception {
        for(int previousVersion:List.of(0,1)){
            var batch=finished(workbook("account_chart-v1",List.of(chart("0100"))),"account_chart-v1");
            manualMaster("accounts","A","0100",previousVersion+1);
            var attempt=apply(batch);
            assertThat(attempt.statusCode()).isEqualTo(409);
            assertThat(json(attempt).path("code").asText()).isEqualTo("STALE_REVISION");
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_partition_version",Long.class)).isZero();
        }
    }
    JsonNode uploadAutomatic(List<Map<String,String>> rows) throws Exception {
        var uploaded=upload(workbook("expense-v1",rows),"expense-v1",UUID.randomUUID().toString(),Map.of("autoApplyNew","true"));
        assertThat(uploaded.statusCode()).isEqualTo(202);
        return awaitFinished(json(uploaded).path("id").asText());
    }
    @Test void auditImportsRequireAllCompaniesAndTheBusinessModuleEvenWithAFilter() throws Exception {
        var batch=ready(List.of(expense("A","660201","12.25"),expense("B","660201","21.30")));
        assertThat(apply(batch).statusCode()).isEqualTo(200);
        var single=ready(List.of(expense("A","660201","12.25")));
        loginSecond();
        assertThat(request("GET","/audit-events?module=imports",null).statusCode()).isEqualTo(403);
        jdbc.update("INSERT INTO fts_user_role SELECT id,'REVIEWER' FROM fts_user WHERE username='other'");
        assertThat(request("POST","/imports/"+single.path("id").asText()+"/return",Map.of("reason","修订金额")).statusCode()).isEqualTo(200);
        assertThat(importAudit("").path("total").asInt()).isEqualTo(4);
        assertThat(importAudit("&companyId=B").path("total").asInt()).isEqualTo(2);
        var events=importAudit("&companyId=A&importId="+batch.path("id").asText());
        assertThat(events.path("total").asInt()).isEqualTo(2);
        assertThat(events.path("items").toString()).contains("IMPORT_APPLIED","IMPORT_UPLOADED");
        for(var event:events.path("items")){
            assertThat(event.path("companyIds")).isEqualTo(mapper.valueToTree(List.of("A","B")));
            assertThat(event.path("companyId").isNull()).isTrue();
        }
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=(SELECT id FROM fts_user WHERE username='other') AND company_id='B'");
        assertThat(importAudit("&companyId=A&importId="+batch.path("id").asText()).path("total").asInt()).isZero();
        assertThat(importAudit("&companyId=A").path("total").asInt()).isEqualTo(2);
        var returned=importAudit("&action=IMPORT_RETURNED").path("items").get(0);
        assertThat(returned.path("companyId").asText()).isEqualTo("A");
        assertThat(returned.path("details").path("reason").asText()).isEqualTo("修订金额");
        jdbc.update("DELETE FROM fts_user_module WHERE user_id=(SELECT id FROM fts_user WHERE username='other') AND module='expense'");
        assertThat(importAudit("").path("total").asInt()).isZero();
    }
    @Test void auditImportsRejectUnverifiedCompanyScopeAndDanglingEvents() throws Exception {
        jdbc.update("INSERT INTO fts_user_role VALUES (?,'ADMIN')",owner);
        var batch=ready(List.of(expense("A","660201","10")));
        assertThat(importAudit("").path("total").asInt()).isOne();
        jdbc.update("UPDATE fts_import_batch SET validation_context='{}' WHERE id=?",UUID.fromString(batch.path("id").asText()));
        jdbc.update("INSERT INTO fts_audit_event(id,action,module,company_id,target_type,target_id) VALUES (?,'IMPORT_APPLIED','imports','A','import',?),(?,'IMPORT_APPLIED','imports',NULL,'import','missing')",
            UUID.randomUUID(),batch.path("id").asText(),UUID.randomUUID());
        assertThat(importAudit("").path("total").asInt()).isZero();
    }
    JsonNode importAudit(String filters) throws Exception {
        var response=request("GET","/audit-events?module=imports"+filters,null);
        assertThat(response.statusCode()).as(new String(response.body(),StandardCharsets.UTF_8)).isEqualTo(200);
        return json(response);
    }
    @Test void duplicatePreflightRequiresExplicitOverwriteAndPreservesUnmentionedScopes() throws Exception {
        var original=ready(List.of(expense("A","660201","10.10"),expense("B","660201","20.20")));
        assertThat(apply(original).statusCode()).isEqualTo(200);
        var newMonth=expense("A","660201","30.30");newMonth.put("period","2026-01");
        var replacement=ready(List.of(expense("A","660201","10.10"),expense("A","660201","11.11"),newMonth));
        String id=replacement.path("id").asText();
        assertThat(replacement.path("requiresOverwriteConfirmation").asBoolean()).isTrue();
        var preview=json(request("GET","/imports/"+id+"/preview",null));
        assertThat(preview.path("items").get(0).path("changeType").asText()).isEqualTo("DUPLICATE");
        assertThat(preview.path("items").get(1).path("changeType").asText()).isEqualTo("NEW");
        assertThat(preview.path("items").get(1).path("replacesPartition").asBoolean()).isTrue();
        assertThat(preview.path("items").get(2).path("replacesPartition").asBoolean()).isFalse();
        assertThat(json(request("GET","/imports/"+id+"/preview?change=duplicate",null)).path("total").asInt()).isEqualTo(1);
        assertThat(json(request("GET","/imports/"+id+"/existing",null)).path("items").toString()).contains("10.10").doesNotContain("20.20");
        var denied=request("POST","/imports/"+id+"/apply",Map.of("expectedRevision",replacement.path("expectedRevision").asText()));
        assertThat(denied.statusCode()).isEqualTo(409);
        assertThat(json(denied).path("code").asText()).isEqualTo("OVERWRITE_CONFIRMATION_REQUIRED");
        assertThat(jdbc.queryForObject("SELECT sum(r.amount) FROM fts_data_row r JOIN fts_data_partition p ON p.active_version_id=r.partition_version_id",java.math.BigDecimal.class)).isEqualByComparingTo("30.30");
        assertThat(apply(replacement).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT sum(r.amount) FROM fts_data_row r JOIN fts_data_partition p ON p.active_version_id=r.partition_version_id",java.math.BigDecimal.class)).isEqualByComparingTo("71.71");
        assertThat(json(request("GET","/imports/"+id+"/preview",null)).path("items").get(0).path("importResult").asText()).isEqualTo("SUCCESS");
        // Classification is tied to the checked snapshot, even after activation.
        assertThat(json(request("GET","/imports/"+id+"/preview?change=new",null)).path("total").asInt()).isEqualTo(2);
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=? AND company_id='A'",owner);
        assertThat(request("GET","/imports/"+id+"/existing",null).statusCode()).isEqualTo(403);
    }
    @Test void inactiveUnassignedCompanyCannotExposeHistoricalRowsThroughDuplicateReview() throws Exception {
        var original=ready(List.of(expense("A","660201","123.45")));assertThat(apply(original).statusCode()).isEqualTo(200);
        jdbc.update("UPDATE fts_company SET active=false WHERE id='A'");
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=? AND company_id='A'",owner);
        var invalid=finished(workbook("expense-v1",List.of(expense("A","660201","123.45"))),"expense-v1");
        assertThat(invalid.path("status").asText()).isEqualTo("INVALID");
        var preview=json(request("GET","/imports/"+invalid.path("id").asText()+"/preview",null));
        assertThat(preview.path("items").get(0).path("changeType").asText()).isEqualTo("UNRESOLVED");
        assertThat(preview.path("items").get(0).path("replacesPartition").asBoolean()).isFalse();
        assertThat(request("GET","/imports/"+invalid.path("id").asText()+"/existing",null).statusCode()).isEqualTo(403);
        var emptyMonth=expense("A","660201","1.00");emptyMonth.put("period","2030-01");
        var noHistory=finished(workbook("expense-v1",List.of(emptyMonth)),"expense-v1");
        assertThat(request("GET","/imports/"+noHistory.path("id").asText()+"/existing",null).statusCode()).isEqualTo(403);
    }
    @Test void ownerCanDownloadOwnFailedStructuredRowsWithoutDownloadingUnverifiedWorkbook() throws Exception {
        var row=expense("UNKNOWN-COMPANY","660201","2.20");
        byte[] file=mutate(workbook("expense-v1",List.of(row)),book->book.createSheet("未核验附属页").createRow(0).createCell(0).setCellValue("不得出现在失败行下载"));
        var batch=finished(file,"expense-v1");String id=batch.path("id").asText();
        assertThat(batch.path("canDownloadFailedRows").asBoolean()).isTrue();
        assertThat(request("GET","/imports/"+id+"/feedback",null).statusCode()).isEqualTo(403);
        var response=request("GET","/imports/"+id+"/failures",null);assertThat(response.statusCode()).isEqualTo(200);
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(response.body()))){
            assertThat(book.getNumberOfSheets()).isEqualTo(1);
            assertThat(book.getSheet("失败数据").getRow(1).getCell(index("expense-v1","companyId")+2).getStringCellValue()).isEqualTo("UNKNOWN-COMPANY");
        }
        loginSecond();assertThat(request("GET","/imports/"+id+"/failures",null).statusCode()).isEqualTo(403);
    }
    @Test void failedRowsDownloadPreservesUnmappedOriginalColumns() throws Exception {
        int extraColumn=catalog.template("expense-v1").fields().size();
        byte[] source=mutate(workbook("expense-v1",List.of(expense("A","660201","1.10"))),book->book.getSheet("数据").getRow(1).createCell(extraColumn).setCellValue("额外来源内容"));
        var batch=finished(source,"expense-v1");assertThat(batch.path("status").asText()).isEqualTo("INVALID");
        var response=request("GET","/imports/"+batch.path("id").asText()+"/failures",null);assertThat(response.statusCode()).isEqualTo(200);
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(response.body()))){
            var failed=book.getSheet("失败数据");
            assertThat(failed.getRow(0).getCell(extraColumn+2).getStringCellValue()).contains("sourceC"+(extraColumn+1));
            assertThat(failed.getRow(1).getCell(extraColumn+2).getStringCellValue()).isEqualTo("额外来源内容");
            assertThat(failed.getRow(1).getCell(extraColumn+3).getStringCellValue()).contains("UNMAPPED_COLUMN");
        }
    }
    @Test void sameFileCanBeUploadedForDuplicateReviewButNeverSilentlyApplied() throws Exception {
        byte[] source=workbook("expense-v1",List.of(expense("A","660201","1.10")));
        var first=finished(source,"expense-v1");assertThat(apply(first).statusCode()).isEqualTo(200);
        String key=UUID.randomUUID().toString();var response=upload(source,"expense-v1",key);
        assertThat(response.statusCode()).isEqualTo(202);
        var second=awaitFinished(json(response).path("id").asText());
        assertThat(second.path("status").asText()).isEqualTo("READY");
        assertThat(second.path("requiresOverwriteConfirmation").asBoolean()).isTrue();
        assertThat(json(upload(source,"expense-v1",key)).path("id")).isEqualTo(second.path("id"));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_partition_version",Long.class)).isEqualTo(1);
    }
    @Test void failureDownloadContainsOnlyBadRowsWithFullValuesAndReasons() throws Exception {
        var batch=finished(workbook("expense-v1",List.of(expense("A","660201","1.10"),expense("A","UNKNOWN","2.20"))),"expense-v1");
        var preview=json(request("GET","/imports/"+batch.path("id").asText()+"/preview?result=errors",null));
        assertThat(preview.path("total").asInt()).isEqualTo(1);
        assertThat(preview.path("items").get(0).path("importResult").asText()).isEqualTo("ERROR");
        assertThat(preview.path("items").get(0).path("errors").toString()).contains("UNKNOWN_ACCOUNT");
        var response=request("GET","/imports/"+batch.path("id").asText()+"/feedback",null);
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(response.body()))){
            var failed=book.getSheet("失败数据");assertThat(failed).isNotNull();
            assertThat(failed.getLastRowNum()).isEqualTo(1);
            assertThat(failed.getRow(1).getCell(index("expense-v1","amount")+2).getStringCellValue()).isEqualTo("2.20");
            assertThat(failed.getRow(1).getCell(failed.getRow(0).getLastCellNum()-1).getStringCellValue()).contains("UNKNOWN_ACCOUNT");
            assertThat(failed.getRow(1).getCell(1).getStringCellValue()).isEqualTo("3");
        }
    }
    @Test void taxRollupKeepsPeriodBasisAndAuthorization() throws Exception {
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'tax')",owner);
        var separate=new java.util.HashMap<>(taxObservation("B","2025-12","4.00"));
        separate.put("basis","其他口径");
        var batch=awaitFinished(json(upload(workbook("tax_observation-v1",List.of(
            taxObservation("A","2025-12","0.10"),taxObservation("B","2025-12","0.20"),
            taxObservation("B","2025-11","8.00"),separate)),"tax_observation-v1",UUID.randomUUID().toString(),Map.of())).path("id").asText());
        assertThat(apply(batch).statusCode()).isEqualTo(200);
        var path="/tax/tax_observation/query";
        var result=json(request("POST",path,Map.of("periodFrom","2025-12","pageSize",1)));
        assertThat(result.path("summary").size()).isEqualTo(2);
        assertThat(result.path("summary").toString()).contains("\"value\":\"0.30\"","\"companies\":2","4.00").doesNotContain("8.00");
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=? AND company_id='B'",owner);
        var restricted=json(request("POST",path,Map.of()));
        assertThat(restricted.path("summary").size()).isEqualTo(1);
        assertThat(restricted.path("summary").get(0).path("value").asText()).isEqualTo("0.10");
    }
    @Test void taxObservationsKeepExactSourceValuesAndReplaceOnlyIncludedCompanyMonths() throws Exception {
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'tax')",owner);
        var a=taxObservation("A","2025-12","0.10");
        var b=taxObservation("B","2025-11","0.20");
        var first=awaitFinished(json(upload(workbook("tax_observation-v1",List.of(a,b)),"tax_observation-v1",UUID.randomUUID().toString(),Map.of())).path("id").asText());
        assertThat(first.path("status").asText()).as(first.toString()).isEqualTo("READY");
        assertThat(apply(first).statusCode()).isEqualTo(200);
        var revised=awaitFinished(json(upload(workbook("tax_observation-v1",List.of(taxObservation("A","2025-12","0.30"))),"tax_observation-v1",UUID.randomUUID().toString(),Map.of())).path("id").asText());
        assertThat(apply(revised).statusCode()).isEqualTo(200);
        var result=json(request("POST","/tax/tax_observation/query",Map.of("pageSize",1)));
        assertThat(result.path("total").asInt()).as(result.toString()).isEqualTo(2);
        assertThat(result.path("items").size()).isEqualTo(1);
        assertThat(result.path("chartRows").size()).isEqualTo(2);
        assertThat(result.path("chartRows").toString()).contains("0.30","0.20").doesNotContain("0.10");
        assertThat(result.path("totals").path("amount").isNull()).isTrue();
        assertThat(result.path("versionIds").size()).isEqualTo(2);
        var source=result.path("chartRows").get(0);
        var lineage=json(request("GET","/datasets/tax_observation/rows/"+source.path("id").asText()+"/lineage",null));
        assertThat(lineage.path("cellEvidence").isEmpty()).isFalse();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_partition_version",Long.class)).isEqualTo(3);
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=? AND company_id='B'",owner);
        assertThat(json(request("POST","/tax/tax_observation/query",Map.of())).path("total").asInt()).isEqualTo(1);
        assertThat(request("POST","/tax/tax_observation/query",Map.of("companyIds",List.of("B"))).statusCode()).isEqualTo(403);
        assertThat(request("POST","/tax/expense/query",Map.of()).statusCode()).isEqualTo(400);
        jdbc.update("DELETE FROM fts_user_module WHERE user_id=? AND module='tax'",owner);
        assertThat(request("POST","/tax/tax_observation/query",Map.of()).statusCode()).isEqualTo(403);
    }
    @Test void taxInvalidMetricAndDuplicateCaseBlockTheWholeBatch() throws Exception {
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'tax')",owner);
        var invalid=new LinkedHashMap<>(taxObservation("A","2025-12","10.00"));invalid.put("metric","quota");
        var bad=awaitFinished(json(upload(workbook("tax_observation-v1",List.of(taxObservation("B","2025-12","20.00"),invalid)),"tax_observation-v1",UUID.randomUUID().toString(),Map.of())).path("id").asText());
        assertThat(bad.path("status").asText()).isEqualTo("INVALID");
        assertThat(apply(bad).statusCode()).isEqualTo(409);
        var entry=new LinkedHashMap<String,String>(Map.of("companyId","A","period","2025-12","caseId","CASE-1","category","研发","description","合成复核事项","status","待处理"));
        entry.putAll(Map.of("sourcePeriod","2025","sourceFile","synthetic.xlsx","sourceSheet","合成事项","sourceCell","G4","basis","人工确认"));
        var duplicate=awaitFinished(json(upload(workbook("tax_case-v1",List.of(entry,entry)),"tax_case-v1",UUID.randomUUID().toString(),Map.of())).path("id").asText());
        assertThat(duplicate.path("status").asText()).isEqualTo("INVALID");
        var valid=awaitFinished(json(upload(workbook("tax_case-v1",List.of(entry)),"tax_case-v1",UUID.randomUUID().toString(),Map.of())).path("id").asText());
        assertThat(valid.path("status").asText()).as(valid.toString()).isEqualTo("READY");
        assertThat(apply(valid).statusCode()).isEqualTo(200);
        var result=json(request("POST","/tax/tax_case/query",Map.of("filters",List.of(Map.of("field","description","operator","contains","value","复核")))));
        assertThat(result.path("total").asInt()).isEqualTo(1);
        assertThat(result.path("chartRows").get(0).path("values").path("dueOn").isNull()).isTrue();
    }
    @Test void taxChartsNeverUseOnlyTheFirstTablePageOrInventZeroForMissingValues() throws Exception {
        jdbc.update("INSERT INTO fts_user_module VALUES (?,'tax')",owner);
        var rows=new ArrayList<Map<String,String>>();
        for(int i=0;i<201;i++){var row=new LinkedHashMap<>(taxObservation("A","2025-12","0.10"));row.put("category","合成地区"+i);if(i==0)row.remove("value");rows.add(row);}
        var batch=awaitFinished(json(upload(workbook("tax_observation-v1",rows),"tax_observation-v1",UUID.randomUUID().toString(),Map.of())).path("id").asText());
        assertThat(batch.path("status").asText()).as(batch.toString()).isEqualTo("READY");
        assertThat(apply(batch).statusCode()).isEqualTo(200);
        var all=json(request("POST","/tax/tax_observation/query",Map.of("pageSize",10)));
        assertThat(all.path("total").asInt()).isEqualTo(201);
        assertThat(all.path("items").size()).isEqualTo(10);
        assertThat(all.path("chartTruncated").asBoolean()).isTrue();
        assertThat(all.path("chartRows").isEmpty()).isTrue();
        var filtered=json(request("POST","/tax/tax_observation/query",Map.of("periodFrom","2025-12","filters",List.of(Map.of("field","category","operator","eq","value","合成地区0")))));
        assertThat(filtered.path("total").asInt()).isEqualTo(1);
        assertThat(filtered.path("chartRows").get(0).path("values").path("value").isNull()).isTrue();
        assertThat(json(request("POST","/tax/tax_observation/query",Map.of("periodFrom","2026-01"))).path("total").asInt()).isZero();
    }
    private Map<String,String> taxObservation(String company,String period,String value) {
        return Map.ofEntries(Map.entry("companyId",company),Map.entry("period",period),Map.entry("report","payments"),
            Map.entry("metric","outflow"),Map.entry("category","合成地区"),Map.entry("value",value),Map.entry("currency","CNY"),
            Map.entry("unit","元"),Map.entry("sourcePeriod",period),Map.entry("sourceFile","synthetic.xlsx"),
            Map.entry("sourceSheet","合成月报"),Map.entry("sourceCell","E4"),Map.entry("basis","实缴"));
    }
    @Test void reviewerReturnsBatchWithReasonAndRevisionPreservesOriginal() throws Exception {
        var active=ready(List.of(expense("A","660201","10.10")));assertThat(apply(active).statusCode()).isEqualTo(200);
        var batch=ready(List.of(expense("A","660201","20.20")));String id=batch.path("id").asText();
        jdbc.update("INSERT INTO fts_user_role VALUES (?,'REVIEWER')",owner);
        var returned=request("POST","/imports/"+id+"/return",Map.of("reason","请核对费用归属"));
        assertThat(returned.statusCode()).as(new String(returned.body(),StandardCharsets.UTF_8)).isEqualTo(200);
        assertThat(json(returned).path("status").asText()).isEqualTo("RETURNED");
        assertThat(json(returned).path("returnReason").asText()).isEqualTo("请核对费用归属");
        assertThat(json(returned).path("returnedBy").asText()).isEqualTo(owner.toString());
        assertThat(java.time.Instant.parse(json(returned).path("returnedAt").asText())).isNotNull();
        assertThat(json(returned).path("canApply").asBoolean()).isFalse();
        assertThat(apply(batch).statusCode()).isEqualTo(409);
        assertThat(request("GET","/imports/"+id+"/preview",null).statusCode()).isEqualTo(200);
        assertThat(request("GET","/imports/"+id+"/issues",null).statusCode()).isEqualTo(200);
        assertThat(request("GET","/imports/"+id+"/source",null).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT sum(r.amount) FROM fts_data_row r JOIN fts_data_partition p ON p.active_version_id=r.partition_version_id",java.math.BigDecimal.class)).isEqualByComparingTo("10.10");
        assertThat(request("POST","/imports/"+id+"/return",Map.of("reason","覆盖旧原因")).statusCode()).isEqualTo(409);
        var revised=upload(workbook("expense-v1",List.of(expense("A","660201","30.30"))),"expense-v1",UUID.randomUUID().toString(),Map.of("revisionOf",id));
        assertThat(revised.statusCode()).isEqualTo(202);
        var revision=awaitFinished(json(revised).path("id").asText());assertThat(revision.path("revisionOf").asText()).isEqualTo(id);
        assertThat(apply(revision).statusCode()).isEqualTo(200);
        assertThat(json(request("GET","/imports/"+id,null)).path("returnReason").asText()).isEqualTo("请核对费用归属");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_audit_event WHERE action='IMPORT_RETURNED'",Long.class)).isEqualTo(1);
    }
    @Test void nonOwnerReviewerCanReturnVerifiedBatch() throws Exception {
        var batch=ready(List.of(expense("A","660201","1.10")));String id=batch.path("id").asText();
        loginSecond();jdbc.update("INSERT INTO fts_user_role SELECT id,'REVIEWER' FROM fts_user WHERE username='other'");
        var returned=request("POST","/imports/"+id+"/return",Map.of("reason","请补充归属说明"));
        assertThat(returned.statusCode()).isEqualTo(200);
        assertThat(json(returned).path("returnedBy").asText()).isNotEqualTo(owner.toString());
    }
    @Test void concurrentApplyAndReturnHaveOneWinnerAndConsistentEvidence() throws Exception {
        var batch=ready(List.of(expense("A","660201","1.10")));String id=batch.path("id").asText();
        jdbc.update("INSERT INTO fts_user_role VALUES (?,'REVIEWER')",owner);
        var barrier=new java.util.concurrent.CyclicBarrier(2);
        var applying=CompletableFuture.supplyAsync(()->{try{barrier.await();return apply(batch).statusCode();}catch(Exception error){throw new RuntimeException(error);}});
        var returning=CompletableFuture.supplyAsync(()->{try{barrier.await();return request("POST","/imports/"+id+"/return",Map.of("reason","需修订")).statusCode();}catch(Exception error){throw new RuntimeException(error);}});
        assertThat(List.of(applying.get(),returning.get())).containsExactlyInAnyOrder(200,409);
        boolean applied=applying.get()==200;
        assertThat(json(request("GET","/imports/"+id,null)).path("status").asText()).isEqualTo(applied?"APPLIED":"RETURNED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_data_partition WHERE active_version_id IS NOT NULL",Long.class)).isEqualTo(applied?1L:0L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_audit_event WHERE action='IMPORT_RETURNED'",Long.class)).isEqualTo(applied?0L:1L);
    }
    @Test void returningRequiresReviewerCurrentScopesAndNonblankReason() throws Exception {
        var batch=ready(List.of(expense("A","660201","1.10"),expense("B","660201","2.20")));String path="/imports/"+batch.path("id").asText()+"/return";
        assertThat(request("POST",path,Map.of("reason","核对")).statusCode()).isEqualTo(403);
        jdbc.update("INSERT INTO fts_user_role VALUES (?,'REVIEWER')",owner);
        for(String reason:List.of("", "  ", "x".repeat(1001)))assertThat(request("POST",path,Map.of("reason",reason)).statusCode()).isEqualTo(400);
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=? AND company_id='B'",owner);
        assertThat(request("POST",path,Map.of("reason","核对")).statusCode()).isEqualTo(403);
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);
        jdbc.update("DELETE FROM fts_user_module WHERE user_id=? AND module='expense'",owner);
        assertThat(request("POST",path,Map.of("reason","核对")).statusCode()).isEqualTo(403);
        assertThat(jdbc.queryForObject("SELECT status FROM fts_import_batch WHERE id=?",String.class,UUID.fromString(batch.path("id").asText()))).isEqualTo("READY");
    }
    @Test void appliedBatchCannotBeReturnedAndInvalidBatchCanBeReturned() throws Exception {
        var active=ready(List.of(expense("A","660201","1.10")));assertThat(apply(active).statusCode()).isEqualTo(200);
        jdbc.update("INSERT INTO fts_user_role VALUES (?,'REVIEWER')",owner);
        assertThat(request("POST","/imports/"+active.path("id").asText()+"/return",Map.of("reason","核对")).statusCode()).isEqualTo(409);
        var response=upload(workbook("expense-v1",List.of(expense("A","UNKNOWN","2.20"))),"expense-v1",UUID.randomUUID().toString());
        var invalid=awaitFinished(json(response).path("id").asText());assertThat(invalid.path("status").asText()).isEqualTo("INVALID");
        assertThat(request("POST","/imports/"+invalid.path("id").asText()+"/return",Map.of("reason","修正科目后重新提交")).statusCode()).isEqualTo(200);
        assertThat(json(request("GET","/imports/"+invalid.path("id").asText()+"/issues",null)).path("total").asInt()).isPositive();
    }
    @Test void invalidAccountBlocksWholeBatchAndFeedbackRetainsOriginalCells() throws Exception {
        byte[] source=workbook("expense-v1",List.of(expense("A","660201","1.10"),expense("A","UNKNOWN","2.20"),expense("A","660201","-0.05")));
        var uploaded=upload(source,"expense-v1",UUID.randomUUID().toString());
        assertThat(uploaded.statusCode()).as(new String(uploaded.body(),StandardCharsets.UTF_8)).isEqualTo(202);
        String id=json(uploaded).path("id").asText(); JsonNode batch=awaitFinished(id);
        assertThat(batch.path("status").asText()).isEqualTo("INVALID");
        assertThat(batch.path("totalRows").asInt()).isEqualTo(3);
        assertThat(batch.path("errorRows").asInt()).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_data_row r JOIN fts_data_partition p ON p.active_version_id=r.partition_version_id",Long.class)).isZero();
        var issues=json(request("GET","/imports/"+id+"/issues",null));
        assertThat(issues.path("items").toString()).contains("UNKNOWN_ACCOUNT","UNKNOWN");
        var feedback=request("GET","/imports/"+id+"/feedback",null);
        assertThat(feedback.statusCode()).isEqualTo(200);
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(feedback.body()))) {
            var data=book.getSheet("数据");
            assertThat(data.getRow(2).getCell(3).getStringCellValue()).isEqualTo("UNKNOWN");
            assertThat(data.getRow(2).getCell(3).getCellComment().getString().getString()).contains("UNKNOWN_ACCOUNT");
            int amount=index("expense-v1","amount");
            assertThat(data.getRow(1).getCell(amount).getStringCellValue()).isEqualTo("1.10");
            assertThat(data.getRow(2).getCell(amount).getStringCellValue()).isEqualTo("2.20");
            assertThat(data.getRow(3).getCell(amount).getStringCellValue()).isEqualTo("-0.05");
        }
        assertThat(request("GET","/imports/"+id+"/source",null).body()).isEqualTo(source);
    }
    @Test void replacementPreservesOldActiveUntilAtomicApplyAndRepeatApplyIsIdempotent() throws Exception {
        JsonNode first=ready(List.of(expense("A","660201","10.10"),expense("B","660201","20.20")));
        assertThat(apply(first).statusCode()).isEqualTo(200);
        List<UUID> originalVersions=jdbc.queryForList("SELECT active_version_id FROM fts_data_partition ORDER BY company_id",UUID.class);
        JsonNode replacement=ready(List.of(expense("A","660201","1.10"),expense("B","660201","2.20")));
        assertThat(jdbc.queryForList("SELECT active_version_id FROM fts_data_partition ORDER BY company_id",UUID.class)).isEqualTo(originalVersions);
        assertThat(apply(replacement).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT sum(r.amount) FROM fts_data_row r JOIN fts_data_partition p ON p.active_version_id=r.partition_version_id",java.math.BigDecimal.class)).isEqualByComparingTo("3.30");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_data_row",Long.class)).isEqualTo(4);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_partition_version",Long.class)).isEqualTo(4);
        assertThat(apply(replacement).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_partition_version",Long.class)).isEqualTo(4);
    }
    @Test void fullReplacementOnlyTouchesCompanyPeriodsPresentInFile() throws Exception {
        var priorMonth=expense("A","660201","3.30");priorMonth.put("period","2025-11");
        var first=ready(List.of(expense("A","660201","10.10"),expense("A","660201","4.40"),expense("B","660201","20.20"),priorMonth));
        assertThat(apply(first).statusCode()).isEqualTo(200);
        var retained=jdbc.queryForList("SELECT company_id,period,active_version_id,revision FROM fts_data_partition WHERE company_id='B' OR period='2025-11' ORDER BY company_id,period");
        var replacement=ready(List.of(expense("A","660201","1.10")));
        assertThat(apply(replacement).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForList("SELECT company_id,period,active_version_id,revision FROM fts_data_partition WHERE company_id='B' OR period='2025-11' ORDER BY company_id,period")).isEqualTo(retained);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_data_row r JOIN fts_data_partition p ON p.active_version_id=r.partition_version_id WHERE r.company_id='A' AND r.period='2025-12'",Long.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT sum(r.amount) FROM fts_data_row r JOIN fts_data_partition p ON p.active_version_id=r.partition_version_id",java.math.BigDecimal.class)).isEqualByComparingTo("24.60");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_data_row",Long.class)).isEqualTo(5);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_partition_version",Long.class)).isEqualTo(4);
    }
    @Test void invalidPartitionCannotReplaceAnyPreviouslyActivePartition() throws Exception {
        JsonNode first=ready(List.of(expense("A","660201","10.10"),expense("B","660201","20.20")));
        assertThat(apply(first).statusCode()).isEqualTo(200);
        var before=jdbc.queryForList("SELECT active_version_id FROM fts_data_partition ORDER BY company_id",UUID.class);
        var upload=upload(workbook("expense-v1",List.of(expense("A","660201","1.10"),expense("B","MISSING","2.20"))),"expense-v1",UUID.randomUUID().toString());
        JsonNode invalid=awaitFinished(json(upload).path("id").asText());assertThat(invalid.path("status").asText()).isEqualTo("INVALID");
        assertThat(apply(invalid).statusCode()).isEqualTo(409);
        assertThat(jdbc.queryForList("SELECT active_version_id FROM fts_data_partition ORDER BY company_id",UUID.class)).isEqualTo(before);
    }
    @Test void competingPreparedBatchesCannotApplyWithStaleRevisionToken() throws Exception {
        JsonNode first=ready(List.of(expense("A","660201","1.10"))),second=ready(List.of(expense("A","660201","2.20")));
        assertThat(apply(first).statusCode()).isEqualTo(200);
        var stale=apply(second);assertThat(stale.statusCode()).isEqualTo(409);assertThat(json(stale).path("code").asText()).isEqualTo("STALE_REVISION");
        assertThat(request("POST","/imports/"+second.path("id").asText()+"/apply",Map.of("expectedRevision","")).statusCode()).isEqualTo(409);
        assertThat(jdbc.queryForObject("SELECT sum(r.amount) FROM fts_data_row r JOIN fts_data_partition p ON p.active_version_id=r.partition_version_id",java.math.BigDecimal.class)).isEqualByComparingTo("1.10");
    }
    @Test void monthLockedAfterPreviewBlocksApply() throws Exception {
        JsonNode batch=ready(List.of(expense("A","660201","1.10")));
        jdbc.update("INSERT INTO fts_month_state(company_id,period,status) VALUES ('A','2025-12','LOCKED')");
        var blocked=apply(batch);assertThat(blocked.statusCode()).isEqualTo(409);assertThat(json(blocked).path("code").asText()).isEqualTo("MONTH_LOCKED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_data_row",Long.class)).isZero();
    }
    @Test void currentCompanyAndModuleGrantsProtectApplyAndEveryFileOrRowPath() throws Exception {
        JsonNode batch=ready(List.of(expense("A","660201","1.10"),expense("B","660201","2.20")));String id=batch.path("id").asText();
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=? AND company_id='B'",owner);
        assertThat(apply(batch).statusCode()).isEqualTo(403);
        for(String suffix:List.of("","/source","/feedback","/preview","/issues"))assertThat(request("GET","/imports/"+id+suffix,null).statusCode()).isEqualTo(403);
        jdbc.update("INSERT INTO fts_user_company VALUES (?,'B')",owner);jdbc.update("DELETE FROM fts_user_module WHERE user_id=? AND module='expense'",owner);
        assertThat(apply(batch).statusCode()).isEqualTo(403);assertThat(request("GET","/imports/"+id+"/source",null).statusCode()).isEqualTo(403);
    }
    @Test void idempotencyReplaysIdenticalRequestAndRejectsConflictingSource() throws Exception {
        byte[] source=workbook("expense-v1",List.of(expense("A","660201","1.10")));String key=UUID.randomUUID().toString();var first=upload(source,"expense-v1",key);assertThat(first.statusCode()).isEqualTo(202);
        var repeat=upload(source,"expense-v1",key);assertThat(repeat.statusCode()).isEqualTo(202);assertThat(json(repeat).path("id")).isEqualTo(json(first).path("id"));
        assertThat(upload(workbook("expense-v1",List.of(expense("A","660201","2.20"))),"expense-v1",key).statusCode()).isEqualTo(409);
        awaitFinished(json(first).path("id").asText());assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_job",Long.class)).isEqualTo(1);assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_import_row",Long.class)).isEqualTo(1);
    }
    @Test void appliedFiveLevelAccountChartProvidesExactReferenceForLaterFinancialImport() throws Exception {
        List<Map<String,String>> accounts=new ArrayList<>();for(String code:List.of("0100","010001","01000101","0100010101","010001010101"))accounts.add(Map.of("accountCode",code,"accountName","合成科目 "+code,"reportingCompanyId","A","referenceSetId","SYNTHETIC-CHART"));
        var uploaded=upload(workbook("account_chart-v1",accounts),"account_chart-v1",UUID.randomUUID().toString());assertThat(uploaded.statusCode()).isEqualTo(202);JsonNode chart=awaitFinished(json(uploaded).path("id").asText());assertThat(chart.path("status").asText()).isEqualTo("READY");assertThat(apply(chart).statusCode()).isEqualTo(200);
        JsonNode expense=ready(List.of(expense("A","0100","1.10"),expense("A","010001010101","2.20")));assertThat(apply(expense).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_master_record WHERE type='accounts' AND record_id LIKE '0100%'",Long.class)).isEqualTo(5);
    }
    @Test void approvedExactMappingNormalizesTargetAndRetainsSourceAndVersion() throws Exception {
        UUID mapping=mapping("M1","ALIAS","660201","accounts");
        JsonNode batch=ready(List.of(expense("A","ALIAS","1.10")));String id=batch.path("id").asText();var preview=json(request("GET","/imports/"+id+"/preview",null)).path("items").get(0);
        assertThat(preview.path("sourceValues").path("accountCode").asText()).isEqualTo("ALIAS");assertThat(preview.path("normalizedValues").path("accountCode").asText()).isEqualTo("660201");
        assertThat(jdbc.queryForObject("SELECT payload::text FROM fts_import_reference_snapshot WHERE batch_id=?",String.class,UUID.fromString(id))).contains(mapping.toString());
    }
    @Test void conflictingApprovedMappingsBlockWithoutChoosingOneTarget() throws Exception {
        jdbc.update("INSERT INTO fts_master_record(id,type,record_id,company_id,version,name,data,reason,created_by) VALUES (?,'accounts','660202','A',1,'合成另一科目','{}','synthetic',?)",UUID.randomUUID(),owner);
        mapping("M1","ALIAS","660201","accounts");mapping("M2","ALIAS","660202","accounts");var uploaded=upload(workbook("expense-v1",List.of(expense("A","ALIAS","1.10"))),"expense-v1",UUID.randomUUID().toString());JsonNode batch=awaitFinished(json(uploaded).path("id").asText());
        assertThat(batch.path("status").asText()).isEqualTo("INVALID");assertThat(json(request("GET","/imports/"+batch.path("id").asText()+"/issues",null)).path("items").toString()).contains("MAPPING_CONFLICT");
    }
    @Test void referenceSetReplacementRetiresRemovedImportedAccounts() throws Exception {
        List<Map<String,String>> initial=List.of(chart("0100"),chart("010001"));var first=upload(workbook("account_chart-v1",initial),"account_chart-v1",UUID.randomUUID().toString());assertThat(apply(awaitFinished(json(first).path("id").asText())).statusCode()).isEqualTo(200);
        var replacement=upload(workbook("account_chart-v1",List.of(chart("0100"))),"account_chart-v1",UUID.randomUUID().toString());assertThat(apply(awaitFinished(json(replacement).path("id").asText())).statusCode()).isEqualTo(200);
        var removed=upload(workbook("expense-v1",List.of(expense("A","010001","1.10"))),"expense-v1",UUID.randomUUID().toString());assertThat(awaitFinished(json(removed).path("id").asText()).path("status").asText()).isEqualTo("INVALID");
        assertThat(jdbc.queryForObject("SELECT data->>'active' FROM fts_master_record WHERE record_id='010001' ORDER BY version DESC LIMIT 1",String.class)).isEqualTo("false");
    }
    @Test void duplicateReferenceCodeWithDifferentNamesCannotActivate() throws Exception {
        var alternate=new LinkedHashMap<>(chart("0100"));alternate.put("accountName","矛盾的合成名称");var uploaded=upload(workbook("account_chart-v1",List.of(chart("0100"),alternate)),"account_chart-v1",UUID.randomUUID().toString());var batch=awaitFinished(json(uploaded).path("id").asText());
        assertThat(batch.path("status").asText()).isEqualTo("INVALID");assertThat(json(request("GET","/imports/"+batch.path("id").asText()+"/issues",null)).path("items").toString()).contains("DUPLICATE_REFERENCE");
    }
    @Test void legacyEvidenceWithoutTrustFlagBlocksWholeFilesEvenForUploader() throws Exception {
        byte[] source=workbook("expense-v1",List.of(expense("A","660201","1.10")));
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(source));var output=new ByteArrayOutputStream()){var evidence=book.createSheet("_fts_evidence");evidence.createRow(0).createCell(0).setCellValue("SYNTHETIC-WIDER-SCOPE");book.setSheetHidden(book.getSheetIndex(evidence),true);book.write(output);source=output.toByteArray();}
        var uploaded=upload(source,"expense-v1",UUID.randomUUID().toString());String id=json(uploaded).path("id").asText();var batch=awaitFinished(id);assertClosedFileScope(batch,source);loginSecond();
        assertThat(request("GET","/imports/"+id+"/source",null).statusCode()).isEqualTo(403);assertThat(request("GET","/imports/"+id+"/feedback",null).statusCode()).isEqualTo(403);
    }
    @Test void oversizedTypedDimensionIsRowErrorBeforeApply() throws Exception {
        var value=expense("A","660201","1.10");value.put("ledger","L".repeat(101));var uploaded=upload(workbook("expense-v1",List.of(value)),"expense-v1",UUID.randomUUID().toString());var batch=awaitFinished(json(uploaded).path("id").asText());
        assertThat(batch.path("status").asText()).isEqualTo("INVALID");assertThat(json(request("GET","/imports/"+batch.path("id").asText()+"/issues",null)).path("items").toString()).contains("VALUE_TOO_LONG");
    }
    @Test void explicitUploadCompanyCannotContradictSourceCompany() throws Exception {
        var uploaded=upload(workbook("expense-v1",List.of(expense("B","660201","1.10"))),"expense-v1",UUID.randomUUID().toString(),Map.of("companyId","A"));var batch=awaitFinished(json(uploaded).path("id").asText());
        assertThat(batch.path("status").asText()).isEqualTo("INVALID");var preview=json(request("GET","/imports/"+batch.path("id").asText()+"/preview",null)).path("items").get(0);assertThat(preview.path("sourceValues").path("companyId").asText()).isEqualTo("B");assertThat(preview.path("normalizedValues").path("companyId").asText()).isEqualTo("B");
    }
    @Test void formulasUseStoredCacheWithoutEvaluationAndMissingCacheBlocks() throws Exception {
        byte[] source=mutate(workbook("expense-v1",List.of(expense("A","660201","1.10"))),book->{
            var cell=book.getSheet("数据").getRow(1).getCell(index("expense-v1","amount"));cell.setCellValue(0d);cell.setCellFormula("1+999");cell.getCTCell().setV("3");
        });
        JsonNode batch=finished(source,"expense-v1");assertThat(batch.path("status").asText()).isEqualTo("READY");
        String raw=jdbc.queryForObject("SELECT raw_values::text FROM fts_import_row WHERE batch_id=?",String.class,UUID.fromString(batch.path("id").asText()));
        assertThat(raw).contains("=1+999","\"cachedValue\": \"3\"");
        assertThat(apply(batch).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT amount FROM fts_data_row",java.math.BigDecimal.class)).isEqualByComparingTo("3");
        byte[] missing=mutate(source,book->book.getSheet("数据").getRow(1).getCell(index("expense-v1","amount")).getCTCell().unsetV());
        assertIssue(finished(missing,"expense-v1"),"FORMULA_CACHE_MISSING");
    }
    @Test void additionalFormulaWithoutCacheIsNotSilentlyDiscarded() throws Exception {
        byte[] source=mutate(workbook("expense-v1",List.of(expense("A","660201","1.10"))),book->{
            var cell=book.getSheet("数据").getRow(1).createCell(catalog.template("expense-v1").fields().size());cell.setCellFormula("1+999");if(cell.getCTCell().isSetV())cell.getCTCell().unsetV();
        });
        assertIssue(finished(source,"expense-v1"),"UNMAPPED_COLUMN");
    }
    @Test void metadataMustUseUniqueKeysInFirstTwoColumns() throws Exception {
        byte[] base=workbook("expense-v1",List.of(expense("A","660201","1.10")));
        byte[] duplicate=mutate(base,book->{var row=book.getSheet("_fts_metadata").createRow(2);row.createCell(0).setCellValue("templateId");row.createCell(1).setCellValue("expense-v1");});
        assertIssue(finished(duplicate,"expense-v1"),"TEMPLATE_METADATA");
        byte[] shifted=mutate(base,book->{var row=book.getSheet("_fts_metadata").getRow(0);row.removeCell(row.getCell(0));row.getCell(1).setCellValue("templateId");row.createCell(2).setCellValue("expense-v1");});
        assertIssue(finished(shifted,"expense-v1"),"TEMPLATE_METADATA");
    }
    @Test void decimalBoundsRejectRatherThanRoundAndRetainOriginalText() throws Exception {
        JsonNode valid=ready(List.of(expense("A","660201","99999999999999999999.123456789012345678"),expense("A","660201","1E+37")));
        assertThat(apply(valid).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT amount FROM fts_data_row WHERE row_number=2",java.math.BigDecimal.class)).isEqualByComparingTo("99999999999999999999.123456789012345678");
        for(String value:List.of("999999999999999999999999999999999999999","0.1234567890123456789","1E+2147483647")) {
            JsonNode invalid=finished(workbook("expense-v1",List.of(expense("A","660201",value))),"expense-v1");assertIssue(invalid,"DECIMAL_LIMIT");
            assertThat(json(request("GET","/imports/"+invalid.path("id").asText()+"/preview",null)).path("items").get(0).path("sourceValues").path("amount").asText()).isEqualTo(value);
        }
    }
    @Test void perMetricCurrenciesDoNotInheritAndSourceConstantsRejectConflict() throws Exception {
        counterparty();var values=new LinkedHashMap<String,String>(Map.of("companyId","A","ledger","L","investeeId","I","period","2025-12","periodGroup","1","unit","元","cash","0","netAssets","0"));
        JsonNode missing=finished(workbook("investee_financial-v1",List.of(values)),"investee_financial-v1");assertIssue(missing,"REQUIRED_FIELD");
        values.put("netAssetsCurrency","USD");JsonNode valid=finished(workbook("investee_financial-v1",List.of(values)),"investee_financial-v1");assertThat(valid.path("status").asText()).isEqualTo("READY");
        JsonNode normalized=json(request("GET","/imports/"+valid.path("id").asText()+"/preview",null)).path("items").get(0).path("normalizedValues");assertThat(normalized.path("cashCurrency").asText()).isEqualTo("CNY");assertThat(normalized.path("netAssetsCurrency").asText()).isEqualTo("USD");
        values.put("cashCurrency","USD");assertIssue(finished(workbook("investee_financial-v1",List.of(values)),"investee_financial-v1"),"SOURCE_CONSTANT_CONFLICT");
    }
    @Test void emptyDataAndWrongHeadersBlockWholeBatch() throws Exception {
        assertIssue(finished(workbook("expense-v1",List.of()),"expense-v1"),"EMPTY_DATA");
        byte[] wrong=mutate(workbook("expense-v1",List.of(expense("A","660201","1.10"))),book->book.getSheet("数据").getRow(0).getCell(0).setCellValue("wrongHeader"));
        assertIssue(finished(wrong,"expense-v1"),"HEADER_MISMATCH");
    }
    @Test void unknownCompanyCannotBypassKnownUnauthorizedCompanyOnAnyReadPath() throws Exception {
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=? AND company_id='B'",owner);
        var response=upload(workbook("expense-v1",List.of(expense("UNKNOWN","660201","1.10"),expense("B","660201","2.20"))),"expense-v1",UUID.randomUUID().toString());assertThat(response.statusCode()).isEqualTo(202);String id=json(response).path("id").asText();
        long end=System.nanoTime()+Duration.ofSeconds(20).toNanos();while(System.nanoTime()<end&&!List.of("INVALID","FAILED").contains(jdbc.queryForObject("SELECT status FROM fts_import_batch WHERE id=?",String.class,UUID.fromString(id))))Thread.sleep(50);
        assertThat(jdbc.queryForObject("SELECT status FROM fts_import_batch WHERE id=?",String.class,UUID.fromString(id))).isEqualTo("INVALID");
        for(String suffix:List.of("","/source","/feedback","/preview","/issues"))assertThat(request("GET","/imports/"+id+suffix,null).statusCode()).isEqualTo(403);
        assertThat(json(request("GET","/imports",null)).path("total").asInt()).isZero();
    }
    @Test void concurrentAppliesSwitchExactlyOnePreparedVersion() throws Exception {
        JsonNode first=ready(List.of(expense("A","660201","1.10"))),second=ready(List.of(expense("A","660201","2.20")));
        var a=CompletableFuture.supplyAsync(()->uncheckedApply(first));var b=CompletableFuture.supplyAsync(()->uncheckedApply(second));
        assertThat(List.of(a.join().statusCode(),b.join().statusCode())).containsExactlyInAnyOrder(200,409);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_partition_version",Long.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT revision FROM fts_data_partition",Long.class)).isEqualTo(1);
    }
    @Test void snapshotCannotChangeLaterLockedMonth() throws Exception {
        counterparty();var values=Map.of("companyId","A","ledger","L","asOfDate","2025-11-30","currency","CNY","unit","元","investeeId","I","carryingValue","12.30");
        JsonNode batch=finished(workbook("investment_position-v1",List.of(values)),"investment_position-v1");assertThat(batch.path("status").asText()).isEqualTo("READY");jdbc.update("INSERT INTO fts_month_state(company_id,period,status) VALUES ('A','2025-12','LOCKED')");
        var response=apply(batch);assertThat(response.statusCode()).isEqualTo(409);assertThat(json(response).path("code").asText()).isEqualTo("MONTH_LOCKED");assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_data_row",Long.class)).isZero();
    }
    @Test void templateDownloadAndIssueNavigationRespectCurrentScopeAndFilters() throws Exception {
        assertThat(json(request("GET","/templates",null)).toString()).contains("expense-v1");var template=request("GET","/templates/expense-v1/download",null);assertThat(template.statusCode()).isEqualTo(200);
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(template.body()))){assertThat(book.getSheet("数据").getRow(0).getCell(0).getStringCellValue()).isEqualTo(catalog.template("expense-v1").fields().get(0).path("key").asText());assertThat(book.isSheetHidden(book.getSheetIndex("_fts_metadata"))).isTrue();}
        JsonNode batch=finished(workbook("expense-v1",List.of(expense("A","MISSING","1.10"),expense("A","660201","2.20"))),"expense-v1");String id=batch.path("id").asText();
        JsonNode issue=json(request("GET","/imports/"+id+"/issues?row=2&code=UNKNOWN_ACCOUNT",null));assertThat(issue.path("total").asInt()).isEqualTo(1);assertThat(issue.path("items").get(0).path("row").asInt()).isEqualTo(2);
        assertThat(json(request("GET","/imports/"+id+"/preview?row=3",null)).path("items").get(0).path("sourceValues").path("amount").asText()).isEqualTo("2.20");
        assertThat(json(request("GET","/imports?status=INVALID&companyId=A&period=2025-12",null)).path("total").asInt()).isEqualTo(1);
        jdbc.update("DELETE FROM fts_user_module WHERE user_id=? AND module='expense'",owner);assertThat(request("GET","/templates/expense-v1/download",null).statusCode()).isEqualTo(403);
    }
    @Test void feedbackAnnotationsAndSummaryRetainCoordinatesAcrossPagingBoundaries() throws Exception {
        List<Map<String,String>> data=new ArrayList<>();for(int i=0;i<501;i++){var row=expense("A","UNKNOWN-"+i,"1.10");data.add(row);}
        JsonNode batch=finished(workbook("expense-v1",data),"expense-v1");assertThat(batch.path("status").asText()).isEqualTo("INVALID");
        var response=request("GET","/imports/"+batch.path("id").asText()+"/feedback",null);assertThat(response.statusCode()).isEqualTo(200);
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(response.body()))){var sheet=book.getSheet("数据");for(int sourceRow:List.of(2,250,251,252,500,501,502)){var cell=sheet.getRow(sourceRow-1).getCell(index("expense-v1","accountCode"));assertThat(cell.getStringCellValue()).isEqualTo("UNKNOWN-"+(sourceRow-2));assertThat(cell.getCellComment().getString().getString()).contains("UNKNOWN_ACCOUNT");}assertThat(book.getSheet("FTS校验问题").getLastRowNum()).isEqualTo(199);assertThat(book.getSheet("FTS校验问题_2").getLastRowNum()).isEqualTo(199);assertThat(book.getSheet("FTS校验问题_3").getLastRowNum()).isEqualTo(103);assertThat(book.getSheet("FTS校验问题_3").getRow(103).getCell(1).getStringCellValue()).isEqualTo("502");}
    }
    @Test void editedInstructionsCannotDeclareAuxiliaryCompanyEvidenceVerified() throws Exception {
        byte[] source=mutate(workbook("expense-v1",List.of(expense("A","660201","1.10"))),book->{var sheet=book.createSheet("说明");sheet.createRow(0).createCell(0).setCellValue("companyId/privateAmount");sheet.createRow(1).createCell(0).setCellValue("B/SYNTHETIC-B-17.19");});
        assertUnverifiedAuxiliary(source);
    }
    @Test void editedExamplesCannotDeclareAuxiliaryCompanyEvidenceVerified() throws Exception {
        byte[] source=mutate(workbook("expense-v1",List.of(expense("A","660201","1.10"))),book->{var sheet=book.createSheet("示例");sheet.createRow(0).createCell(0).setCellValue("B/SYNTHETIC-B-17.19");});
        assertUnverifiedAuxiliary(source);
    }
    @Test void unknownMetadataAndExtraMetadataCellsCannotLeakWholeFile() throws Exception {
        byte[] source=mutate(workbook("expense-v1",List.of(expense("A","660201","1.10"))),book->{var row=book.getSheet("_fts_metadata").createRow(2);row.createCell(0).setCellValue("privateAmount");row.createCell(1).setCellValue("B/SYNTHETIC-B-17.19");});
        assertUnverifiedAuxiliary(source);
    }
    @Test void extraMetadataCellCannotLeakWholeFileEvenWhenMetadataErrorAlreadyBlocksApply() throws Exception {
        byte[] source=mutate(workbook("expense-v1",List.of(expense("A","660201","1.10"))),book->book.getSheet("_fts_metadata").getRow(0).createCell(2).setCellValue("B/SYNTHETIC-B-17.19"));
        JsonNode batch=finished(source,"expense-v1");assertThat(batch.path("status").asText()).isEqualTo("INVALID");assertClosedFileScope(batch,source);
    }
    @Test void unchangedDownloadedTemplateHelpersRemainShareableWithinDataCompanyScope() throws Exception {
        var download=request("GET","/templates/expense-v1/download",null);assertThat(download.statusCode()).isEqualTo(200);
        byte[] source=mutate(download.body(),book->{var row=book.getSheet("数据").createRow(1);var values=expense("A","660201","1.10");int column=0;for(var field:catalog.template("expense-v1").fields()){String value=values.get(field.path("key").asText());if(value!=null)row.createCell(column).setCellValue(value);column++;}});
        JsonNode batch=finished(source,"expense-v1");assertThat(batch.path("status").asText()).isEqualTo("READY");assertThat(batch.path("canDownloadSource").asBoolean()).isTrue();assertThat(batch.path("canDownloadFeedback").asBoolean()).isTrue();assertThat(batch.path("downloadBlockingReason").isNull()).isTrue();loginSecond();jdbc.update("DELETE FROM fts_user_company WHERE user_id=(SELECT id FROM fts_user WHERE username='other') AND company_id='B'");String id=batch.path("id").asText();assertThat(request("GET","/imports/"+id+"/source",null).statusCode()).isEqualTo(200);assertThat(request("GET","/imports/"+id+"/feedback",null).statusCode()).isEqualTo(200);
    }
    @Test void helperCommentsAreUnverifiedEvidenceEvenWhenVisibleTemplateCellsAreUnchanged() throws Exception {
        var download=request("GET","/templates/expense-v1/download",null);byte[] source=mutate(download.body(),book->{var row=book.getSheet("数据").createRow(1);var values=expense("A","660201","1.10");int column=0;for(var field:catalog.template("expense-v1").fields()){String value=values.get(field.path("key").asText());if(value!=null)row.createCell(column).setCellValue(value);column++;}var sheet=book.getSheet("说明");var comment=sheet.createDrawingPatriarch().createCellComment(book.getCreationHelper().createClientAnchor());comment.setString(book.getCreationHelper().createRichTextString("B/SYNTHETIC-B-17.19"));sheet.getRow(0).getCell(0).setCellComment(comment);});
        assertUnverifiedAuxiliary(source);
    }
    @Test void chartParentCannotBeBorrowedFromAnotherCompanyAndNoPartitionIsReplaced() throws Exception {
        JsonNode original=finished(workbook("account_chart-v1",List.of(chartAt("A","SET-A","0100"),chartAt("B","SET-B","0100"))),"account_chart-v1");assertThat(apply(original).statusCode()).isEqualTo(200);var before=jdbc.queryForList("SELECT active_version_id FROM fts_data_partition ORDER BY company_id",UUID.class);
        JsonNode invalid=finished(workbook("account_chart-v1",List.of(chartAt("A","SET-A","0100"),chartAt("B","SET-B","010001"))),"account_chart-v1");assertIssue(invalid,"MISSING_ACCOUNT_PARENT");assertThat(apply(invalid).statusCode()).isEqualTo(409);assertThat(jdbc.queryForList("SELECT active_version_id FROM fts_data_partition ORDER BY company_id",UUID.class)).isEqualTo(before);assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_master_record WHERE company_id='B' AND record_id='010001'",Long.class)).isZero();
    }
    @Test void chartParentCannotBeBorrowedFromAnotherReferenceSet() throws Exception {
        JsonNode invalid=finished(workbook("account_chart-v1",List.of(chartAt("A","SET-1","0100"),chartAt("A","SET-2","010001"))),"account_chart-v1");assertIssue(invalid,"MISSING_ACCOUNT_PARENT");assertThat(apply(invalid).statusCode()).isEqualTo(409);assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_partition_version",Long.class)).isZero();
    }
    @Test void fiveLevelChartsForMultipleCompaniesAndExplicitContextKeepTheirOwnParents() throws Exception {
        List<Map<String,String>> data=new ArrayList<>();for(String company:List.of("A","B"))for(String code:List.of("0100","010001","01000101","0100010101","010001010101"))data.add(chartAt(company,"SET-"+company,code));
        JsonNode valid=finished(workbook("account_chart-v1",data),"account_chart-v1");assertThat(valid.path("status").asText()).isEqualTo("READY");assertThat(apply(valid).statusCode()).isEqualTo(200);assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_master_record WHERE record_id='010001010101' AND data->>'parentId'='0100010101'",Long.class)).isEqualTo(2);
        var parent=new LinkedHashMap<>(chartAt("A","EXPLICIT","0200"));var child=new LinkedHashMap<>(chartAt("A","EXPLICIT","020001"));parent.remove("reportingCompanyId");child.remove("reportingCompanyId");var upload=upload(workbook("account_chart-v1",List.of(parent,child)),"account_chart-v1",UUID.randomUUID().toString(),Map.of("companyId","A"));JsonNode explicit=awaitFinished(json(upload).path("id").asText());assertThat(explicit.path("status").asText()).isEqualTo("READY");assertThat(apply(explicit).statusCode()).isEqualTo(200);
    }
    @Test void extraHeaderFormulaWithoutCacheBlocksFixedTemplateStructure() throws Exception {
        byte[] source=mutate(workbook("expense-v1",List.of(expense("A","660201","1.10"))),book->{var cell=book.getSheet("数据").getRow(0).createCell(catalog.template("expense-v1").fields().size());cell.setCellFormula("123+456");if(cell.getCTCell().isSetV())cell.getCTCell().unsetV();});
        JsonNode batch=finished(source,"expense-v1");assertIssue(batch,"HEADER_MISMATCH");assertThat(Files.readAllBytes(storage.load(jdbc.queryForObject("SELECT source_path FROM fts_import_batch WHERE id=?",String.class,UUID.fromString(batch.path("id").asText()))))).isEqualTo(source);
    }
    @Test void duplicatedAndMispositionedHeaderCoordinatesAreRejected() throws Exception {
        byte[] base=workbook("expense-v1",List.of(expense("A","660201","1.10")));
        byte[] duplicate=mutateXml(base,"xl/worksheets/sheet1.xml",xml->{var match=java.util.regex.Pattern.compile("<c\\b[^>]*\\br=\"A1\"[^>]*>.*?</c>").matcher(xml);assertThat(match.find()).isTrue();return xml.replaceFirst("</row>",java.util.regex.Matcher.quoteReplacement(match.group()+"</row>"));});assertIssue(finished(duplicate,"expense-v1"),"HEADER_MISMATCH");
        byte[] wrongRow=mutateXml(base,"xl/worksheets/sheet1.xml",xml->xml.replaceFirst("r=\"A1\"","r=\"A2\""));assertIssue(finished(wrongRow,"expense-v1"),"HEADER_MISMATCH");
    }
    @Test void fixedLegacyNormalizationInstructionsDoNotCertifyTheEmbeddedEvidenceScope() throws Exception {
        byte[] source=mutate(workbook("expense-v1",List.of(expense("A","660201","1.10"))),book->{var notes=book.createSheet("说明");int row=0;notes.createRow(row++).createCell(0).setCellValue(catalog.template("expense-v1").manifest().path("name").asText()+" v1");for(var note:catalog.template("expense-v1").manifest().path("instructions"))notes.createRow(row++).createCell(0).setCellValue(note.asText());for(String note:List.of("这是待校验的迁移候选数据；更正后仍需服务端验证及显式应用。","原始来源链接为未验证元数据，需原件哈希核验后才能称为已验证溯源。","超长文本的数据单元格留空并附批注，完整内容保留在来源证据中；此类问题必须更正。"))notes.createRow(row++).createCell(0).setCellValue(note);var metadata=book.getSheet("_fts_metadata");int mr=2;for(var entry:Map.of("sourceSha256","a".repeat(64),"normalizationRuleVersion","legacy-v1","lineageTrust","UNVERIFIED_IMPORT_METADATA","migrationStatus","PROVISIONAL").entrySet()){var r=metadata.createRow(mr++);r.createCell(0).setCellValue(entry.getKey());r.createCell(1).setCellValue(entry.getValue());}var evidence=book.createSheet("_fts_evidence");evidence.createRow(0).createCell(0).setCellValue("B/SYNTHETIC-B-17.19");});
        JsonNode batch=finished(source,"expense-v1");assertThat(batch.path("status").asText()).isEqualTo("READY");assertClosedFileScope(batch,source);assertThat(request("GET","/imports/"+batch.path("id").asText()+"/issues",null).statusCode()).isEqualTo(200);
    }
    @Test void olderPreparedValidationCannotActivateAfterScopePolicyUpgrade() throws Exception {
        JsonNode batch=ready(List.of(expense("A","660201","1.10")));UUID id=UUID.fromString(batch.path("id").asText());jdbc.update("UPDATE fts_import_batch SET validation_context=validation_context-'scopePolicyVersion' WHERE id=?",id);
        assertThat(request("GET","/imports/"+id+"/source",null).statusCode()).isEqualTo(403);var response=apply(batch);assertThat(response.statusCode()).isEqualTo(409);assertThat(json(response).path("code").asText()).isEqualTo("REVALIDATION_REQUIRED");assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_partition_version",Long.class)).isZero();assertThat(json(request("GET","/imports/"+id,null)).path("canApply").asBoolean()).isFalse();
    }
    void assertUnverifiedAuxiliary(byte[] source) throws Exception {JsonNode batch=finished(source,"expense-v1");assertIssue(batch,"SOURCE_SCOPE_UNVERIFIED");assertClosedFileScope(batch,source);loginSecond();jdbc.update("DELETE FROM fts_user_company WHERE user_id=(SELECT id FROM fts_user WHERE username='other') AND company_id='B'");for(String suffix:List.of("/source","/feedback"))assertThat(request("GET","/imports/"+batch.path("id").asText()+suffix,null).statusCode()).isEqualTo(403);}
    void assertClosedFileScope(JsonNode batch,byte[] source) throws Exception {String id=batch.path("id").asText();assertThat(jdbc.queryForObject("SELECT validation_context->>'sourceScopeVerified' FROM fts_import_batch WHERE id=?",String.class,UUID.fromString(id))).isEqualTo("false");assertThat(batch.path("canDownloadSource").asBoolean()).isFalse();assertThat(batch.path("canDownloadFeedback").asBoolean()).isFalse();assertThat(batch.path("downloadBlockingReason").asText()).contains("固定模板");for(String suffix:List.of("/source","/feedback")){var response=request("GET","/imports/"+id+suffix,null);assertThat(response.statusCode()).isEqualTo(403);assertThat(json(response).path("detail").asText()).contains("固定模板");}assertThat(Files.readAllBytes(storage.load(jdbc.queryForObject("SELECT source_path FROM fts_import_batch WHERE id=?",String.class,UUID.fromString(id))))).isEqualTo(source);}
    Map<String,String> chartAt(String company,String referenceSet,String code){return Map.of("accountCode",code,"accountName","合成科目 "+code,"reportingCompanyId",company,"referenceSetId",referenceSet);}
    void counterparty(){jdbc.update("INSERT INTO fts_master_record(id,type,record_id,company_id,version,name,data,reason,created_by) VALUES (?,'counterparties','I','A',1,'合成被投企业','{}','synthetic',?)",UUID.randomUUID(),owner);}
    HttpResponse<byte[]> uncheckedApply(JsonNode batch){try{return apply(batch);}catch(Exception error){throw new IllegalStateException(error);}}
    JsonNode finished(byte[] bytes,String template) throws Exception {var uploaded=upload(bytes,template,UUID.randomUUID().toString());assertThat(uploaded.statusCode()).as(new String(uploaded.body(),StandardCharsets.UTF_8)).isEqualTo(202);return awaitFinished(json(uploaded).path("id").asText());}
    void assertIssue(JsonNode batch,String code) throws Exception {assertThat(batch.path("status").asText()).as(batch.toString()).isEqualTo("INVALID");assertThat(json(request("GET","/imports/"+batch.path("id").asText()+"/issues",null)).path("items").toString()).contains(code);}
    byte[] mutate(byte[] source,java.util.function.Consumer<XSSFWorkbook> change) throws Exception {try(var book=new XSSFWorkbook(new ByteArrayInputStream(source));var out=new ByteArrayOutputStream()){change.accept(book);book.write(out);return out.toByteArray();}}
    byte[] mutateXml(byte[] source,String name,java.util.function.UnaryOperator<String> change) throws Exception {try(var input=new java.util.zip.ZipInputStream(new ByteArrayInputStream(source));var bytes=new ByteArrayOutputStream();var output=new java.util.zip.ZipOutputStream(bytes)){java.util.zip.ZipEntry entry;while((entry=input.getNextEntry())!=null){byte[] content=input.readAllBytes();output.putNextEntry(new java.util.zip.ZipEntry(entry.getName()));output.write(entry.getName().equals(name)?change.apply(new String(content,StandardCharsets.UTF_8)).getBytes(StandardCharsets.UTF_8):content);output.closeEntry();}output.finish();return bytes.toByteArray();}}
    Map<String,String> chart(String code){return Map.of("accountCode",code,"accountName","合成科目 "+code,"reportingCompanyId","A","referenceSetId","SYNTHETIC-CHART");}
    UUID mapping(String record,String source,String target,String type) throws Exception {UUID id=UUID.randomUUID();jdbc.update("INSERT INTO fts_master_record(id,type,record_id,company_id,version,name,data,reason,created_by) VALUES (?,'mappings',?,'A',1,'合成映射',?::jsonb,'synthetic approved mapping',?)",id,record,mapper.writeValueAsString(Map.of("field","accountCode","sourceValue",source,"targetId",target,"targetType",type,"status","ACTIVE")),owner);return id;}
    void loginSecond() throws Exception {UUID other=UUID.randomUUID();jdbc.update("INSERT INTO fts_user(id,username,display_name,password_hash) VALUES (?,'other','合成另一用户',?)",other,new BCryptPasswordEncoder(4).encode("Synthetic-other-2026!"));jdbc.update("INSERT INTO fts_user_role VALUES (?,'VIEWER')",other);jdbc.update("INSERT INTO fts_user_company VALUES (?,'A'),(?,'B')",other,other);jdbc.update("INSERT INTO fts_user_module VALUES (?,'imports'),(?,'expense')",other,other);client=HttpClient.newBuilder().cookieHandler(new CookieManager(null,CookiePolicy.ACCEPT_ALL)).build();csrf=json(request("GET","/auth/csrf",null)).path("token").asText();assertThat(request("POST","/auth/login",Map.of("username","other","password","Synthetic-other-2026!")).statusCode()).isEqualTo(200);csrf=json(request("GET","/auth/csrf",null)).path("token").asText();}
    JsonNode ready(List<Map<String,String>> data) throws Exception {var response=upload(workbook("expense-v1",data),"expense-v1",UUID.randomUUID().toString());assertThat(response.statusCode()).as(new String(response.body(),StandardCharsets.UTF_8)).isEqualTo(202);JsonNode batch=awaitFinished(json(response).path("id").asText());assertThat(batch.path("status").asText()).as(batch.toString()).isEqualTo("READY");return batch;}
    HttpResponse<byte[]> apply(JsonNode batch) throws Exception {return request("POST","/imports/"+batch.path("id").asText()+"/apply",Map.of("expectedRevision",batch.path("expectedRevision").asText(),"overwriteConfirmed",true));}
    Map<String,String> expense(String company,String account,String amount) {
        return new LinkedHashMap<>(Map.of("companyId",company,"ledger","L","period","2025-12","accountCode",account,"currency","CNY","amountCurrency","CNY","unit","元","amount",amount));
    }
    int index(String template,String field) { List<String> keys=new ArrayList<>();catalog.template(template).fields().forEach(f->keys.add(f.path("key").asText()));return keys.indexOf(field); }
    byte[] workbook(String template,List<Map<String,String>> rows) throws Exception {
        try(var book=new XSSFWorkbook();var output=new ByteArrayOutputStream()) {
            var data=book.createSheet("数据");var header=data.createRow(0);int col=0;
            for(var field:catalog.template(template).fields()) header.createCell(col++).setCellValue(field.path("key").asText());
            for(int i=0;i<rows.size();i++) {var row=data.createRow(i+1);int c=0;for(var field:catalog.template(template).fields()) {String value=rows.get(i).get(field.path("key").asText());if(value!=null) row.createCell(c).setCellValue(value);c++;}}
            var metadata=book.createSheet("_fts_metadata");metadata.createRow(0).createCell(0).setCellValue("templateId");metadata.getRow(0).createCell(1).setCellValue(template);
            metadata.createRow(1).createCell(0).setCellValue("templateVersion");metadata.getRow(1).createCell(1).setCellValue("1");
            book.setSheetHidden(1,true);book.write(output);return output.toByteArray();
        }
    }
    HttpResponse<byte[]> upload(byte[] source,String template,String key) throws Exception {
        return upload(source,template,key,Map.of());
    }
    HttpResponse<byte[]> upload(byte[] source,String template,String key,Map<String,String> extra) throws Exception {
        String boundary="fts-"+UUID.randomUUID();var output=new ByteArrayOutputStream();
        Map<String,String> parameters=new LinkedHashMap<>(extra);parameters.put("templateId",template);parameters.put("templateVersion","1");for(var pair:parameters.entrySet()) output.write(("--"+boundary+"\r\nContent-Disposition: form-data; name=\""+pair.getKey()+"\"\r\n\r\n"+pair.getValue()+"\r\n").getBytes(StandardCharsets.UTF_8));
        output.write(("--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\"synthetic.xlsx\"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n").getBytes(StandardCharsets.UTF_8));output.write(source);output.write(("\r\n--"+boundary+"--\r\n").getBytes(StandardCharsets.UTF_8));
        return client.send(HttpRequest.newBuilder(uri("/imports")).header("X-CSRF-TOKEN",csrf).header("Idempotency-Key",key).header("Content-Type","multipart/form-data; boundary="+boundary).POST(HttpRequest.BodyPublishers.ofByteArray(output.toByteArray())).build(),HttpResponse.BodyHandlers.ofByteArray());
    }
    JsonNode awaitFinished(String id) throws Exception {
        long end=System.nanoTime()+Duration.ofSeconds(20).toNanos();JsonNode batch=null;
        while(System.nanoTime()<end) {var response=request("GET","/imports/"+id,null);assertThat(response.statusCode()).as(new String(response.body(),StandardCharsets.UTF_8)).isEqualTo(200);batch=json(response);if(List.of("READY","INVALID","FAILED","APPLIED").contains(batch.path("status").asText())) return batch;Thread.sleep(50);}
        throw new AssertionError("Import did not finish: "+batch);
    }
    URI uri(String path) {return URI.create("http://127.0.0.1:"+port+"/api"+path);}
    HttpResponse<byte[]> request(String method,String path,Object body) throws Exception {
        var request=HttpRequest.newBuilder(uri(path)).timeout(Duration.ofSeconds(30)).header("Content-Type","application/json");if(csrf!=null)request.header("X-CSRF-TOKEN",csrf);
        return client.send(request.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofByteArray(mapper.writeValueAsBytes(body))).build(),HttpResponse.BodyHandlers.ofByteArray());
    }
    JsonNode json(HttpResponse<byte[]> response) throws Exception {return mapper.readTree(response.body());}
}
