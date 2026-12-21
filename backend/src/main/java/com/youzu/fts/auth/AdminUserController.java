package com.youzu.fts.auth;

import com.youzu.fts.common.PageResponse;
import com.youzu.fts.common.Paging;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/admin/users")
public class AdminUserController {
    private final UserAdministrationService service;
    public AdminUserController(UserAdministrationService service) { this.service=service; }
    @GetMapping public PageResponse<AccountSummary> list(@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="50") int pageSize) { return service.list(new Paging(page,pageSize)); }
    @PostMapping @ResponseStatus(HttpStatus.CREATED) public AccountSummary create(@Valid @RequestBody AccountInput input) { return service.create(input); }
    @PutMapping("/{id}") public AccountSummary update(@PathVariable UUID id,@Valid @RequestBody AccountInput input) { return service.update(id,input); }
}
