package com.youzu.fts.views;

import com.fasterxml.jackson.databind.JsonNode;
import com.youzu.fts.common.PageResponse;
import com.youzu.fts.common.Paging;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/views")
public class ViewController {
    public record Write(@NotBlank @Size(max=160) String name,@NotBlank String module,@NotNull JsonNode configuration,Integer expectedVersion){}
    private final ViewService service;
    public ViewController(ViewService service){this.service=service;}
    @GetMapping public PageResponse<Map<String,Object>> list(@RequestParam(required=false) String module,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="50") int pageSize){return service.list(module,new Paging(page,pageSize));}
    @GetMapping("/{id}") public Map<String,Object> detail(@PathVariable UUID id){return service.detail(id);}
    @PostMapping @ResponseStatus(HttpStatus.CREATED) public Map<String,Object> create(@Valid @RequestBody Write input){return service.create(input);}
    @PutMapping("/{id}") public Map<String,Object> update(@PathVariable UUID id,@Valid @RequestBody Write input){return service.update(id,input);}
    @DeleteMapping("/{id}") @ResponseStatus(HttpStatus.NO_CONTENT) public void delete(@PathVariable UUID id){service.delete(id);}
}
