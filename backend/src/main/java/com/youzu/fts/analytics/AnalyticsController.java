package com.youzu.fts.analytics;

import java.util.Map;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/analytics")
public class AnalyticsController {
    private final AnalyticsService service;
    public AnalyticsController(AnalyticsService service) { this.service=service; }
    @PostMapping("/{module}/query") public Map<String,Object> query(@PathVariable String module,@RequestBody AnalyticsQuery query) { return service.query(module,query); }
}
