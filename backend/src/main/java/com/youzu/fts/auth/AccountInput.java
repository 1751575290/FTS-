package com.youzu.fts.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.Set;

public record AccountInput(String username,@NotBlank @Size(max=160) String displayName,@NotNull Boolean enabled,
                           @NotNull @Size(min=1) Set<@NotBlank String> roles,@NotNull Set<@NotBlank String> companyIds,
                           @NotNull Set<@NotBlank String> modules,String password) { }
