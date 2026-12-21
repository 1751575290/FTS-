package com.youzu.fts.datasets;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.common.ApiException;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Component;

@Component
public class DatasetCatalog {
    public record Definition(String id,String name,String module,int version,JsonNode manifest) {
        public JsonNode fields() { return manifest.path("fields"); }
        public JsonNode field(String key) {
            for(var field:fields()) if(field.path("key").asText().equals(key)) return field;
            throw new ApiException(400,"UNKNOWN_FIELD","不支持的字段："+key);
        }
        public Map<String,Object> summary() {
            return Map.of("id",id,"name",name,"module",module,"description",manifest.path("description").asText(),"fields",fields(),"partitionFields",manifest.path("partitionFields"));
        }
    }
    private final Map<String,Definition> datasets=new LinkedHashMap<>();
    private final Map<String,Definition> templates=new LinkedHashMap<>();
    public DatasetCatalog(ObjectMapper mapper) throws IOException {
        for(var resource:new PathMatchingResourcePatternResolver().getResources("classpath:templates/*.json")) {
            JsonNode manifest;
            try(var stream=resource.getInputStream()) { manifest=mapper.readTree(stream); }
            var definition=new Definition(manifest.path("dataset").asText(),manifest.path("name").asText(),manifest.path("module").asText(),manifest.path("version").asInt(),manifest);
            for(var field:definition.fields()) if(!field.path("key").asText().matches("[A-Za-z][A-Za-z0-9]*")) throw new IllegalStateException("Unsafe template field key");
            if(templates.putIfAbsent(manifest.path("id").asText(),definition)!=null) throw new IllegalStateException("Duplicate template identifier");
            datasets.merge(definition.id(),definition,(old,next)->old.version()>next.version()?old:next);
        }
        if(datasets.isEmpty()) throw new IllegalStateException("No fixed templates available");
    }
    public Definition dataset(String id) {
        var result=datasets.get(id); if(result==null) throw new ApiException(404,"DATASET_NOT_FOUND","数据集不存在"); return result;
    }
    public Definition template(String id) {
        var result=templates.get(id); if(result==null) throw new ApiException(404,"TEMPLATE_NOT_FOUND","模板不存在"); return result;
    }
    public List<Definition> datasets() { return datasets.values().stream().sorted(Comparator.comparing(Definition::id)).toList(); }
    public List<Definition> templates() { return new ArrayList<>(templates.values()); }
}
