package com.youzu.fts.auth;

import java.util.Set;
import java.util.UUID;

public record AccountSummary(UUID id,String username,String displayName,boolean enabled,Set<String> roles,Set<String> companyIds,Set<String> modules) {
    static AccountSummary of(AccountRepository.Account account) {
        CurrentUser user=account.user();
        return new AccountSummary(user.id(),user.username(),user.displayName(),account.enabled(),user.roles(),user.companyIds(),user.modules());
    }
}
