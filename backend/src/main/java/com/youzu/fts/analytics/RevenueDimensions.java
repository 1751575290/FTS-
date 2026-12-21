package com.youzu.fts.analytics;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.youzu.fts.datasets.DataQuery;
import java.util.List;
import java.util.Map;

/** Decode an internal PostgreSQL JSON tuple; never infer keys by splitting human labels. */
final class RevenueDimensions {
    private static final ObjectMapper JSON=new ObjectMapper();
    private RevenueDimensions() {}
    static void describe(List<Map<String,Object>> rows,boolean merged,Map<String,String> labels) {
        for(var row:rows) {
            try {
                String raw=(String)row.get("dimension");
                var tuple=merged?null:JSON.readTree(raw);
                String code=merged?raw:tuple.get(0).isNull()?null:tuple.get(0).asText();
                String region=merged?null:tuple.get(1).isNull()?null:tuple.get(1).asText();
                String label=code==null?"项目编码缺失":labels.getOrDefault(code,code);
                if(label==null || label.isBlank())label=code;
                row.put("dimension",merged?(code==null?null:label):label+" / "+(region==null?"区域缺失":region));
                row.put("dimensionKey",merged?JSON.writeValueAsString(java.util.Collections.singletonList(code)):tuple.toString());
                row.put("projectGroup",code==null?null:code.substring(0,Math.min(5,code.length())));
                if(!merged)row.put("projectId",code);
                row.put("dimensionFilters",merged?List.of(new DataQuery.Filter("projectGroup","eq",code)):
                    List.of(new DataQuery.Filter("projectCode","eq",code),new DataQuery.Filter("mappedRegion","eq",region)));
            } catch(java.io.IOException error) { throw new IllegalStateException("Invalid internal project-region tuple",error); }
        }
    }
}
