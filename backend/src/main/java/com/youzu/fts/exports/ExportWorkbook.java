package com.youzu.fts.exports;

import com.fasterxml.jackson.databind.JsonNode;
import com.youzu.fts.datasets.DataQuery;
import com.youzu.fts.datasets.DatasetCatalog;
import com.youzu.fts.datasets.QueryService;
import com.youzu.fts.jobs.JobContext;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.streaming.SXSSFWorkbook;
import org.springframework.stereotype.Component;

@Component
public class ExportWorkbook {
    private final QueryService queries;
    public ExportWorkbook(QueryService queries){this.queries=queries;}
    public long write(Path target,UUID owner,DatasetCatalog.Definition definition,DataQuery query,List<UUID> versions,JsonNode manifest,JobContext context)throws Exception{
        var workbook=new SXSSFWorkbook(100);workbook.setCompressTempFiles(true);
        try {
            var valueKeys=new ArrayList<String>();
            var headers=new ArrayList<String>();
            if(query.revenueSource()!=null) {
                String metric=query.revenueSource().metric();
                boolean derived="grossProfit".equals(metric) || "grossMargin".equals(metric);
                valueKeys.addAll(List.of("sourceKind","metricContribution"));
                headers.addAll(List.of("指标分类",derived?"毛利贡献":"计入金额"));
            }
            for(var field:definition.fields()) {
                String key=field.path("key").asText();
                valueKeys.add(key);
                headers.add(field.path("label").asText(key));
            }
            headers.addAll(List.of("来源记录ID","导入批次ID","来源工作表","原表行号"));
            Sheet[] data={newData(workbook,"数据明细",headers)};
            long[] written={0};
            int[] rowIndex={1},sheetNumber={1};
            Sheet notes=workbook.createSheet("导出说明");
            int note=0;
            note=note(notes,note,"数据集",definition.id());
            note=note(notes,note,"生成时间",manifest.path("createdAt").asText());
            note=note(notes,note,"数据版本",manifest.path("version").asText());
            note=note(notes,note,"筛选与排序",query.toString());
            note=note(notes,note,"币种与单位分组",manifest.path("totalsByCurrency").toString());
            note=note(notes,note,"固定版本清单",manifest.path("partitions").toString());
            if(query.revenueSource()!=null)
                note(notes,note,"指标贡献说明","指标分类取自已确认的规则。计入金额按报表方向计算，毛利贡献中成本已扣减。原表金额保留原值。");
            notes.setColumnWidth(0,22*256);
            notes.setColumnWidth(1,100*256);
            long count=queries.streamAs(owner,definition.id(),query,versions,row->{
                if(written[0]%500==0)context.checkLease();if(rowIndex[0]>=1_048_576){data[0].setAutoFilter(new CellRangeAddress(0,rowIndex[0]-1,0,headers.size()-1));data[0]=newData(workbook,"数据明细"+(++sheetNumber[0]),headers);rowIndex[0]=1;}
                var output=data[0].createRow(rowIndex[0]++);Map<?,?> values=(Map<?,?>)row.get("values");int column=0;
                for(String key:valueKeys){Object value=values.get(key);if(value!=null)output.createCell(column,CellType.STRING).setCellValue(value.toString());column++;}
                for(String key:List.of("id","batchId","sheet","row")){Object value=row.get(key);if(value!=null)output.createCell(column,CellType.STRING).setCellValue(value.toString());column++;}written[0]++;
            });
            data[0].setAutoFilter(new CellRangeAddress(0,rowIndex[0]-1,0,headers.size()-1));
            workbook.setSheetOrder("导出说明",workbook.getNumberOfSheets()-1);
            workbook.setActiveSheet(0);workbook.setSelectedTab(0);
            context.checkLease();try(var stream=Files.newOutputStream(target,StandardOpenOption.CREATE_NEW)){workbook.write(stream);}return count;
        }finally{try{workbook.close();}finally{workbook.dispose();}}
    }
    private static Sheet newData(SXSSFWorkbook workbook,String name,List<String> keys){Sheet sheet=workbook.createSheet(name);sheet.createFreezePane(0,1);var header=sheet.createRow(0);for(int index=0;index<keys.size();index++){header.createCell(index,CellType.STRING).setCellValue(keys.get(index));sheet.setColumnWidth(index,22*256);}return sheet;}
    private static int note(Sheet sheet,int row,String key,String value){
        int offset=0,part=1;
        do {
            int end=Math.min(offset+30_000,value.length());
            if(end<value.length() && Character.isHighSurrogate(value.charAt(end-1)) && Character.isLowSurrogate(value.charAt(end)))end--;
            var output=sheet.createRow(row++);
            output.createCell(0,CellType.STRING).setCellValue(value.length()>30_000?key+"（"+part+"）":key);
            output.createCell(1,CellType.STRING).setCellValue(value.substring(offset,end));
            offset=end;part++;
        }while(offset<value.length());
        return row;
    }
}
