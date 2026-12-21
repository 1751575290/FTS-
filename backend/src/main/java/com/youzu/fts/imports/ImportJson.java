package com.youzu.fts.imports;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.storage.SourceStorage;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import org.springframework.stereotype.Component;

@Component
public class ImportJson {
    private final ObjectMapper mapper;
    public ImportJson(ObjectMapper mapper){this.mapper=mapper;}
    public String write(Object value){try{return mapper.writeValueAsString(value);}catch(Exception error){throw new IllegalArgumentException("Cannot serialize import payload",error);}}
    public JsonNode read(Object value){try{return mapper.readTree(String.valueOf(value));}catch(Exception error){throw new IllegalArgumentException("Invalid stored import payload",error);}}
    public static String hash(String value){return HexFormat.of().formatHex(SourceStorage.sha().digest(value.getBytes(StandardCharsets.UTF_8)));}
}
