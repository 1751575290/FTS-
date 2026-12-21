package com.youzu.fts.auth;

import com.youzu.fts.common.ApiException;
import com.youzu.fts.common.AuditService;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.nio.file.attribute.AclFileAttributeView;
import java.nio.file.attribute.AclEntryPermission;
import java.nio.file.attribute.AclEntryType;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionTemplate;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.NONE,properties={"fts.bootstrap.enabled=false","fts.worker.enabled=false"})
class BootstrapIntegrationTest {
    @DynamicPropertySource static void postgres(DynamicPropertyRegistry properties) {
        String url=System.getenv().getOrDefault("FTS_TEST_DB_URL","jdbc:postgresql://127.0.0.1:55432/fts_test");
        properties.add("spring.datasource.url",()->url+(url.contains("?")?"&":"?")+"currentSchema=fts_bootstrap_test");
        properties.add("spring.datasource.username",()->System.getenv().getOrDefault("FTS_TEST_DB_USER","fts"));
        properties.add("spring.datasource.password",()->System.getenv().getOrDefault("FTS_TEST_DB_PASSWORD",""));
        properties.add("spring.flyway.schemas",()->"fts_bootstrap_test");
        properties.add("spring.flyway.default-schema",()->"fts_bootstrap_test");
    }
    @Autowired JdbcTemplate jdbc;
    @Autowired PasswordEncoder encoder;
    @Autowired TransactionTemplate transactions;
    @Autowired AuditService audit;
    @Autowired AccountService accounts;
    @Autowired AccessPolicy access;
    @TempDir Path temporary;
    @BeforeEach void emptyDatabase() { jdbc.execute("TRUNCATE fts_user,fts_company CASCADE"); }
    private BootstrapAccounts bootstrap(String profile,String username,String password) {
        StandardEnvironment environment=new StandardEnvironment();environment.setActiveProfiles(profile);
        return new BootstrapAccounts(jdbc,encoder,transactions,audit,environment,username,password,"合成管理员",temporary.resolve("admin-secret.txt").toString());
    }
    @Test void emptyProductionDatabaseCannotCreateAnAccountWithoutExplicitSecret() {
        assertThatThrownBy(()->bootstrap("production","","").run(new DefaultApplicationArguments())).isInstanceOf(IllegalStateException.class);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_user",Integer.class)).isZero();
        assertThat(Files.exists(temporary.resolve("admin-secret.txt"))).isFalse();
    }
    @Test void demoCreatesProtectedRandomSecretAndRetainsExistingAccountOnRestart() throws Exception {
        var initializer=bootstrap("demo","","");initializer.run(new DefaultApplicationArguments());
        Path file=temporary.resolve("admin-secret.txt");String text=Files.readString(file);
        if(Files.getFileStore(file).supportsFileAttributeView("posix")) {
            assertThat(Files.getPosixFilePermissions(file)).isEqualTo(PosixFilePermissions.fromString("rw-------"));
        } else {
            var acl=Files.getFileAttributeView(file,AclFileAttributeView.class);
            var owner=Files.getOwner(file);
            assertThat(owner).isNotInstanceOf(java.nio.file.attribute.GroupPrincipal.class);
            assertThat(acl.getAcl()).singleElement().satisfies(entry->{
                assertThat(entry.type()).isEqualTo(AclEntryType.ALLOW);
                assertThat(entry.principal()).isEqualTo(owner);
                assertThat(entry.permissions()).contains(AclEntryPermission.READ_DATA,AclEntryPermission.WRITE_DATA);
            });
        }
        String secret=text.lines().filter(line->line.startsWith("password=")).findFirst().orElseThrow().substring(9);
        assertThat(secret).hasSizeGreaterThanOrEqualTo(24);
        var authenticated=accounts.authenticate("admin",secret);
        assertThat(authenticated.user().roles()).containsExactly("ADMIN");
        assertThat(authenticated.user().modules()).contains("master","imports","admin","releases");
        assertThat(authenticated.user().companyIds()).isEmpty();
        assertThat(jdbc.queryForObject("SELECT password_hash FROM fts_user",String.class)).isNotEqualTo(secret);
        initializer.run(new DefaultApplicationArguments());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fts_user",Integer.class)).isEqualTo(1);
        assertThat(Files.readString(file)).isEqualTo(text);
    }
    @Test void workerGrantChecksReloadAccountStateInsteadOfTrustingCapturedContext() {
        bootstrap("production","worker-admin","Synthetic-bootstrap-2026!").run(new DefaultApplicationArguments());
        UUID id=jdbc.queryForObject("SELECT id FROM fts_user",UUID.class);
        CurrentUser captured=accounts.loadCurrentUser(id);
        jdbc.update("DELETE FROM fts_user_module WHERE user_id=? AND module='master'",id);
        assertThatThrownBy(()->access.requireModule(captured,"master")).isInstanceOfSatisfying(ApiException.class,error->assertThat(error.status()).isEqualTo(403));
        jdbc.update("UPDATE fts_user SET enabled=false WHERE id=?",id);
        assertThatThrownBy(()->accounts.loadCurrentUser(id)).isInstanceOfSatisfying(ApiException.class,error->assertThat(error.status()).isEqualTo(401));
    }
}
