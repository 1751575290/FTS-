package com.youzu.fts.auth;

import java.util.Set;
import java.util.UUID;

public record CurrentUser(UUID id, String username, String displayName, Set<String> roles,
                          Set<String> companyIds, Set<String> modules) {
    public CurrentUser {
        roles = Set.copyOf(roles);
        companyIds = Set.copyOf(companyIds);
        modules = Set.copyOf(modules);
    }
    public boolean isAdmin() { return roles.contains("ADMIN"); }
}
