package com.youzu.fts.announcements;

import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/announcements")
public class AnnouncementController {
    private final AccessPolicy access;
    private final JdbcTemplate jdbc;

    public AnnouncementController(AccessPolicy access, JdbcTemplate jdbc) {
        this.access = access;
        this.jdbc = jdbc;
    }

    record Item(long id, String version, String body, Instant publishedAt, boolean read) {}
    record Inbox(List<Item> items, long unread, long total) {}

    @GetMapping
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Inbox list(@RequestParam(defaultValue = "1") int page) {
        var user = access.currentUser().id();
        if (page < 1) throw new ApiException(400, "INVALID_PAGE", "页码应大于零");
        var items = jdbc.query("""
                SELECT a.*, r.read_at IS NOT NULL AS seen
                FROM fts_announcement a LEFT JOIN fts_announcement_read r
                  ON r.announcement_id=a.id AND r.user_id=?
                ORDER BY a.id DESC LIMIT 10 OFFSET ?
                """, (rs, i) -> new Item(rs.getLong("id"), rs.getString("version"),
                rs.getString("body"), rs.getTimestamp("published_at").toInstant(),
                rs.getBoolean("seen")), user, (page - 1L) * 10);
        long total = jdbc.queryForObject("SELECT count(*) FROM fts_announcement", Long.class);
        long seen = jdbc.queryForObject("SELECT count(*) FROM fts_announcement_read WHERE user_id=?", Long.class, user);
        return new Inbox(items, total - seen, total);
    }

    @PostMapping("/{id}/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void markRead(@PathVariable long id) {
        var user = access.currentUser().id();
        if (!jdbc.queryForObject("SELECT EXISTS(SELECT FROM fts_announcement WHERE id=?)", Boolean.class, id))
            throw new ApiException(404, "NOTICE_NOT_FOUND", "站内信不存在");
        jdbc.update("INSERT INTO fts_announcement_read(user_id,announcement_id) VALUES (?,?) ON CONFLICT DO NOTHING", user, id);
    }
}
