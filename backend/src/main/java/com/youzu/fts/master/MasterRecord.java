package com.youzu.fts.master;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

public record MasterRecord(String id,UUID versionId,String companyId,String type,String name,int version,
                           Map<String,Object> data,String reason,Instant effectiveFrom,Instant createdAt) { }
