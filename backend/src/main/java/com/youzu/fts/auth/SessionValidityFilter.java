package com.youzu.fts.auth;

import com.youzu.fts.common.ApiException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

final class SessionValidityFilter extends OncePerRequestFilter {
    private final AccountService accounts;
    SessionValidityFilter(AccountService accounts) { this.accounts=accounts; }
    @Override protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,FilterChain chain) throws ServletException,IOException {
        var auth=SecurityContextHolder.getContext().getAuthentication();
        if(auth!=null && auth.getPrincipal() instanceof SessionPrincipal principal) {
            try { accounts.loadSessionUser(principal); }
            catch(ApiException invalid) {
                SecurityContextHolder.clearContext();
                var session=request.getSession(false);
                if(session!=null) session.invalidate();
            }
        }
        chain.doFilter(request,response);
    }
}
