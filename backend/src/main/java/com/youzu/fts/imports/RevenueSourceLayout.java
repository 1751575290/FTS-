package com.youzu.fts.imports;

import com.fasterxml.jackson.databind.JsonNode;
import com.youzu.fts.datasets.DatasetCatalog.Definition;
import com.youzu.fts.jobs.JobContext;
import java.nio.file.Path;
import java.util.*;

/** Explicit revenue-v1 source layout only. No formula execution or company inference. */
final class RevenueSourceLayout {
    static boolean parse(Path source,Definition definition,WorkbookRows reader,ImportValidation validation,
                         ImportRows rows,JobContext context,JsonNode supplied,JsonNode snapshot) throws Exception {
        if(!definition.manifest().path("id").asText().equals("revenue_cost-v1"))return false;
        var sheets=reader.read(source,name->false,(sheet,row,cells)->{});
        if(sheets.contains("数据")||sheets.contains("_fts_metadata"))return false;
        var layout=definition.manifest().path("sourceLayouts").get(0);
        int ordinal=layout.path("sheetOrdinal").asInt();
        if(sheets.size()<ordinal)throw WorkbookRows.invalid("SOURCE_LAYOUT_MISMATCH","原始收入成本工作簿缺少已声明的主表；请使用对应原表或标准模板");
        String fact=sheets.get(ordinal-1);var headers=new ArrayList<String>();layout.path("headerSignature").forEach(v->headers.add(v.asText()));
        boolean[] header={false};int[] count={0};var seen=new HashSet<String>();var chunk=new ArrayList<ImportValidation.Row>(250);
        reader.read(source,fact::equals,fact::equals,(sheet,row,cells)->{
            if(row==1) {
                if(header[0]||!TemplateWorkbookLayout.literalRow(row,cells,headers))throw WorkbookRows.invalid("SOURCE_HEADER_MISMATCH","收入成本原始主表表头或列位置不匹配；请保留完整原始字段");
                header[0]=true;return;
            }
            if(cells.stream().noneMatch(c->ImportValidation.present(c.value())||c.formula()!=null))return;
            if(!header[0])throw WorkbookRows.invalid("SOURCE_HEADER_MISMATCH","原始主表缺少固定表头");
            count[0]++;
            var projected=new ArrayList<WorkbookRows.Cell>();var notices=new ArrayList<ImportValidation.Issue>();
            var raw=new LinkedHashMap<String,Object>();
            for(var cell:cells) {
                String field=cell.column()<=headers.size()?definition.fields().get(cell.column()-1).path("key").asText():"sourceC"+cell.column();
                raw.put(field,cell.value());
                if(cell.column()>headers.size()) {
                    if(ImportValidation.present(cell.value())||cell.formula()!=null)
                        ImportValidation.issue(notices,"UNMAPPED_COLUMN",sheet,row,cell.column(),field,field,cell.value(),"原始主表额外列有值或公式，未静默删除","核对固定来源字段后修订原表");
                    continue;
                }
                String value=cell.value();boolean missingOptional=false;
                if(field.equals("period")&&value!=null&&value.matches("\\d{6}"))value=value.substring(0,4)+"-"+value.substring(4);
                if(field.equals("counterpartyId")&&"N/A".equals(value))missingOptional=true;
                if(Set.of("mappedRelationship","mappedGameType","mappedRegion").contains(field)&&cell.type().equals("e"))missingOptional=true;
                if(missingOptional) {
                    value=null;
                    notices.add(new ImportValidation.Issue("WARNING","SOURCE_OPTIONAL_MISSING",sheet,row,cell.column(),field,definition.fields().get(cell.column()-1).path("label").asText(),cell.value(),"可选来源字段缺失，原始值与公式已保留；不自动填充映射","按已确认映射补充来源后重新上传"));
                }
                projected.add(new WorkbookRows.Cell(cell.column(),cell.address(),missingOptional?"n":cell.type(),cell.rawValue(),value,missingOptional?null:cell.formula(),cell.cachedValue(),cell.formulaAttributes()));
            }
            var defaults=((com.fasterxml.jackson.databind.node.ObjectNode)supplied).deepCopy();
            defaults.remove(List.of("companyId","reportingCompanyId"));
            // These defaults were explicitly confirmed for this source format; source fields remain separate.
            defaults.put("ledger","基准账簿");defaults.put("unit","元");defaults.put("amountCurrency","CNY");
            var validated=validation.validate(definition,sheet,row,projected,defaults,snapshot,Set.of(),seen);
            notices.addAll(validated.issues());
            chunk.add(new ImportValidation.Row(row,sheet,raw,validated.normalizedValues(),cells,List.copyOf(notices),validated.companyId(),validated.partition(),validated.hash()));
            if(chunk.size()==250){rows.append(context,chunk);chunk.clear();}
        });
        if(!header[0])throw WorkbookRows.invalid("SOURCE_HEADER_MISMATCH","原始主表缺少固定表头");
        if(count[0]==0)throw WorkbookRows.invalid("EMPTY_DATA","原始主表没有数据行，空文件不能清空现有版本");
        rows.append(context,chunk);
        return true;
    }
}
