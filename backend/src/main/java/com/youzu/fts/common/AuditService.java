package com.youzu.fts.common;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.auth.AccessPolicy;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class AuditService {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final AccessPolicy access;
    private final Clock clock;
    public AuditService(JdbcTemplate jdbc,ObjectMapper mapper,AccessPolicy access,Clock clock) { this.jdbc=jdbc;this.mapper=mapper;this.access=access;this.clock=clock; }
    public void record(String action,String module,String companyId,String targetType,String targetId,Map<String,?> details) {
        append(access.currentUser().id(),action,module,companyId,targetType,targetId,details);
    }
    public void append(UUID actorId,String action,String module,String companyId,String targetType,String targetId,Map<String,?> details) {
        try {
            jdbc.update("INSERT INTO fts_audit_event(id,actor_id,action,module,company_id,target_type,target_id,details,occurred_at) VALUES (?,?,?,?,?,?,?,?::jsonb,?)",
                UUID.randomUUID(),actorId,action,module,companyId,targetType,targetId,mapper.writeValueAsString(details),Timestamp.from(clock.instant()));
        } catch(JsonProcessingException error) { throw new IllegalArgumentException("Audit details cannot be serialized",error); }
    }
}
