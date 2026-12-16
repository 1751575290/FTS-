package com.youzu.fts.auth;

import com.youzu.fts.common.ApiException;
import java.nio.charset.StandardCharsets;
import java.util.Set;

final class AccountValidation {
    static final Set<String> ROLES=Set.of("ADMIN","MAINTAINER","REVIEWER","VIEWER");
    static final Set<String> MODULES=Set.of("revenue","expense","investment","master","imports","releases","admin","consolidation","entities","impairment","tax","risk");
    private AccountValidation() { }
    static void username(String username) {
        if(username==null || !username.matches("[A-Za-z0-9][A-Za-z0-9._@-]{2,79}")) throw new ApiException(400,"INVALID_USERNAME","账号须为 3 至 80 位字母、数字或 . _ @ -");
    }
    static void password(String password) {
        if(password==null || password.isBlank() || password.length()<12 || password.getBytes(StandardCharsets.UTF_8).length>72)
            throw new ApiException(400,"INVALID_PASSWORD","密码至少 12 个字符，UTF-8 长度不超过 72 字节");
    }
    static void grants(AccountInput input) {
        if(invalid(input.roles(),ROLES) || input.roles().isEmpty() || invalid(input.modules(),MODULES)
            || input.companyIds()==null || input.companyIds().stream().anyMatch(value->value==null || value.isBlank()))
            throw new ApiException(400,"INVALID_GRANT","角色、公司或模块授权无效");
    }
    private static boolean invalid(Set<String> values,Set<String> allowed) {
        return values==null || values.stream().anyMatch(value->value==null || value.isBlank() || !allowed.contains(value));
    }
}
