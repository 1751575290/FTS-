package com.youzu.fts.imports;

import com.fasterxml.jackson.databind.JsonNode;
import com.youzu.fts.datasets.DatasetCatalog.Definition;
import com.youzu.fts.jobs.JobContext;
import java.nio.file.Path;
import java.util.*;

/** Exact 29-column source format; formulas are evidence, never executed. */
final class ExpenseSourceLayout {
    static boolean parse(Path source,Definition definition,WorkbookRows reader,ImportValidation validation,
                         ImportRows rows,JobContext context,JsonNode supplied,JsonNode snapshot) throws Exception {
        if(!definition.manifest().path("id").asText().equals("expense-v1"))return false;
        var sheets=reader.read(source,name->false,(sheet,row,cells)->{});
        if(sheets.contains("数据") || sheets.contains("_fts_metadata"))return false;
        if(sheets.size()!=1)throw WorkbookRows.invalid("SOURCE_LAYOUT_MISMATCH","费用原表须为完整单表格式，其他格式请使用标准模板");
        var signature=definition.manifest().path("sourceLayouts").get(0).path("headerSignature");var headers=new ArrayList<String>();signature.forEach(v->headers.add(v.asText()));
        String fact=sheets.getFirst();boolean[] header={false},total={false};int[] count={0};var seen=new HashSet<String>();var chunk=new ArrayList<ImportValidation.Row>(250);
        reader.read(source,fact::equals,fact::equals,(sheet,row,cells)->{
            if(row==1){if(!TemplateWorkbookLayout.literalRow(row,cells,headers))throw WorkbookRows.invalid("SOURCE_HEADER_MISMATCH","费用原表表头或列位置不匹配，请保留全部29列");header[0]=true;return;}
            var populated=cells.stream().filter(c->ImportValidation.present(c.value()) || c.formula()!=null).toList();if(populated.isEmpty())return;
            if(!header[0])throw WorkbookRows.invalid("SOURCE_HEADER_MISMATCH","费用原表缺少固定表头");
            if(total[0])throw WorkbookRows.invalid("SOURCE_TOTAL_POSITION","合计行后仍有数据，请核对原表结构");
            if(row==count[0]+2 && count[0]>0 && populated.size()==2 && populated.stream().allMatch(c->Set.of(27,28).contains(c.column()) && ((c.column()==27?"=SUM(AA2:AA":"=SUM(AB2:AB")+(row-1)+")").equalsIgnoreCase(c.formula()))) {total[0]=true;return;}
            count[0]++;var projected=new ArrayList<WorkbookRows.Cell>();var raw=new LinkedHashMap<String,Object>();var issues=new ArrayList<ImportValidation.Issue>();
            for(var cell:cells) {
                String field=cell.column()<=29?definition.fields().get(cell.column()-1).path("key").asText():"sourceC"+cell.column();raw.put(field,cell.value());
                if(cell.column()>29){if(ImportValidation.present(cell.value()) || cell.formula()!=null)ImportValidation.issue(issues,"UNMAPPED_COLUMN",sheet,row,cell.column(),field,field,cell.value(),"原表有额外字段，未静默删除","保留29列固定格式");continue;}
                String value=cell.value();if(field.equals("period") && value!=null && value.matches("\\d{4}\\.\\d{2}"))value=value.replace('.','-');
                projected.add(new WorkbookRows.Cell(cell.column(),cell.address(),cell.type(),cell.rawValue(),value,cell.formula(),cell.cachedValue(),cell.formulaAttributes()));
            }
            var defaults=((com.fasterxml.jackson.databind.node.ObjectNode)supplied).deepCopy();defaults.remove(List.of("companyId","reportingCompanyId"));
            // Confirmed by the user for this exact workbook format.
            defaults.put("ledger","基准账簿");defaults.put("unit","元");defaults.put("amountCurrency","CNY");
            var validated=validation.validate(definition,sheet,row,projected,defaults,snapshot,Set.of(),seen);issues.addAll(validated.issues());
            chunk.add(new ImportValidation.Row(row,sheet,raw,validated.normalizedValues(),cells,List.copyOf(issues),validated.companyId(),validated.partition(),validated.hash()));
            if(chunk.size()==250){rows.append(context,chunk);chunk.clear();}
        });
        if(!header[0] || count[0]==0)throw WorkbookRows.invalid("EMPTY_DATA","费用原表没有有效数据区，不能清空现有数据");
        rows.append(context,chunk);return true;
    }
}
