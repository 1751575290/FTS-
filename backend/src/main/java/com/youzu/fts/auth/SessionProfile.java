package com.youzu.fts.auth;

import java.util.List;
import java.util.Set;
import java.util.UUID;

/** Display metadata for a session; company IDs remain the authorization and query keys. */
public record SessionProfile(UUID id,String username,String displayName,Set<String> roles,
                             Set<String> companyIds,Set<String> modules,List<CompanyName> companies) {
    public SessionProfile(CurrentUser user,List<CompanyName> companies) {
        this(user.id(),user.username(),user.displayName(),user.roles(),user.companyIds(),user.modules(),List.copyOf(companies));
    }
    public boolean isAdmin() { return roles.contains("ADMIN"); }
    public record CompanyName(String id,String name) { }
}
