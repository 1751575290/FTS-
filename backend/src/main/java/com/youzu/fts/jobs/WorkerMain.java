package com.youzu.fts.jobs;

import com.youzu.fts.FtsApplication;
import java.util.Map;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;

/** Optional classpath entry point; the same jar also accepts --spring.main.web-application-type=none. */
public final class WorkerMain {
    private WorkerMain() {}
    public static void main(String[] args){var application=new SpringApplication(FtsApplication.class);application.setWebApplicationType(WebApplicationType.NONE);application.setDefaultProperties(Map.of("fts.worker.enabled","true"));application.run(args);}
}
