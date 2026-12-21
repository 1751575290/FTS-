package com.youzu.fts.common;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ser.std.ToStringSerializer;
import java.io.IOException;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Clock;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.HealthIndicator;
import org.springframework.boot.autoconfigure.jackson.Jackson2ObjectMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

@Configuration
public class PlatformConfiguration {
    @Bean public Clock clock() { return Clock.systemUTC(); }
    @Bean public PasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(12); }
    @Bean public Jackson2ObjectMapperBuilderCustomizer decimalJson() {
        return builder -> builder.featuresToEnable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
            .serializerByType(BigDecimal.class, ToStringSerializer.instance);
    }
    @Bean(name = "storageRoot") public Path storageRoot(@Value("${fts.storage-root}") String configured) throws IOException {
        Path root = Path.of(configured).toAbsolutePath().normalize();
        Files.createDirectories(root);
        root = root.toRealPath();
        if (!Files.isDirectory(root) || !Files.isWritable(root)) throw new IOException("FTS storage root is not a writable directory");
        if (Files.getFileStore(root).supportsFileAttributeView("posix")) Files.setPosixFilePermissions(root, PosixFilePermissions.fromString("rwx------"));
        return root;
    }
    @Bean(name = "storageHealthIndicator") public HealthIndicator storageHealthIndicator(Path storageRoot) {
        return () -> Files.isDirectory(storageRoot) && Files.isWritable(storageRoot) ? Health.up().build() : Health.down().build();
    }
}
