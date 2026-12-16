package com.youzu.fts.imports;

import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.datasets.DatasetCatalog;
import java.io.ByteArrayOutputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.apache.poi.xssf.streaming.SXSSFWorkbook;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/templates")
public class TemplateController {
    private final DatasetCatalog catalog;private final AccessPolicy access;
    public TemplateController(DatasetCatalog catalog,AccessPolicy access){this.catalog=catalog;this.access=access;}
    @GetMapping public Object list(){access.requireModule("imports");var modules=access.currentUser().modules();return catalog.templates().stream().filter(definition->modules.contains(definition.module())).map(definition->{Map<String,Object> item=new LinkedHashMap<>();for(String key:List.of("id","name","module","dataset","version","description","status","fieldCount"))item.put(key,definition.manifest().get(key));return item;}).toList();}
    @GetMapping("/{id}") public Object detail(@PathVariable String id){access.requireModule("imports");var definition=catalog.template(id);access.requireModule(definition.module());return definition.manifest();}
    @GetMapping("/{id}/download") public ResponseEntity<byte[]> download(@PathVariable String id) throws Exception{
        access.requireModule("imports");var definition=catalog.template(id);access.requireModule(definition.module());
        try(var book=new SXSSFWorkbook(100);var output=new ByteArrayOutputStream()) {
            var notes=book.createSheet("说明");int i=0;for(var instruction:TemplateWorkbookLayout.instructions(definition,false))notes.createRow(i++).createCell(0).setCellValue(instruction.getFirst());
            var data=book.createSheet("数据");var header=data.createRow(0);var example=book.createSheet("示例");var sampleHeader=example.createRow(0);var sample=example.createRow(1);int c=0;
            for(var field:definition.fields()){String key=field.path("key").asText();header.createCell(c).setCellValue(key);sampleHeader.createCell(c).setCellValue(key);sample.createCell(c++).setCellValue(TemplateWorkbookLayout.sample(field));}
            var metadata=book.createSheet("_fts_metadata");metadata.createRow(0).createCell(0).setCellValue("templateId");metadata.getRow(0).createCell(1).setCellValue(id);metadata.createRow(1).createCell(0).setCellValue("templateVersion");metadata.getRow(1).createCell(1).setCellValue(String.valueOf(definition.version()));book.setSheetHidden(3,true);data.createFreezePane(0,1);book.write(output);
            return ResponseEntity.ok().contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=\""+id+".xlsx\"").body(output.toByteArray());
        }
    }
}
