package com.youzu.fts.imports;

import com.youzu.fts.datasets.DatasetCatalog;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class TemplateRegistration implements ApplicationRunner {
    private final DatasetCatalog catalog;private final JdbcTemplate jdbc;
    public TemplateRegistration(DatasetCatalog catalog,JdbcTemplate jdbc){this.catalog=catalog;this.jdbc=jdbc;}
    @Override public void run(ApplicationArguments args){register();}
    public void register(){for(var definition:catalog.templates()){
        String manifest=definition.manifest().toString(),id=definition.manifest().path("id").asText(),hash=ImportJson.hash(manifest);
        jdbc.update("INSERT INTO fts_template(id,dataset,version,manifest,manifest_hash) VALUES (?,?,?,?::jsonb,?) ON CONFLICT(id) DO NOTHING",id,definition.id(),definition.version(),manifest,hash);
        if(!hash.equals(jdbc.queryForObject("SELECT manifest_hash FROM fts_template WHERE id=?",String.class,id)))throw new IllegalStateException("Immutable template hash differs: "+id);
    }}
}
