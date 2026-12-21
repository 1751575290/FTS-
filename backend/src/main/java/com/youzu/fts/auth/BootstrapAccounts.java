package com.youzu.fts.auth;

import com.youzu.fts.common.AuditService;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFilePermissions;
import java.nio.file.attribute.AclFileAttributeView;
import java.nio.file.attribute.AclEntryPermission;
import java.nio.file.attribute.AclEntryType;
import java.nio.file.attribute.AclEntry;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
@ConditionalOnProperty(name="fts.bootstrap.enabled",havingValue="true",matchIfMissing=true)
public class BootstrapAccounts implements ApplicationRunner {
    private static final Logger log=LoggerFactory.getLogger(BootstrapAccounts.class);
    private final JdbcTemplate jdbc;
    private final PasswordEncoder encoder;
    private final TransactionTemplate transactions;
    private final AuditService audit;
    private final Environment environment;
    private final String configuredUsername;
    private final String configuredPassword;
    private final String displayName;
    private final String secretFile;
    public BootstrapAccounts(JdbcTemplate jdbc,PasswordEncoder encoder,TransactionTemplate transactions,AuditService audit,Environment environment,
        @Value("${fts.bootstrap.username:}") String username,@Value("${fts.bootstrap.password:}") String password,
        @Value("${fts.bootstrap.display-name:系统管理员}") String displayName,@Value("${fts.bootstrap.secret-file:./var/demo-admin-secret.txt}") String secretFile) {
        this.jdbc=jdbc;this.encoder=encoder;this.transactions=transactions;this.audit=audit;this.environment=environment;
        this.configuredUsername=username;this.configuredPassword=password;this.displayName=displayName;this.secretFile=secretFile;
    }
    @Override public void run(ApplicationArguments args) {
        transactions.executeWithoutResult(status->{
            jdbc.queryForObject("SELECT pg_advisory_xact_lock(920142)",Object.class);
            if(jdbc.queryForObject("SELECT count(*) FROM fts_user",Integer.class)>0) return;
            boolean demo=Arrays.asList(environment.getActiveProfiles()).contains("demo");
            String username=configuredUsername;String password=configuredPassword;
            if(demo && password.isBlank()) {
                if(username.isBlank()) username="admin";
                byte[] bytes=new byte[24];new SecureRandom().nextBytes(bytes);
                password=Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
                writeDemoSecret(username,password);
            }
            if(username.isBlank() || password.isBlank()) throw new IllegalStateException("Empty FTS database requires FTS_BOOTSTRAP_USERNAME and FTS_BOOTSTRAP_PASSWORD; no default password exists");
            AccountValidation.username(username);AccountValidation.password(password);
            UUID id=UUID.randomUUID();
            jdbc.update("INSERT INTO fts_user(id,username,display_name,password_hash) VALUES (?,?,?,?)",id,username,displayName,encoder.encode(password));
            jdbc.update("INSERT INTO fts_user_role(user_id,role) VALUES (?,'ADMIN')",id);
            AccountValidation.MODULES.forEach(module->jdbc.update("INSERT INTO fts_user_module(user_id,module) VALUES (?,?)",id,module));
            audit.append(id,"BOOTSTRAP_ADMIN_CREATED","admin",null,"user",id.toString(),Map.of("demo",demo));
        });
    }
    private void writeDemoSecret(String username,String password) {
        Path target=Path.of(secretFile).toAbsolutePath().normalize();
        try {
            Files.createDirectories(target.getParent());
            boolean posix=Files.getFileStore(target.getParent()).supportsFileAttributeView("posix");
            Path temporary=posix
                    ? Files.createTempFile(target.getParent(),".fts-bootstrap-",".secret",PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")))
                    : Files.createTempFile(target.getParent(),".fts-bootstrap-",".secret");
            try {
                if(!posix) {
                    // Restrict and verify the empty file before any secret is written on Windows.
                    var acl=Files.getFileAttributeView(temporary,AclFileAttributeView.class);
                    if(acl==null) throw new IOException("Owner-only file permissions unavailable");
                    // Elevated processes may create files owned by the Administrators group.
                    var user=new com.sun.security.auth.module.NTSystem();
                    var owner=temporary.getFileSystem().getUserPrincipalLookupService()
                            .lookupPrincipalByName(user.getDomain()+"\\"+user.getName());
                    if(owner instanceof java.nio.file.attribute.GroupPrincipal)
                        throw new IOException("The demo secret needs an individual file owner");
                    if(!owner.equals(acl.getOwner())) acl.setOwner(owner);
                    var entry=AclEntry.newBuilder().setType(AclEntryType.ALLOW).setPrincipal(owner)
                            .setPermissions(java.util.EnumSet.allOf(AclEntryPermission.class)).build();
                    acl.setAcl(java.util.List.of(entry));
                    var saved=acl.getAcl();
                    if(saved.size()!=1 || saved.getFirst().type()!=AclEntryType.ALLOW || !saved.getFirst().principal().equals(owner))
                        throw new IOException("Owner-only ACL could not be verified");
                }
                Files.writeString(temporary,"username="+username+"\npassword="+password+"\n");
                Files.move(temporary,target,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
            } finally { Files.deleteIfExists(temporary); }
            log.info("Generated local demo administrator secret in protected file {}",target);
        } catch(IOException error) { throw new IllegalStateException("Cannot persist the protected demo administrator secret",error); }
    }
}
