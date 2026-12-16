package com.youzu.fts.auth;

import com.youzu.fts.common.ApiErrors;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextHolderFilter;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.csrf.CsrfException;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;

@Configuration
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
public class SecurityConfiguration {
    @Bean HttpSessionCsrfTokenRepository csrfRepository() { return new HttpSessionCsrfTokenRepository(); }
    @Bean HttpSessionSecurityContextRepository securityContextRepository() { return new HttpSessionSecurityContextRepository(); }
    @Bean SecurityFilterChain security(HttpSecurity http,AccountService accounts,ApiErrors errors,
                                     HttpSessionCsrfTokenRepository csrf,HttpSessionSecurityContextRepository contexts) throws Exception {
        return http
            .authorizeHttpRequests(auth->auth
                .requestMatchers(HttpMethod.GET,"/api/auth/csrf","/actuator/health","/actuator/health/**").permitAll()
                .requestMatchers(HttpMethod.POST,"/api/auth/login").permitAll()
                .requestMatchers("/error").permitAll().anyRequest().authenticated())
            .csrf(config->config.csrfTokenRepository(csrf).csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler()))
            .securityContext(config->config.securityContextRepository(contexts).requireExplicitSave(true))
            .requestCache(config->config.disable()).formLogin(config->config.disable()).httpBasic(config->config.disable()).logout(config->config.disable())
            .exceptionHandling(config->config
                .authenticationEntryPoint((request,response,error)->errors.write(response,401,"UNAUTHENTICATED","请先登录"))
                .accessDeniedHandler((request,response,error)->errors.write(response,403,
                    error instanceof CsrfException?"CSRF_INVALID":"FORBIDDEN",
                    error instanceof CsrfException?"安全令牌已失效，请刷新后重试":"您没有执行此操作的权限")))
            .addFilterAfter(new SessionValidityFilter(accounts),SecurityContextHolderFilter.class)
            .build();
    }
}
