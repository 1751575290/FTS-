package com.youzu.fts.master;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.Map;

public record MasterWrite(String id,String companyId,@NotBlank @Size(max=200) String name,
                          @NotNull Map<String,Object> data,@NotBlank @Size(max=5000) String reason,Integer expectedVersion) { }
