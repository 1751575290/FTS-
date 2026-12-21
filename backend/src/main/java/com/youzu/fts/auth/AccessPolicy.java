package com.youzu.fts.auth;

import com.youzu.fts.common.ApiException;
import java.util.Arrays;
import java.util.Collection;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

@Component
public class AccessPolicy {
    private final AccountService accounts;
    public AccessPolicy(AccountService accounts) { this.accounts=accounts; }
    public CurrentUser currentUser() {
        var authentication=SecurityContextHolder.getContext().getAuthentication();
        if(authentication==null || !authentication.isAuthenticated() || !(authentication.getPrincipal() instanceof SessionPrincipal principal)) throw AccountService.unauthorized();
        return accounts.loadSessionUser(principal);
    }
    public void requireModule(String module) {
        requireModule(currentUser(),module);
    }
    public void requireModule(CurrentUser user,String module) {
        if(!accounts.loadCurrentUser(user.id()).modules().contains(module)) throw new ApiException(403,"MODULE_FORBIDDEN","您没有访问该模块的权限");
    }
    public void requireCompany(String companyId) {
        if(companyId==null || companyId.isBlank()) throw new ApiException(400,"COMPANY_REQUIRED","请选择公司");
        if(!currentUser().companyIds().contains(companyId)) throw new ApiException(403,"COMPANY_FORBIDDEN","您没有访问该公司的权限");
    }
    public void requireCompanies(Collection<String> companyIds) {
        requireCompanies(currentUser(),companyIds);
    }
    public void requireCompanies(CurrentUser context,Collection<String> companyIds) {
        if(companyIds==null) throw new ApiException(400,"COMPANY_REQUIRED","请选择公司");
        CurrentUser user=accounts.loadCurrentUser(context.id());
        if(companyIds.stream().anyMatch(id->id==null || !user.companyIds().contains(id))) throw new ApiException(403,"COMPANY_FORBIDDEN","您没有访问所选公司的权限");
    }
    public void requireRole(String... roles) {
        CurrentUser user=currentUser();
        if(!user.isAdmin() && Arrays.stream(roles).noneMatch(user.roles()::contains)) throw new ApiException(403,"ROLE_FORBIDDEN","当前角色不能执行此操作");
    }
}
