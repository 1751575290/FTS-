package com.youzu.fts.versions;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/data-versions")
public class DataVersionController {
    private final DataVersionReader reader;
    private final DataVersionService service;
    public DataVersionController(DataVersionReader reader,DataVersionService service){this.reader=reader;this.service=service;}
    @GetMapping public Map<String,Object> list(@RequestParam(required=false) String module,@RequestParam(required=false) String dataset,@RequestParam(required=false) String companyId,@RequestParam(defaultValue="false") boolean includeDeleted,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){return reader.list(module,dataset,companyId,includeDeleted,page,pageSize);}
    @GetMapping("/{id}") public Map<String,Object> detail(@PathVariable UUID id){return reader.detail(id);}
    public record DeleteInput(List<UUID> ids,String reason){}
    public record RestoreInput(String expectedRevision,String reason){}
    @PostMapping("/delete") public Map<String,Object> delete(@RequestBody DeleteInput input){return service.delete(input.ids(),input.reason());}
    @PostMapping("/{id}/restore") public Map<String,Object> restore(@PathVariable UUID id,@RequestBody RestoreInput input){return service.restore(id,input.expectedRevision(),input.reason());}
}
