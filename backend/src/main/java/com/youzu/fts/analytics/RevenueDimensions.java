package com.youzu.fts.analytics;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.datasets.DataQuery;
import java.util.List;
import java.util.Map;

/** Decode an internal PostgreSQL JSON tuple; never infer keys by splitting human labels. */
final class RevenueDimensions {
    private static final ObjectMapper JSON=new ObjectMapper();
    private RevenueDimensions() {}
    static void describe(List<Map<String,Object>> rows) {
        for(var row:rows) {
            try {
                var tuple=JSON.readTree((String)row.get("dimension"));
                String project=tuple.get(0).isNull()?null:tuple.get(0).asText();
                String region=tuple.get(1).isNull()?null:tuple.get(1).asText();
                row.put("dimension",(project==null?"未归属项目":project)+" / "+(region==null?"区域缺失":region));
                row.put("dimensionKey",tuple.toString());
                row.put("dimensionFilters",List.of(new DataQuery.Filter("projectName","eq",project),new DataQuery.Filter("mappedRegion","eq",region)));
            } catch(java.io.IOException error) { throw new IllegalStateException("Invalid internal project-region tuple",error); }
        }
    }
}
