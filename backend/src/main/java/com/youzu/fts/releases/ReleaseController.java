package com.youzu.fts.releases;

import com.youzu.fts.common.PageResponse;
import com.youzu.fts.common.Paging;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/releases")
public class ReleaseController {
    public record Publish(@NotBlank String companyId,@NotBlank String period,@Size(max=5000) String note,@NotBlank String expectedVersions){}
    public record Reopen(@NotBlank @Size(max=5000) String reason){}
    private final ReleaseService service;
    public ReleaseController(ReleaseService service){this.service=service;}
    @GetMapping("/checklist") public Map<String,Object> checklist(@RequestParam String companyId,@RequestParam String period){return service.checklist(companyId,period);}
    @GetMapping public PageResponse<Map<String,Object>> list(@RequestParam(required=false) String companyId,@RequestParam(required=false) String period,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="50") int pageSize){return service.list(companyId,period,new Paging(page,pageSize));}
    @GetMapping("/{id}") public Map<String,Object> detail(@PathVariable UUID id){return service.detail(id);}
    @PostMapping @ResponseStatus(HttpStatus.CREATED) public Map<String,Object> publish(@Valid @RequestBody Publish input){return service.publish(input);}
    @PostMapping("/{id}/reopen") public Map<String,Object> reopen(@PathVariable UUID id,@Valid @RequestBody Reopen input){return service.reopen(id,input.reason());}
}
