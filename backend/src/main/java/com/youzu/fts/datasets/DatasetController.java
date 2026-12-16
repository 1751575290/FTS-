package com.youzu.fts.datasets;

import com.youzu.fts.auth.AccessPolicy;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/datasets")
public class DatasetController {
    private final DatasetCatalog catalog;
    private final QueryService queries;
    private final AccessPolicy access;
    public DatasetController(DatasetCatalog catalog,QueryService queries,AccessPolicy access) { this.catalog=catalog;this.queries=queries;this.access=access; }
    @GetMapping public List<Map<String,Object>> catalog() {
        var user=access.currentUser();return catalog.datasets().stream().filter(d->user.modules().contains(d.module())).map(DatasetCatalog.Definition::summary).toList();
    }
    @PostMapping("/{dataset}/query") public Map<String,Object> query(@PathVariable String dataset,@RequestBody DataQuery query) { return queries.query(dataset,query); }
    @GetMapping("/{dataset}/rows/{id}/lineage") public Map<String,Object> lineage(@PathVariable String dataset,@PathVariable UUID id) { return queries.lineage(dataset,id); }
}
