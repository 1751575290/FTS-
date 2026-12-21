package com.youzu.fts.master;

import com.youzu.fts.common.PageResponse;
import com.youzu.fts.common.Paging;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/master")
public class MasterController {
    private final MasterService service;
    public MasterController(MasterService service) { this.service=service; }
    @GetMapping("/{type}") public PageResponse<MasterRecord> list(@PathVariable String type,@RequestParam(required=false) String companyId,
        @RequestParam(required=false) String query,@RequestParam(required=false) String parentId,@RequestParam(defaultValue="false") boolean rootsOnly,
        @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="50") int pageSize) {
        return service.list(type,companyId,query,parentId,rootsOnly,new Paging(page,pageSize));
    }
    @GetMapping("/{type}/{id}/versions") public PageResponse<MasterRecord> versions(@PathVariable String type,@PathVariable String id,
        @RequestParam String companyId,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="50") int pageSize) {
        return service.versions(type,id,companyId,new Paging(page,pageSize));
    }
    @PostMapping("/{type}") @ResponseStatus(HttpStatus.CREATED) public MasterRecord create(@PathVariable String type,@Valid @RequestBody MasterWrite input) { return service.create(type,input); }
    @PutMapping("/{type}/{id}") public MasterRecord revise(@PathVariable String type,@PathVariable String id,@Valid @RequestBody MasterWrite input) { return service.revise(type,id,input); }
}
