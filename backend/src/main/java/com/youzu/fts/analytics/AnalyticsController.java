package com.youzu.fts.analytics;

import java.util.Map;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/analytics")
public class AnalyticsController {
    private final AnalyticsService service;
    private final ExpenseWorkspaceService expenses;
    public AnalyticsController(AnalyticsService service,ExpenseWorkspaceService expenses) { this.service=service;this.expenses=expenses; }
    @PostMapping("/expense/workspace") public Map<String,Object> expenses(@RequestBody ExpenseQuery query) {return expenses.query(query);}
    @PostMapping("/{module}/query") public Map<String,Object> query(@PathVariable String module,@RequestBody AnalyticsQuery query) { return service.query(module,query); }
}
