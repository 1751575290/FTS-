package com.youzu.fts.imports;

import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class DataVersionMigrationTest {
    @Test void upgradesExistingImportsWithActualPublisherAndImmutableMembership() {
        String schema="fts_version_migration_"+UUID.randomUUID().toString().replace("-","");
        String base=System.getenv().getOrDefault("FTS_TEST_DB_URL","jdbc:postgresql://127.0.0.1:55432/fts_test");
        String url=base+(base.contains("?")?"&":"?")+"currentSchema="+schema;
        String user=System.getenv().getOrDefault("FTS_TEST_DB_USER","fts"),password=System.getenv().getOrDefault("FTS_TEST_DB_PASSWORD","");
        var initial=Flyway.configure().dataSource(url,user,password).schemas(schema).defaultSchema(schema).target("005").cleanDisabled(false).load();
        try {
            initial.migrate();var jdbc=new JdbcTemplate(new DriverManagerDataSource(url,user,password));
            UUID owner=UUID.randomUUID(),publisher=UUID.randomUUID(),partition=UUID.randomUUID(),first=UUID.randomUUID(),last=UUID.randomUUID(),firstSource=UUID.randomUUID(),lastSource=UUID.randomUUID();
            jdbc.update("INSERT INTO fts_user(id,username,display_name,password_hash) VALUES (?,'uploader','合成上传人','unused'),(?,'publisher','合成生效人','unused')",owner,publisher);
            jdbc.update("INSERT INTO fts_company(id,name) VALUES ('MIGRATION','合成迁移公司')");
            jdbc.update("INSERT INTO fts_template(id,dataset,version,manifest,manifest_hash) VALUES ('migration-v1','expense',987,'{}','synthetic')");
            jdbc.update("INSERT INTO fts_data_partition(id,dataset,company_id,partition_key,key_hash,period) VALUES (?,'expense','MIGRATION','{}','synthetic-migration','2025-12')",partition);
            int index=0;
            for(UUID batch:java.util.List.of(first,last)) {
                index++;
                jdbc.update("INSERT INTO fts_import_batch(id,owner_id,template_id,template_version,dataset,module,filename,source_path,source_sha256,source_size,status,idempotency_key,applied_at) VALUES (?,?,'migration-v1',987,'expense','expense','synthetic.xlsx','synthetic','synthetic',1,'APPLIED',?,?::timestamptz)",batch,owner,batch.toString(),"2026-01-0"+index+"T00:00:00Z");
                jdbc.update("INSERT INTO fts_partition_version(id,partition_id,batch_id,row_count) VALUES (?,?,?,?)",batch.equals(first)?firstSource:lastSource,partition,batch,index);
            }
            jdbc.update("UPDATE fts_data_partition SET active_version_id=? WHERE id=?",lastSource,partition);
            jdbc.update("INSERT INTO fts_audit_event(id,actor_id,action,module,target_type,target_id,details) VALUES (?,?,'IMPORT_APPLIED','imports','import',?,'{}')",UUID.randomUUID(),publisher,last.toString());
            Flyway.configure().dataSource(url,user,password).schemas(schema).defaultSchema(schema).load().migrate();
            assertThat(jdbc.queryForList("SELECT version_number FROM fts_dataset_version ORDER BY version_number",Long.class)).containsExactly(1L,2L);
            assertThat(jdbc.queryForObject("SELECT published_by_name FROM fts_dataset_version WHERE id=?",String.class,first)).isEqualTo("合成上传人");
            assertThat(jdbc.queryForObject("SELECT published_by_name FROM fts_dataset_version WHERE id=?",String.class,last)).isEqualTo("合成生效人");
            assertThat(jdbc.queryForObject("SELECT active_record_id FROM fts_data_partition WHERE id=?",UUID.class,partition)).isEqualTo(last);
            assertThat(jdbc.queryForObject("SELECT version_id FROM fts_dataset_version_part WHERE record_id=?",UUID.class,first)).isEqualTo(firstSource);
            assertThatThrownBy(()->jdbc.update("UPDATE fts_dataset_version SET version_number=999 WHERE id=?",first)).isInstanceOf(org.springframework.dao.DataAccessException.class);
        } finally { initial.clean(); }
    }
}
