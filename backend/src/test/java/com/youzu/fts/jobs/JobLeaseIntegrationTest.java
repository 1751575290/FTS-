package com.youzu.fts.jobs;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.imports.ImportJobHandler;
import com.youzu.fts.imports.ImportRows;
import com.youzu.fts.imports.ImportValidation;
import com.youzu.fts.imports.WorkbookRows;
import com.youzu.fts.storage.SourceStorage;
import com.youzu.fts.auth.AccountService;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.datasets.DatasetCatalog;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.NONE,properties={"fts.bootstrap.enabled=false","fts.worker.enabled=false"})
class JobLeaseIntegrationTest {
    @DynamicPropertySource static void database(DynamicPropertyRegistry registry) throws Exception {String url=System.getenv().getOrDefault("FTS_TEST_DB_URL","jdbc:postgresql://127.0.0.1:55432/fts_test");registry.add("spring.datasource.url",()->url+(url.contains("?")?"&":"?")+"currentSchema=fts_job_test");registry.add("spring.datasource.username",()->System.getenv().getOrDefault("FTS_TEST_DB_USER","fts"));registry.add("spring.datasource.password",()->System.getenv().getOrDefault("FTS_TEST_DB_PASSWORD",""));registry.add("spring.flyway.schemas",()->"fts_job_test");registry.add("spring.flyway.default-schema",()->"fts_job_test");String root=Files.createTempDirectory("fts-job-test-").toString();registry.add("fts.storage-root",()->root);}
    @Autowired JdbcTemplate jdbc;
    @Autowired JobQueue queue;
    @Autowired ImportJobHandler importer;
    @Autowired ObjectMapper mapper;
    @Autowired ImportRows rows;
    @Autowired ImportValidation validation;
    @Autowired WorkbookRows reader;
    @Autowired SourceStorage storage;
    @Autowired DatasetCatalog catalog;
    @Autowired AccountService accounts;
    UUID owner;
    @BeforeEach void fixture(){jdbc.execute("TRUNCATE fts_user,fts_company CASCADE");owner=UUID.randomUUID();jdbc.update("INSERT INTO fts_user(id,username,display_name,password_hash) VALUES (?,'job-user','Synthetic job owner','not-a-login-hash')",owner);jdbc.update("INSERT INTO fts_company(id,name) VALUES ('A','before')");}
    @Test void expiredLeaseCannotWriteCheckpointOrFinishAfterAnotherWorkerClaims() {
        UUID job=queue.enqueue("TEST",UUID.randomUUID(),owner);JobContext first=queue.claim();
        jdbc.update("UPDATE fts_job SET lease_until=now()-interval '1 second' WHERE id=?",job);JobContext second=queue.claim();
        assertThat(second.leaseOwner()).isNotEqualTo(first.leaseOwner());
        assertThatThrownBy(()->first.inLeaseTransaction(()->jdbc.update("UPDATE fts_company SET name='old worker' WHERE id='A'"))).isInstanceOf(LeaseLostException.class);
        assertThatThrownBy(first::heartbeat).isInstanceOf(LeaseLostException.class);
        assertThatThrownBy(()->queue.succeeded(first)).isInstanceOf(LeaseLostException.class);
        second.checkpoint(mapper.createObjectNode().put("row",250));queue.succeeded(second);
        assertThat(jdbc.queryForObject("SELECT name FROM fts_company WHERE id='A'",String.class)).isEqualTo("before");
        assertThat(jdbc.queryForObject("SELECT checkpoint->>'row' FROM fts_job WHERE id=?",String.class,job)).isEqualTo("250");
        assertThat(jdbc.queryForObject("SELECT status FROM fts_job WHERE id=?",String.class,job)).isEqualTo("SUCCEEDED");
    }
    @Test void chunkAndCheckpointRollbackTogether() {
        UUID job=queue.enqueue("TEST",UUID.randomUUID(),owner);JobContext context=queue.claim();
        assertThatThrownBy(()->context.inLeaseTransaction(()->{jdbc.update("UPDATE fts_company SET name='partial' WHERE id='A'");context.checkpoint(mapper.createObjectNode().put("row",250));throw new IllegalStateException("synthetic interruption");})).isInstanceOf(IllegalStateException.class);
        assertThat(jdbc.queryForObject("SELECT name FROM fts_company WHERE id='A'",String.class)).isEqualTo("before");
        assertThat(jdbc.queryForObject("SELECT checkpoint::text FROM fts_job WHERE id=?",String.class,job)).isEqualTo("{}");
    }
    @Test void exhaustedAuthorizationFailureFinishesImportAsFailed() {
        UUID batch=batch();UUID job=queue.enqueue("IMPORT",batch,owner);jdbc.update("UPDATE fts_job SET max_attempts=1 WHERE id=?",job);jdbc.update("UPDATE fts_user SET enabled=false WHERE id=?",owner);
        var worker=new DurableWorker(queue,List.of(importer),100);try{worker.poll();}finally{worker.stop();}
        assertThat(jdbc.queryForObject("SELECT status FROM fts_job WHERE id=?",String.class,job)).isEqualTo("FAILED");
        assertThat(jdbc.queryForObject("SELECT status FROM fts_import_batch WHERE id=?",String.class,batch)).isEqualTo("FAILED");
    }
    @Test void exhaustedExpiredLeaseFinishesResourceWithoutReexecutingHandler() {
        UUID batch=batch();UUID job=queue.enqueue("IMPORT",batch,owner);jdbc.update("UPDATE fts_job SET status='RUNNING',attempts=3,max_attempts=3,lease_owner='dead-worker',lease_until=now()-interval '1 minute' WHERE id=?",job);jdbc.update("UPDATE fts_import_batch SET status='PARSING' WHERE id=?",batch);
        var worker=new DurableWorker(queue,List.of(importer),100);try{worker.poll();}finally{worker.stop();}
        assertThat(jdbc.queryForObject("SELECT status FROM fts_job WHERE id=?",String.class,job)).isEqualTo("FAILED");
        assertThat(jdbc.queryForObject("SELECT status FROM fts_import_batch WHERE id=?",String.class,batch)).isEqualTo("FAILED");
        assertThat(jdbc.queryForObject("SELECT attempts FROM fts_job WHERE id=?",Integer.class,job)).isEqualTo(3);
    }
    @Test void retryResumesDurableChunkWithoutDuplicatingOrChangingStagedRows() throws Exception {
        grantImporter();UUID batch=sourceBatch(workbook(251,"1.10"));UUID job=queue.enqueue("IMPORT",batch,owner);JobContext first=queue.claim();var snapshot=validation.snapshot(accounts.loadCurrentUser(owner));
        jdbc.update("INSERT INTO fts_import_reference_snapshot(batch_id,payload,snapshot_hash) VALUES (?,?::jsonb,?)",batch,snapshot.toString(),com.youzu.fts.imports.ImportJson.hash(snapshot.toString()));
        List<ImportValidation.Row> parsed=new ArrayList<>();var seen=new HashSet<String>();reader.read(storage.load(jdbc.queryForObject("SELECT source_path FROM fts_import_batch WHERE id=?",String.class,batch)),"数据"::equals,(sheet,row,cells)->{if(row>1&&row<=251)parsed.add(validation.validate(catalog.template("expense-v1"),sheet,row,cells,mapper.createObjectNode(),snapshot,new HashSet<>(),seen));});
        rows.append(first,parsed);String original=jdbc.queryForObject("SELECT raw_values::text FROM fts_import_row WHERE batch_id=? AND row_number=2",String.class,batch);
        jdbc.update("UPDATE fts_job SET lease_until=now()-interval '1 second' WHERE id=?",job);JobContext recovered=queue.claim();assertThat(recovered.checkpoint().path("parsedThrough").asInt()).isEqualTo(251);
        importer.handle(recovered);queue.succeeded(recovered);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_import_row WHERE batch_id=?",Long.class,batch)).isEqualTo(251);
        assertThat(jdbc.queryForObject("SELECT raw_values::text FROM fts_import_row WHERE batch_id=? AND row_number=2",String.class,batch)).isEqualTo(original);
        assertThat(jdbc.queryForObject("SELECT status FROM fts_import_batch WHERE id=?",String.class,batch)).isEqualTo("READY");
        assertThat(jdbc.queryForObject("SELECT checkpoint->>'parsedThrough' FROM fts_job WHERE id=?",String.class,job)).isEqualTo("252");
        assertThatThrownBy(()->rows.append(first,parsed)).isInstanceOf(LeaseLostException.class);
    }
    @Test void duplicateCoordinateWithChangedSourceFailsWithoutOverwritingOriginal() {
        UUID batch=batch();queue.enqueue("IMPORT",batch,owner);JobContext context=queue.claim();
        var first=new ImportValidation.Row(2,"数据",Map.of("amount","1.10"),Map.of("amount","1.10"),List.of(),List.of(),"A",null,"same-normalized-hash");rows.append(context,List.of(first));
        var changed=new ImportValidation.Row(2,"数据",Map.of("amount","CHANGED SOURCE"),Map.of("amount","1.10"),List.of(),List.of(),"A",null,"same-normalized-hash");
        assertThatThrownBy(()->rows.append(context,List.of(changed))).isInstanceOfSatisfying(ApiException.class,error->assertThat(error.code()).isEqualTo("IMMUTABLE_ROW_CONFLICT"));
        assertThat(jdbc.queryForObject("SELECT raw_values->'values'->>'amount' FROM fts_import_row WHERE batch_id=?",String.class,batch)).isEqualTo("1.10");
    }
    @Test void modifiedStoredSourceIsRejectedBeforeAnyStaging() throws Exception {
        grantImporter();UUID batch=sourceBatch(workbook(1,"1.10"));queue.enqueue("IMPORT",batch,owner);JobContext context=queue.claim();var path=storage.load(jdbc.queryForObject("SELECT source_path FROM fts_import_batch WHERE id=?",String.class,batch));storage.protect(path,false);Files.write(path,workbook(1,"999.99"));
        assertThatThrownBy(()->importer.handle(context)).isInstanceOfSatisfying(ApiException.class,error->assertThat(error.code()).isEqualTo("SOURCE_INTEGRITY"));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_import_row WHERE batch_id=?",Long.class,batch)).isZero();
    }
    @Test void failedFinalizationRollsBackAndCanBeRecoveredWithNewLease() {
        UUID job=queue.enqueue("TEST",UUID.randomUUID(),owner);jdbc.update("UPDATE fts_job SET max_attempts=1 WHERE id=?",job);JobContext context=queue.claim();
        assertThatThrownBy(()->queue.failed(context,new IllegalStateException("synthetic"),exhausted->{jdbc.update("UPDATE fts_company SET name='partial failure' WHERE id='A'");throw new IllegalStateException("synthetic callback failure");})).isInstanceOf(IllegalStateException.class);
        assertThat(jdbc.queryForObject("SELECT name FROM fts_company WHERE id='A'",String.class)).isEqualTo("before");assertThat(jdbc.queryForObject("SELECT status FROM fts_job WHERE id=?",String.class,job)).isEqualTo("RUNNING");
        jdbc.update("UPDATE fts_job SET lease_until=now()-interval '1 second' WHERE id=?",job);JobContext next=queue.claim();assertThat(next.exhausted()).isTrue();queue.failed(next,new IllegalStateException("synthetic"),exhausted->jdbc.update("UPDATE fts_company SET name='finished' WHERE id='A'"));
        assertThat(jdbc.queryForObject("SELECT status FROM fts_job WHERE id=?",String.class,job)).isEqualTo("FAILED");assertThat(jdbc.queryForObject("SELECT name FROM fts_company WHERE id='A'",String.class)).isEqualTo("finished");
        assertThatThrownBy(()->queue.failed(context,new IllegalStateException("old"))).isInstanceOf(LeaseLostException.class);
    }
    void grantImporter(){jdbc.update("INSERT INTO fts_user_role VALUES (?,'MAINTAINER')",owner);jdbc.update("INSERT INTO fts_user_company VALUES (?,'A')",owner);jdbc.update("INSERT INTO fts_user_module VALUES (?,'imports'),(?,'expense')",owner,owner);jdbc.update("INSERT INTO fts_master_record(id,type,record_id,company_id,version,name,data,reason,created_by) VALUES (?,'accounts','660201','A',1,'合成科目','{}','synthetic',?)",UUID.randomUUID(),owner);}
    UUID sourceBatch(byte[] bytes) throws Exception {UUID id=batch();var stored=storage.save(new ByteArrayInputStream(bytes),id);jdbc.update("UPDATE fts_import_batch SET source_path=?,source_sha256=?,source_size=? WHERE id=?",stored.key(),stored.sha256(),stored.size(),id);return id;}
    byte[] workbook(int count,String amount) throws Exception {
        try(var book=new XSSFWorkbook();var output=new ByteArrayOutputStream()){var data=book.createSheet("数据");var header=data.createRow(0);int column=0;for(var field:catalog.template("expense-v1").fields())header.createCell(column++).setCellValue(field.path("key").asText());Map<String,String> values=Map.of("companyId","A","ledger","L","period","2025-12","accountCode","660201","currency","CNY","amountCurrency","CNY","unit","元","amount",amount);
            for(int i=0;i<count;i++){var row=data.createRow(i+1);int c=0;for(var field:catalog.template("expense-v1").fields()){String value=values.get(field.path("key").asText());if(value!=null)row.createCell(c).setCellValue(value);c++;}}
            var metadata=book.createSheet("_fts_metadata");metadata.createRow(0).createCell(0).setCellValue("templateId");metadata.getRow(0).createCell(1).setCellValue("expense-v1");metadata.createRow(1).createCell(0).setCellValue("templateVersion");metadata.getRow(1).createCell(1).setCellValue("1");book.write(output);return output.toByteArray();}
    }
    UUID batch(){UUID id=UUID.randomUUID();jdbc.update("INSERT INTO fts_import_batch(id,owner_id,template_id,template_version,dataset,module,filename,source_path,source_sha256,source_size,status,idempotency_key) VALUES (?,?,'expense-v1',1,'expense','expense','synthetic.xlsx','source/not-read.xlsx','synthetic',1,'QUEUED',?)",id,owner,id.toString());return id;}
}
