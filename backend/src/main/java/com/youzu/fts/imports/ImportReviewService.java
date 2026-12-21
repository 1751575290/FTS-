package com.youzu.fts.imports;

import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import com.youzu.fts.common.AuditService;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ImportReviewService {
    private final JdbcTemplate jdbc;
    private final ImportService imports;
    private final AccessPolicy access;
    private final AuditService audit;

    public ImportReviewService(JdbcTemplate jdbc, ImportService imports, AccessPolicy access, AuditService audit) {
        this.jdbc = jdbc;
        this.imports = imports;
        this.access = access;
        this.audit = audit;
    }

    @Transactional
    public Map<String, Object> returnBatch(UUID id, String reason) {
        access.requireRole("REVIEWER");
        imports.authorized(id, false);
        if (reason == null || reason.isBlank() || reason.strip().length() > 1000)
            throw new ApiException(400, "RETURN_REASON_REQUIRED", "请填写1至1000字的打回原因");
        // Serialize with apply so a returned batch cannot become active concurrently.
        jdbc.queryForMap("SELECT id FROM fts_import_batch WHERE id=? FOR UPDATE", id);
        var batch = imports.authorized(id, false);
        if (!Set.of("READY", "INVALID").contains(batch.get("status")))
            throw new ApiException(409, "BATCH_NOT_RETURNABLE", "仅可打回已完成校验且尚未生效的批次；已生效数据请通过修订更新");
        jdbc.update("UPDATE fts_import_batch SET status='RETURNED',stage='RETURNED',return_reason=?,returned_at=now(),returned_by=? WHERE id=?",
            reason.strip(), access.currentUser().id(), id);
        audit.record("IMPORT_RETURNED", "imports", null, "import", id.toString(), Map.of("reason", reason.strip(), "previousStatus", batch.get("status")));
        return imports.detail(id);
    }
}
