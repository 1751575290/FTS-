package com.youzu.fts.auth;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {"server.servlet.session.cookie.secure=false", "fts.bootstrap.enabled=false", "fts.bootstrap.username=", "fts.bootstrap.password="})
class FoundationHttpIntegrationTest {
    @DynamicPropertySource
    static void postgres(DynamicPropertyRegistry properties) {
        String url = System.getenv().getOrDefault("FTS_TEST_DB_URL", "jdbc:postgresql://127.0.0.1:5432/fts_test");
        properties.add("spring.datasource.url", () -> url + (url.contains("?") ? "&" : "?") + "currentSchema=fts_foundation_test");
        properties.add("spring.datasource.username", () -> System.getenv().getOrDefault("FTS_TEST_DB_USER", "fts"));
        properties.add("spring.datasource.password", () -> System.getenv().getOrDefault("FTS_TEST_DB_PASSWORD", ""));
        properties.add("spring.flyway.schemas", () -> "fts_foundation_test");
        properties.add("spring.flyway.default-schema", () -> "fts_foundation_test");
    }
    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    static final String PASSWORD = "Synthetic-test-2026!";

    @BeforeEach void fixtures() {
        jdbc.execute("TRUNCATE fts_user,fts_company CASCADE");
        jdbc.update("INSERT INTO fts_company(id,name) VALUES ('COMPANY_A','合成甲公司'),('COMPANY_B','合成乙公司')");
        user("viewer-a", "VIEWER", "COMPANY_A", List.of("master"));
        user("viewer-b", "VIEWER", "COMPANY_B", List.of("master"));
        user("maintainer-a", "MAINTAINER", "COMPANY_A", List.of("master"));
        user("admin", "ADMIN", "COMPANY_A", List.of("master", "admin"));
    }
    private UUID user(String name,String role,String company,List<String> modules) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO fts_user(id,username,display_name,password_hash) VALUES (?,?,?,?)", id,name,name,new BCryptPasswordEncoder().encode(PASSWORD));
        jdbc.update("INSERT INTO fts_user_role VALUES (?,?)",id,role);
        jdbc.update("INSERT INTO fts_user_company VALUES (?,?)",id,company);
        modules.forEach(module -> jdbc.update("INSERT INTO fts_user_module VALUES (?,?)",id,module));
        return id;
    }

    // Removing the server-side company guard must fail this boundary test.
    @Test void sessionIncludesCurrentAuthorizedCompanyNamesWithoutMasterPermission() throws Exception {
        UUID id=user("finance-only","VIEWER","COMPANY_A",List.of("revenue"));
        Browser browser=new Browser();browser.csrf();
        var login=browser.send("POST","/auth/login",Map.of("username","finance-only","password",PASSWORD));
        assertThat(login.statusCode()).isEqualTo(200);
        var expected=mapper.valueToTree(List.of(Map.of("id","COMPANY_A","name","合成甲公司")));
        assertThat(mapper.readTree(login.body()).path("companies")).isEqualTo(expected);
        assertThat(mapper.readTree(login.body()).path("admin")).isEqualTo(mapper.valueToTree(false));
        assertThat(mapper.readTree(browser.get("/auth/me").body()).path("companies")).isEqualTo(expected);
        assertThat(browser.get("/master/companies").statusCode()).isEqualTo(403);
        jdbc.update("UPDATE fts_company SET name='合成甲公司新名称' WHERE id='COMPANY_A'");
        assertThat(mapper.readTree(browser.get("/auth/me").body()).path("companies").get(0).path("name").asText()).isEqualTo("合成甲公司新名称");
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=?",id);
        var revoked=mapper.readTree(browser.get("/auth/me").body());
        assertThat(revoked.path("companyIds")).isEmpty();
        assertThat(revoked.path("companies")).isEmpty();
        assertThat(new Browser().get("/auth/me").statusCode()).isEqualTo(401);
    }

    @Test void loginEnforcesCompanyScopeAndLogoutRevokesSession() throws Exception {
        Browser a = new Browser(); a.login("viewer-a");
        Browser b = new Browser(); b.login("viewer-b");
        assertThat(a.get("/master/accounts?companyId=COMPANY_A").statusCode()).isEqualTo(200);
        assertThat(b.get("/master/accounts?companyId=COMPANY_A").statusCode()).isEqualTo(403);
        assertThat(b.get("/master/accounts?companyId=COMPANY_B").statusCode()).isEqualTo(200);
        assertThat(a.send("POST","/auth/logout",Map.of()).statusCode()).isEqualTo(204);
        assertThat(a.get("/auth/me").statusCode()).isEqualTo(401);
    }

    // Disabling mutation CSRF or accepting an untrusted login would fail here.
    @Test void loginAndAuthenticatedMutationsRequireCsrf() throws Exception {
        Browser browser = new Browser();
        HttpResponse<String> missing=browser.raw("POST","/auth/login",Map.of("username","viewer-a","password",PASSWORD), false);
        assertThat(missing.statusCode()).isEqualTo(403);
        assertThat(mapper.readTree(missing.body()).path("code").asText()).isEqualTo("CSRF_INVALID");
        browser.login("admin");
        HttpResponse<String> rejected=browser.raw("POST","/admin/users",Map.of(),false);
        assertThat(rejected.statusCode()).isEqualTo(403);
        assertThat(mapper.readTree(rejected.body()).path("code").asText()).isEqualTo("CSRF_INVALID");
        browser.csrf="invalid-token";
        HttpResponse<String> stale=browser.send("POST","/admin/users",Map.of());
        assertThat(stale.statusCode()).isEqualTo(403);
        assertThat(mapper.readTree(stale.body()).path("code").asText()).isEqualTo("CSRF_INVALID");
        assertThat(browser.get("/auth/me").statusCode()).isEqualTo(200);
    }

    // Rewriting the old row or accepting a stale expectedVersion fails the independently checked history.
    @Test void masterRenameAppendsVersionAndRejectsStaleWrite() throws Exception {
        Browser browser = new Browser(); browser.login("maintainer-a");
        Map<String,Object> initial = Map.of("id","600101010101", "companyId","COMPANY_A", "name","五级费用", "data",Map.of("level",5,"parentId","6001010101"), "reason","初次录入");
        HttpResponse<String> created = browser.send("POST","/master/accounts",initial);
        assertThat(created.statusCode()).as(created.body()).isEqualTo(201);
        Map<String,Object> update = Map.of("companyId","COMPANY_A","name","五级研发费用","data",Map.of("level",5,"parentId","6001010101"),"reason","批准更名","expectedVersion",1);
        assertThat(browser.send("PUT","/master/accounts/600101010101",update).statusCode()).isEqualTo(200);
        assertThat(browser.send("PUT","/master/accounts/600101010101",update).statusCode()).isEqualTo(409);
        assertThat(jdbc.queryForList("SELECT name FROM fts_master_record WHERE type='accounts' ORDER BY version",String.class)).containsExactly("五级费用","五级研发费用");
        JsonNode rows = mapper.readTree(browser.get("/master/accounts?companyId=COMPANY_A").body());
        assertThat(rows.path("total").asInt()).isEqualTo(1);
        assertThat(rows.path("items").get(0).path("version").asInt()).isEqualTo(2);
        assertThat(rows.path("items").get(0).path("data").path("level").asInt()).isEqualTo(5);
        JsonNode history = mapper.readTree(browser.get("/master/accounts/600101010101/versions?companyId=COMPANY_A").body());
        assertThat(history.path("total").asInt()).isEqualTo(2);
        assertThat(history.path("items").get(0).path("name").asText()).isEqualTo("五级研发费用");
    }

    @Test void ruleChangesRetainPublishedConfigurationAndAudit() throws Exception {
        Browser browser = new Browser(); browser.login("maintainer-a");
        assertThat(browser.send("POST","/master/rules",Map.of("id","fx-policy","companyId","COMPANY_A","name","汇率口径","data",Map.of("status","PENDING","unit","待确认"),"reason","登记待确认口径")).statusCode()).isEqualTo(201);
        assertThat(browser.send("PUT","/master/rules/fx-policy",Map.of("companyId","COMPANY_A","name","汇率口径","data",Map.of("status","ACTIVE","unit","元"),"reason","审批确认","expectedVersion",1)).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForList("SELECT status FROM fts_rule_version ORDER BY version",String.class)).containsExactly("PENDING","ACTIVE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_audit_event WHERE action='MASTER_VERSION_CREATED'",Integer.class)).isEqualTo(2);
    }

    @Test void viewersCannotWriteAndModuleRevocationTakesEffectOnExistingSession() throws Exception {
        Browser viewer = new Browser(); viewer.login("viewer-a");
        assertThat(viewer.send("POST","/master/projects",Map.of("id","P1","companyId","COMPANY_A","name","项目","data",Map.of(),"reason","添加")).statusCode()).isEqualTo(403);
        jdbc.update("DELETE FROM fts_user_module WHERE user_id=(SELECT id FROM fts_user WHERE username='viewer-a') AND module='master'");
        assertThat(viewer.get("/master/projects?companyId=COMPANY_A").statusCode()).isEqualTo(403);
        assertThat(viewer.get("/admin/users").statusCode()).isEqualTo(403);
    }

    @Test void adminPasswordResetRevokesExistingSessionAndNeverReturnsSecrets() throws Exception {
        Browser viewer = new Browser(); viewer.login("viewer-a");
        Browser admin = new Browser(); admin.login("admin");
        String id = jdbc.queryForObject("SELECT id::text FROM fts_user WHERE username='viewer-a'",String.class);
        HttpResponse<String> updated = admin.send("PUT","/admin/users/"+id,Map.of("displayName","观察者","enabled",true,"roles",List.of("VIEWER"),"companyIds",List.of("COMPANY_A"),"modules",List.of("master"),"password","Replacement-test-2026!"));
        assertThat(updated.statusCode()).as(updated.body()).isEqualTo(200);
        assertThat(updated.body()).doesNotContain("password","hash","Replacement-test");
        assertThat(viewer.get("/auth/me").statusCode()).isEqualTo(401);
        assertThat(admin.get("/admin/users").body()).doesNotContain("password","hash");
    }

    @Test void disabledUsersAndInvalidPasswordsCannotAuthenticate() throws Exception {
        Browser browser = new Browser(); browser.csrf();
        assertThat(browser.send("POST","/auth/login",Map.of("username","viewer-a","password","incorrect")).statusCode()).isEqualTo(401);
        jdbc.update("UPDATE fts_user SET enabled=false WHERE username='viewer-a'");
        assertThat(browser.send("POST","/auth/login",Map.of("username","viewer-a","password",PASSWORD)).statusCode()).isEqualTo(401);
    }

    @Test void onlyAuthorizedCompaniesAppearWhenScopeIsOmitted() throws Exception {
        UUID author = jdbc.queryForObject("SELECT id FROM fts_user WHERE username='maintainer-a'",UUID.class);
        jdbc.update("INSERT INTO fts_master_record(id,type,record_id,company_id,version,name,reason,created_by) VALUES (?,'projects','P1','COMPANY_A',1,'可见项目','合成测试',?),(?,'projects','P2','COMPANY_B',1,'不可见项目','合成测试',?)",UUID.randomUUID(),author,UUID.randomUUID(),author);
        Browser browser = new Browser(); browser.login("viewer-a");
        JsonNode response=mapper.readTree(browser.get("/master/projects").body());
        assertThat(response.path("total").asInt()).isEqualTo(1);
        assertThat(response.path("items").get(0).path("companyId").asText()).isEqualTo("COMPANY_A");
        assertThat(browser.get("/master/projects/P2/versions?companyId=COMPANY_B").statusCode()).isEqualTo(403);
    }

    @Test void invalidMasterInputCreatesNoVersionAndCannotBypassCompanyScope() throws Exception {
        Browser browser=new Browser(); browser.login("maintainer-a");
        assertThat(browser.send("POST","/master/projects",Map.of("id","P1","companyId","COMPANY_A","name","项目","data",Map.of(),"reason","")).statusCode()).isEqualTo(400);
        assertThat(browser.send("POST","/master/projects",Map.of("id","P1","companyId","COMPANY_B","name","项目","data",Map.of(),"reason","添加")).statusCode()).isEqualTo(403);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_master_record",Integer.class)).isZero();
    }

    @Test void adminCreatesScopedUserAndCannotRemoveLastAdministrator() throws Exception {
        Browser admin=new Browser(); admin.login("admin");
        HttpResponse<String> created=admin.send("POST","/admin/users",Map.of("username","new-viewer","displayName","新观察者","enabled",true,"roles",List.of("VIEWER"),"companyIds",List.of("COMPANY_A"),"modules",List.of("master"),"password",PASSWORD));
        assertThat(created.statusCode()).as(created.body()).isEqualTo(201);
        Browser viewer=new Browser(); viewer.login("new-viewer");
        assertThat(viewer.get("/master/projects?companyId=COMPANY_A").statusCode()).isEqualTo(200);
        assertThat(viewer.get("/master/projects?companyId=COMPANY_B").statusCode()).isEqualTo(403);
        String id=jdbc.queryForObject("SELECT id::text FROM fts_user WHERE username='admin'",String.class);
        assertThat(admin.send("PUT","/admin/users/"+id,Map.of("displayName","管理员","enabled",false,"roles",List.of("ADMIN"),"companyIds",List.of("COMPANY_A"),"modules",List.of("admin","master"))).statusCode()).isEqualTo(409);
        assertThat(admin.get("/auth/me").statusCode()).isEqualTo(200);
    }

    @Test void repeatedInvalidPasswordsLockAccountWithoutAuthenticating() throws Exception {
        Browser browser=new Browser(); browser.csrf();
        for(int i=0;i<5;i++) assertThat(browser.send("POST","/auth/login",Map.of("username","viewer-a","password","incorrect")).statusCode()).isEqualTo(401);
        assertThat(browser.send("POST","/auth/login",Map.of("username","viewer-a","password",PASSWORD)).statusCode()).isEqualTo(401);
        assertThat(jdbc.queryForObject("SELECT locked_until > now() FROM fts_user WHERE username='viewer-a'",Boolean.class)).isTrue();
    }

    @Test void fiveLevelAccountTreeUsesCurrentParentsAndRejectsCycles() throws Exception {
        Browser browser=new Browser();browser.login("maintainer-a");
        String[] ids={"1000","100001","10000101","1000010101","100001010101"};
        for(int i=0;i<ids.length;i++) {
            Map<String,Object> data=i==0?Map.of("level",1):Map.of("level",i+1,"parentId",ids[i-1]);
            assertThat(browser.send("POST","/master/accounts",Map.of("id",ids[i],"companyId","COMPANY_A","name","合成科目"+(i+1),"data",data,"reason","构建五级科目")).statusCode()).isEqualTo(201);
        }
        JsonNode roots=mapper.readTree(browser.get("/master/accounts?companyId=COMPANY_A&rootsOnly=true").body());
        assertThat(roots.path("total").asInt()).isEqualTo(1);
        assertThat(roots.path("items").get(0).path("id").asText()).isEqualTo("1000");
        JsonNode children=mapper.readTree(browser.get("/master/accounts?companyId=COMPANY_A&parentId=1000010101").body());
        assertThat(children.path("total").asInt()).isEqualTo(1);
        assertThat(children.path("items").get(0).path("id").asText()).isEqualTo("100001010101");
        assertThat(browser.send("PUT","/master/accounts/1000",Map.of("companyId","COMPANY_A","name","根科目","data",Map.of("parentId","100001010101","level",1),"reason","不可形成循环","expectedVersion",1)).statusCode()).isEqualTo(422);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_master_record WHERE type='accounts'",Integer.class)).isEqualTo(5);
    }

    @Test void globalAuditRowsCannotExposeAnotherCompanyGrants() throws Exception {
        UUID other=jdbc.queryForObject("SELECT id FROM fts_user WHERE username='viewer-b'",UUID.class);
        jdbc.update("INSERT INTO fts_audit_event(id,actor_id,action,module,target_type,target_id,details) VALUES (?,?,'USER_CREATED','admin','user',?,?::jsonb)",UUID.randomUUID(),other,other.toString(),"{\"companyIds\":[\"COMPANY_B\"]}");
        Browser admin=new Browser();admin.login("admin");
        HttpResponse<String> audit=admin.get("/audit-events?action=USER_CREATED");
        assertThat(audit.statusCode()).isEqualTo(200);
        assertThat(mapper.readTree(audit.body()).path("total").asInt()).isZero();
        assertThat(audit.body()).doesNotContain("COMPANY_B");
    }

    @Test void removingCompanyGrantImmediatelyClosesExistingSessionScope() throws Exception {
        Browser viewer=new Browser();viewer.login("viewer-a");
        jdbc.update("DELETE FROM fts_user_company WHERE user_id=(SELECT id FROM fts_user WHERE username='viewer-a')");
        assertThat(viewer.get("/master/projects?companyId=COMPANY_A").statusCode()).isEqualTo(403);
        assertThat(mapper.readTree(viewer.get("/master/projects").body()).path("total").asInt()).isZero();
    }

    @Test void missingRequiredParametersUseContractErrorShape() throws Exception {
        Browser viewer=new Browser();viewer.login("viewer-a");
        HttpResponse<String> response=viewer.get("/master/projects/P1/versions");
        assertThat(response.statusCode()).isEqualTo(400);
        JsonNode error=mapper.readTree(response.body());
        assertThat(error.path("code").asText()).isEqualTo("INVALID_REQUEST");
        assertThat(error.path("traceId").asText()).isNotBlank();
    }

    @Test void limitedAdministratorCannotCreateUnassignedModuleGrants() throws Exception {
        user("limited-admin","ADMIN","COMPANY_A",List.of("admin"));
        Browser limited=new Browser();limited.login("limited-admin");
        assertThat(limited.get("/master/projects?companyId=COMPANY_A").statusCode()).isEqualTo(403);
        HttpResponse<String> rejected=limited.send("POST","/admin/users",Map.of("username","escalated-viewer","displayName","禁止越权创建","enabled",true,"roles",List.of("VIEWER"),"companyIds",List.of("COMPANY_A"),"modules",List.of("master"),"password",PASSWORD));
        assertThat(rejected.statusCode()).isEqualTo(403);
        assertThat(mapper.readTree(rejected.body()).path("code").asText()).isEqualTo("MODULE_FORBIDDEN");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_user WHERE username='escalated-viewer'",Integer.class)).isZero();
        assertThat(limited.send("POST","/admin/users",Map.of("username","permitted-viewer","displayName","允许范围内创建","enabled",true,"roles",List.of("VIEWER"),"companyIds",List.of("COMPANY_A"),"modules",List.of("admin"),"password",PASSWORD)).statusCode()).isEqualTo(201);
    }

    @Test void limitedAdministratorCannotExpandItsOwnModules() throws Exception {
        UUID id=user("limited-admin","ADMIN","COMPANY_A",List.of("admin"));
        Browser limited=new Browser();limited.login("limited-admin");
        assertThat(limited.send("PUT","/admin/users/"+id,Map.of("displayName","禁止自助扩权","enabled",true,"roles",List.of("ADMIN"),"companyIds",List.of("COMPANY_A"),"modules",List.of("admin","master"))).statusCode()).isEqualTo(403);
        assertThat(jdbc.queryForList("SELECT module FROM fts_user_module WHERE user_id=?",String.class,id)).containsExactly("admin");
        assertThat(jdbc.queryForObject("SELECT auth_version FROM fts_user WHERE id=?",Long.class,id)).isEqualTo(1L);
        limited.login("limited-admin");
        assertThat(limited.get("/master/projects?companyId=COMPANY_A").statusCode()).isEqualTo(403);
    }

    @ParameterizedTest @ValueSource(booleans={false,true})
    void limitedAdministratorCannotModifyOrResetAnOutOfModuleTarget(boolean resetPassword) throws Exception {
        user("limited-admin","ADMIN","COMPANY_A",List.of("admin"));
        UUID target=jdbc.queryForObject("SELECT id FROM fts_user WHERE username='viewer-a'",UUID.class);
        String originalHash=jdbc.queryForObject("SELECT password_hash FROM fts_user WHERE id=?",String.class,target);
        Browser limited=new Browser();limited.login("limited-admin");
        Map<String,Object> input=new LinkedHashMap<>(Map.of("displayName","禁止修改范围外账号","enabled",true,"roles",List.of("VIEWER"),"companyIds",List.of("COMPANY_A"),"modules",List.of("admin")));
        if(resetPassword) input.put("password","Rejected-reset-2026!");
        assertThat(limited.send("PUT","/admin/users/"+target,input).statusCode()).isEqualTo(403);
        assertThat(jdbc.queryForList("SELECT module FROM fts_user_module WHERE user_id=?",String.class,target)).containsExactly("master");
        assertThat(jdbc.queryForObject("SELECT display_name FROM fts_user WHERE id=?",String.class,target)).isEqualTo("viewer-a");
        assertThat(jdbc.queryForObject("SELECT auth_version FROM fts_user WHERE id=?",Long.class,target)).isEqualTo(1L);
        assertThat(jdbc.queryForObject("SELECT password_hash FROM fts_user WHERE id=?",String.class,target)).isEqualTo(originalHash);
    }

    @Test void administratorListAndTotalExcludeOutOfModuleTargets() throws Exception {
        user("limited-admin","ADMIN","COMPANY_A",List.of("admin"));
        user("admin-viewer","VIEWER","COMPANY_A",List.of("admin"));
        Browser limited=new Browser();limited.login("limited-admin");
        JsonNode result=mapper.readTree(limited.get("/admin/users?pageSize=1").body());
        assertThat(result.path("total").asInt()).isEqualTo(2);
        assertThat(result.path("items").size()).isEqualTo(1);
        assertThat(result.path("items").get(0).path("username").asText()).isEqualTo("admin-viewer");
        assertThat(limited.get("/admin/users").body()).doesNotContain("viewer-a","maintainer-a","master");
    }

    @Test void globalUserAuditRequiresHistoricalAndCurrentTargetModuleScope() throws Exception {
        UUID limitedId=user("limited-admin","ADMIN","COMPANY_A",List.of("admin"));
        UUID broader=jdbc.queryForObject("SELECT id FROM fts_user WHERE username='viewer-a'",UUID.class);
        UUID visible=UUID.randomUUID();
        jdbc.update("INSERT INTO fts_audit_event(id,actor_id,action,module,target_type,target_id,details) VALUES (?,?,'MODULE_SCOPE_PROBE','admin','user',?,?::jsonb)",UUID.randomUUID(),limitedId,limitedId.toString(),"{\"companyIds\":[\"COMPANY_A\"],\"modules\":[\"master\"]}");
        jdbc.update("INSERT INTO fts_audit_event(id,actor_id,action,module,target_type,target_id,details) VALUES (?,?,'MODULE_SCOPE_PROBE','admin','user',?,?::jsonb)",UUID.randomUUID(),limitedId,broader.toString(),"{\"companyIds\":[\"COMPANY_A\"],\"modules\":[\"admin\"]}");
        jdbc.update("INSERT INTO fts_audit_event(id,actor_id,action,module,target_type,target_id,details) VALUES (?,?,'MODULE_SCOPE_PROBE','admin','user',?,?::jsonb)",visible,limitedId,limitedId.toString(),"{\"companyIds\":[\"COMPANY_A\"],\"modules\":[\"admin\"]}");
        Browser limited=new Browser();limited.login("limited-admin");
        JsonNode result=mapper.readTree(limited.get("/audit-events?action=MODULE_SCOPE_PROBE").body());
        assertThat(result.path("total").asInt()).isEqualTo(1);
        assertThat(result.path("items").get(0).path("id").asText()).isEqualTo(visible.toString());
    }

    @ParameterizedTest @CsvSource({"POST,roles","POST,modules","PUT,roles","PUT,modules"})
    void nullGrantElementsReturnBadRequestWithoutChangingUsers(String method,String invalidField) throws Exception {
        UUID target=jdbc.queryForObject("SELECT id FROM fts_user WHERE username='viewer-a'",UUID.class);
        String originalHash=jdbc.queryForObject("SELECT password_hash FROM fts_user WHERE id=?",String.class,target);
        Browser admin=new Browser();admin.login("admin");
        Map<String,Object> input=new LinkedHashMap<>(Map.of("username","null-grant-user","displayName","无效授权输入","enabled",true,"roles",List.of("VIEWER"),"companyIds",List.of("COMPANY_A"),"modules",List.of("master"),"password",PASSWORD));
        input.put(invalidField,Collections.singletonList(null));
        HttpResponse<String> response=admin.send(method,method.equals("POST")?"/admin/users":"/admin/users/"+target,input);
        assertThat(response.statusCode()).isEqualTo(400);
        assertThat(mapper.readTree(response.body()).path("code").asText()).isIn("INVALID_INPUT","INVALID_GRANT");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_user",Integer.class)).isEqualTo(4);
        assertThat(jdbc.queryForList("SELECT module FROM fts_user_module WHERE user_id=?",String.class,target)).containsExactly("master");
        assertThat(jdbc.queryForList("SELECT role FROM fts_user_role WHERE user_id=?",String.class,target)).containsExactly("VIEWER");
        assertThat(jdbc.queryForObject("SELECT auth_version FROM fts_user WHERE id=?",Long.class,target)).isEqualTo(1L);
        assertThat(jdbc.queryForObject("SELECT password_hash FROM fts_user WHERE id=?",String.class,target)).isEqualTo(originalHash);
    }

    @Test void announcementDeliveryRetriesOnlyUnconfirmedGroups() {
        jdbc.execute("TRUNCATE fts_announcement CASCADE");
        String sql="select fts_pending_notifications('retry-v1','internal','public')::text";
        assertThat(jdbc.queryForObject(sql,String.class)).contains("INTERNAL","EXTERNAL");
        jdbc.update("update fts_announcement set internal_sent_at=now() where version='retry-v1'");
        assertThat(jdbc.queryForObject(sql,String.class)).contains("EXTERNAL","public").doesNotContain("INTERNAL","internal");
        jdbc.update("update fts_announcement set external_sent_at=now() where version='retry-v1'");
        assertThat(jdbc.queryForObject(sql,String.class)).isEqualTo("{}");
    }

    @Test void releaseInboxIsGlobalIdempotentAndReadPerUser() throws Exception {
        var path="/announcements";
        assertThat(new Browser().get(path).statusCode()).isEqualTo(401);
        jdbc.execute("TRUNCATE fts_announcement CASCADE");
        for(int i=0;i<2;i++)jdbc.queryForObject("select fts_publish_update(?,?)",Boolean.class,"test-v1","支持项目分析");
        Browser a=new Browser(),b=new Browser();
        a.login("viewer-a");b.login("viewer-b");
        var inbox=mapper.readTree(a.get(path).body());
        assertThat(inbox.path("unread").asInt()).isEqualTo(1);
        assertThat(inbox.at("/items/0/body").asText()).isEqualTo("支持项目分析");
        var mark=path+"/"+inbox.at("/items/0/id").asText()+"/read";
        assertThat(a.raw("POST",mark,null,false).statusCode()).isEqualTo(403);
        for(int i=0;i<2;i++)assertThat(a.send("POST",mark,null).statusCode()).isEqualTo(204);
        assertThat(mapper.readTree(a.get(path).body()).path("unread").asInt()).isZero();
        assertThat(mapper.readTree(b.get(path).body()).path("unread").asInt()).isEqualTo(1);
        jdbc.queryForObject("select fts_publish_update(?,?)",Boolean.class,"test-v2","新增排序");
        assertThat(mapper.readTree(a.get(path).body()).at("/items/0/version").asText()).isEqualTo("test-v2");
        assertThat(mapper.readTree(a.get(path).body()).path("unread").asInt()).isEqualTo(1);
    }

    private class Browser {
        final HttpClient client = HttpClient.newBuilder().cookieHandler(new CookieManager(null,CookiePolicy.ACCEPT_ALL)).connectTimeout(Duration.ofSeconds(5)).build();
        String csrf;
        void csrf() throws Exception {
            HttpResponse<String> response = get("/auth/csrf");
            assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
            csrf = mapper.readTree(response.body()).path("token").asText();
        }
        void login(String username) throws Exception {
            csrf();
            HttpResponse<String> response=send("POST","/auth/login",Map.of("username",username,"password",PASSWORD));
            assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
            csrf();
        }
        HttpResponse<String> get(String path) throws Exception { return raw("GET",path,null,false); }
        HttpResponse<String> send(String method,String path,Object body) throws Exception { return raw(method,path,body,true); }
        HttpResponse<String> raw(String method,String path,Object body,boolean withCsrf) throws Exception {
            HttpRequest.Builder request=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api"+path)).timeout(Duration.ofSeconds(10)).header("Content-Type","application/json");
            if(withCsrf && csrf!=null) request.header("X-CSRF-TOKEN",csrf);
            request.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)));
            return client.send(request.build(),HttpResponse.BodyHandlers.ofString());
        }
    }
}
