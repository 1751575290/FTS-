package com.youzu.fts.datasets;

import com.youzu.fts.auth.AccessPolicy;
import com.youzu.fts.common.ApiException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.web.bind.annotation.*;

/** Source observations only: no unapproved tax computation or cross-unit rollup. */
@RestController
@RequestMapping("/api/tax")
public class TaxDataController {
    private final QueryService queries;
    private final QueryScope scopes;
    private final AccessPolicy access;
    private final TaxSummary summary;
    public TaxDataController(QueryService queries,QueryScope scopes,AccessPolicy access,TaxSummary summary) {
        this.summary=summary;
        this.queries=queries;this.scopes=scopes;this.access=access;
    }
    @PostMapping("/{dataset}/query")
    public Map<String,Object> query(@PathVariable String dataset,@RequestBody DataQuery query) {
        if(!Set.of("tax_observation","tax_case").contains(dataset))
            throw new ApiException(400,"INVALID_TAX_DATASET","不支持的税务数据表");
        var owner=access.currentUser().id();
        var selection=scopes.resolveAs(owner,dataset,query,null);
        // Pin once so table, complete chart, drilldown and export refer to the same immutable facts.
        var versions=selection.versionIds();
        var result=new LinkedHashMap<>(queries.queryAs(owner,dataset,query,versions));
        long total=((Number)result.get("total")).longValue();
        boolean truncated=total>200;
        var chartRows=new ArrayList<Object>();
        if(!truncated) {
            for(int page=1;page<=Math.max(1,(total+99)/100);page++) {
                var all=new DataQuery(query.companyIds(),query.periodFrom(),query.periodTo(),query.currency(),
                    query.releaseId(),query.filters(),query.sort(),page,100,versions);
                chartRows.addAll((List<?>)queries.queryAs(owner,dataset,all,versions).get("items"));
            }
        }
        if(dataset.equals("tax_observation")) summary.append(result,selection,query);
        result.put("chartRows",chartRows);
        result.put("chartTruncated",truncated);
        result.put("versionIds",versions);
        result.put("dataMode","SOURCE_VALUES");
        return result;
    }
}
