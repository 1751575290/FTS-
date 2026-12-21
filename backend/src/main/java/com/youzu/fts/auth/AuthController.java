package com.youzu.fts.auth;

import com.youzu.fts.common.ApiException;
import com.youzu.fts.common.AuditService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.csrf.CsrfAuthenticationStrategy;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
public class AuthController {
    private final AccountService accounts;
    private final AccessPolicy access;
    private final AuditService audit;
    private final HttpSessionSecurityContextRepository contexts;
    private final HttpSessionCsrfTokenRepository csrf;
    public AuthController(AccountService accounts,AccessPolicy access,AuditService audit,HttpSessionSecurityContextRepository contexts,HttpSessionCsrfTokenRepository csrf) {
        this.accounts=accounts;this.access=access;this.audit=audit;this.contexts=contexts;this.csrf=csrf;
    }
    @GetMapping("/csrf") public Map<String,String> csrf(CsrfToken token) { return Map.of("token",token.getToken(),"headerName",token.getHeaderName()); }
    @GetMapping("/me") public SessionProfile me() { return accounts.profile(access.currentUser()); }
    @PostMapping("/login") public SessionProfile login(@Valid @RequestBody LoginInput input,HttpServletRequest request,HttpServletResponse response) {
        AccountRepository.Account account;
        try { account=accounts.authenticate(input.username(),input.password()); }
        catch(ApiException error) {
            audit.append(null,"LOGIN_FAILED","admin",null,"user",null,Map.of());
            throw error;
        }
        if(request.getSession(false)!=null) request.changeSessionId();
        else request.getSession(true);
        var authentication=UsernamePasswordAuthenticationToken.authenticated(new SessionPrincipal(account.user().id(),account.authVersion()),null,List.of());
        var context=SecurityContextHolder.createEmptyContext(); context.setAuthentication(authentication); SecurityContextHolder.setContext(context);
        new CsrfAuthenticationStrategy(csrf).onAuthentication(authentication,request,response);
        contexts.saveContext(context,request,response);
        audit.append(account.user().id(),"LOGIN_SUCCEEDED","admin",null,"user",account.user().id().toString(),Map.of());
        return accounts.profile(account.user());
    }
    @PostMapping("/logout") @ResponseStatus(HttpStatus.NO_CONTENT) public void logout(HttpServletRequest request) {
        var user=access.currentUser();
        audit.append(user.id(),"LOGOUT","admin",null,"user",user.id().toString(),Map.of());
        if(request.getSession(false)!=null) request.getSession(false).invalidate();
        SecurityContextHolder.clearContext();
    }
    public record LoginInput(@NotBlank @Size(max=80) String username,@NotBlank @Size(max=128) String password) { }
}
