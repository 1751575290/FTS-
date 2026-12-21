package com.youzu.fts.exports;

import com.youzu.fts.datasets.DataQuery;
import com.youzu.fts.common.Paging;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/exports")
public class ExportController {
    public record Create(@NotBlank String dataset,DataQuery query){}
    private final ExportService service;
    public ExportController(ExportService service){this.service=service;}
    @GetMapping public Map<String,Object> list(@RequestParam(required=false) String status,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="50") int pageSize){return service.list(status,new Paging(page,pageSize));}
    @PostMapping @ResponseStatus(HttpStatus.ACCEPTED) public Map<String,Object> create(@Valid @RequestBody Create input){return service.create(input.dataset(),input.query()==null?DataQuery.empty():input.query());}
    @GetMapping("/{id}") public Map<String,Object> detail(@PathVariable UUID id){return service.detail(id);}
    @GetMapping("/{id}/download") public ResponseEntity<Resource> download(@PathVariable UUID id)throws IOException{var result=service.download(id);return ResponseEntity.ok().header(HttpHeaders.CONTENT_DISPOSITION,ContentDisposition.attachment().filename(result.filename(),StandardCharsets.UTF_8).build().toString()).header(HttpHeaders.CACHE_CONTROL,"no-store").contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).body(new FileSystemResource(result.path()));}
}
