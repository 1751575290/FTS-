package com.youzu.fts.auth;

import com.youzu.fts.common.ApiException;
import com.youzu.fts.common.AuditService;
import com.youzu.fts.common.PageResponse;
import com.youzu.fts.common.Paging;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class UserAdministrationService {
    private final AccessPolicy access;
    private final AccountRepository repository;
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;
    private final PasswordEncoder encoder;
    private final AuditService audit;
    public UserAdministrationService(AccessPolicy access,AccountRepository repository,JdbcTemplate jdbc,NamedParameterJdbcTemplate named,PasswordEncoder encoder,AuditService audit) {
        this.access=access;this.repository=repository;this.jdbc=jdbc;this.named=named;this.encoder=encoder;this.audit=audit;
    }
    private void authorize() { access.requireModule("admin");access.requireRole("ADMIN"); }
    public PageResponse<AccountSummary> list(Paging paging) {
        authorize();var actor=access.currentUser();var companies=actor.companyIds();
        var parameters=new MapSqlParameterSource().addValue("companies",companies).addValue("modules",actor.modules()).addValue("limit",paging.pageSize()).addValue("offset",paging.offset());
        String filter=" WHERE NOT EXISTS(SELECT 1 FROM fts_user_company c WHERE c.user_id=u.id"+(companies.isEmpty()?"":" AND c.company_id NOT IN (:companies)")+")"
            +" AND NOT EXISTS(SELECT 1 FROM fts_user_module m WHERE m.user_id=u.id AND m.module NOT IN (:modules))";
        long count=named.queryForObject("SELECT count(*) FROM fts_user u"+filter,parameters,Long.class);
        var users=named.query(AccountRepository.SELECT+filter+" ORDER BY u.username LIMIT :limit OFFSET :offset",parameters,repository::map).stream().map(AccountSummary::of).toList();
        return new PageResponse<>(users,count,paging.page(),paging.pageSize());
    }
    @Transactional public AccountSummary create(AccountInput input) {
        authorize();AccountValidation.username(input.username());AccountValidation.password(input.password());AccountValidation.grants(input);access.requireCompanies(input.companyIds());
        input.modules().forEach(access::requireModule);
        UUID id=UUID.randomUUID();
        jdbc.update("INSERT INTO fts_user(id,username,display_name,password_hash,enabled) VALUES (?,?,?,?,?)",id,input.username(),input.displayName(),encoder.encode(input.password()),input.enabled());
        grants(id,input);
        audit.record("USER_CREATED","admin",null,"user",id.toString(),auditDetails(input,false));
        return AccountSummary.of(repository.find(id).orElseThrow());
    }
    @Transactional public AccountSummary update(UUID id,AccountInput input) {
        authorize();AccountValidation.grants(input);access.requireCompanies(input.companyIds());
        input.modules().forEach(access::requireModule);
        UUID actorId=access.currentUser().id();
        if(input.password()!=null) AccountValidation.password(input.password());
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(920143)",Object.class);
        var previous=repository.find(id).orElseThrow(()->new ApiException(404,"USER_NOT_FOUND","未找到账号"));
        access.requireCompanies(previous.user().companyIds());
        previous.user().modules().forEach(access::requireModule);
        boolean removesAdmin=!input.enabled() || !input.roles().contains("ADMIN") || !input.modules().contains("admin");
        if(previous.enabled() && previous.user().isAdmin() && previous.user().modules().contains("admin") && removesAdmin) {
            int others=jdbc.queryForObject("SELECT count(*) FROM fts_user u JOIN fts_user_role r ON r.user_id=u.id AND r.role='ADMIN' JOIN fts_user_module m ON m.user_id=u.id AND m.module='admin' WHERE u.enabled AND u.id<>?",Integer.class,id);
            if(others==0) throw new ApiException(409,"LAST_ADMIN","不能停用或撤销最后一个管理员");
        }
        jdbc.update("UPDATE fts_user SET display_name=?,enabled=?,auth_version=auth_version+1,updated_at=now() WHERE id=?",input.displayName(),input.enabled(),id);
        if(input.password()!=null) jdbc.update("UPDATE fts_user SET password_hash=?,failed_login_attempts=0,locked_until=NULL WHERE id=?",encoder.encode(input.password()),id);
        jdbc.update("DELETE FROM fts_user_role WHERE user_id=?",id);jdbc.update("DELETE FROM fts_user_company WHERE user_id=?",id);jdbc.update("DELETE FROM fts_user_module WHERE user_id=?",id);
        grants(id,input);
        // Capture the actor before the write can invalidate the administrator's own session.
        audit.append(actorId,"USER_UPDATED","admin",null,"user",id.toString(),auditDetails(input,input.password()!=null));
        return AccountSummary.of(repository.find(id).orElseThrow());
    }
    private void grants(UUID id,AccountInput input) {
        input.roles().forEach(role->jdbc.update("INSERT INTO fts_user_role(user_id,role) VALUES (?,?)",id,role));
        input.companyIds().forEach(company->jdbc.update("INSERT INTO fts_user_company(user_id,company_id) VALUES (?,?)",id,company));
        input.modules().forEach(module->jdbc.update("INSERT INTO fts_user_module(user_id,module) VALUES (?,?)",id,module));
    }
    private Map<String,Object> auditDetails(AccountInput input,boolean reset) {
        return Map.of("roles",input.roles(),"companyIds",input.companyIds(),"modules",input.modules(),"enabled",input.enabled(),"passwordReset",reset);
    }
}
