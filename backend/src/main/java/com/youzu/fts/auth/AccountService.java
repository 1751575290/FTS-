package com.youzu.fts.auth;

import com.youzu.fts.common.ApiException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

@Service
public class AccountService {
    private final AccountRepository repository;
    private final JdbcTemplate jdbc;
    private final PasswordEncoder encoder;
    private final Clock clock;
    private final String dummyHash;
    public AccountService(AccountRepository repository,JdbcTemplate jdbc,PasswordEncoder encoder,Clock clock) {
        this.repository=repository;this.jdbc=jdbc;this.encoder=encoder;this.clock=clock;
        this.dummyHash=encoder.encode(UUID.randomUUID().toString());
    }
    public CurrentUser loadCurrentUser(UUID id) {
        return repository.find(id).filter(AccountRepository.Account::enabled).orElseThrow(AccountService::unauthorized).user();
    }
    SessionProfile profile(CurrentUser user) {
        var companies=jdbc.query("""
            SELECT c.id,c.name FROM fts_company c JOIN fts_user_company grant_row ON grant_row.company_id=c.id
            WHERE grant_row.user_id=? ORDER BY c.name,c.id
            """,(rs,row)->new SessionProfile.CompanyName(rs.getString("id"),rs.getString("name")),user.id());
        return new SessionProfile(user,companies.stream().filter(company->user.companyIds().contains(company.id())).toList());
    }
    public CurrentUser loadSessionUser(SessionPrincipal principal) {
        var account=repository.find(principal.id()).filter(AccountRepository.Account::enabled).orElseThrow(AccountService::unauthorized);
        if(account.authVersion()!=principal.authVersion()) throw unauthorized();
        return account.user();
    }
    AccountRepository.Account authenticate(String username,String password) {
        var account=repository.findByUsername(username).orElse(null);
        boolean matches=encoder.matches(password,account==null?dummyHash:account.passwordHash());
        if(account==null || !account.enabled() || (account.lockedUntil()!=null && account.lockedUntil().isAfter(clock.instant()))) throw unauthorized();
        if(!matches) {
            jdbc.update("UPDATE fts_user SET failed_login_attempts=failed_login_attempts+1,locked_until=CASE WHEN failed_login_attempts+1>=5 THEN ? ELSE locked_until END WHERE id=?",
                Timestamp.from(clock.instant().plus(Duration.ofMinutes(15))),account.user().id());
            throw unauthorized();
        }
        jdbc.update("UPDATE fts_user SET failed_login_attempts=0,locked_until=NULL WHERE id=?",account.user().id());
        return account;
    }
    static ApiException unauthorized() { return new ApiException(401,"UNAUTHENTICATED","账号、密码或登录状态无效"); }
}
