package com.youzu.fts.auth;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class AccountRepository {
    static final String SELECT="""
        SELECT u.*,ARRAY(SELECT r.role FROM fts_user_role r WHERE r.user_id=u.id ORDER BY r.role) roles,
        ARRAY(SELECT c.company_id FROM fts_user_company c WHERE c.user_id=u.id ORDER BY c.company_id) companies,
        ARRAY(SELECT m.module FROM fts_user_module m WHERE m.user_id=u.id ORDER BY m.module) modules FROM fts_user u
        """;
    private final JdbcTemplate jdbc;
    public AccountRepository(JdbcTemplate jdbc) { this.jdbc=jdbc; }
    public Optional<Account> find(UUID id) { return jdbc.query(SELECT+" WHERE u.id=?",this::map,id).stream().findFirst(); }
    Optional<Account> findByUsername(String username) { return jdbc.query(SELECT+" WHERE u.username=?",this::map,username).stream().findFirst(); }
    Account map(ResultSet rs,int row) throws SQLException {
        CurrentUser user=new CurrentUser(rs.getObject("id",UUID.class),rs.getString("username"),rs.getString("display_name"),
            new HashSet<>(Arrays.asList((String[])rs.getArray("roles").getArray())),
            new HashSet<>(Arrays.asList((String[])rs.getArray("companies").getArray())),
            new HashSet<>(Arrays.asList((String[])rs.getArray("modules").getArray())));
        return new Account(user,rs.getString("password_hash"),rs.getBoolean("enabled"),rs.getLong("auth_version"),
            rs.getTimestamp("locked_until")==null?null:rs.getTimestamp("locked_until").toInstant());
    }
    public record Account(CurrentUser user,String passwordHash,boolean enabled,long authVersion,Instant lockedUntil) { }
}
