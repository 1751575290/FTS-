package com.youzu.fts.imports;

import com.youzu.fts.jobs.JobContext;
import com.youzu.fts.storage.SourceStorage;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.apache.poi.ss.usermodel.IndexedColors;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.xssf.streaming.SXSSFWorkbook;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class FeedbackWorkbook {
    private final WorkbookRows reader;private final SourceStorage storage;private final JdbcTemplate jdbc;private final int summaryRows;
    public FeedbackWorkbook(WorkbookRows reader,SourceStorage storage,JdbcTemplate jdbc,@Value("${fts.import.feedback-summary-rows:1048576}") int summaryRows){this.reader=reader;this.storage=storage;this.jdbc=jdbc;this.summaryRows=Math.min(1_048_576,Math.max(2,summaryRows));}
    public String create(Path source,JobContext context) throws Exception {
        Path output=storage.output("feedback",UUID.randomUUID());
        try(var book=new SXSSFWorkbook(100)) {
            book.setCompressTempFiles(true);var errorStyle=book.createCellStyle();errorStyle.setFillForegroundColor(IndexedColors.ROSE.getIndex());errorStyle.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            var annotations=new AnnotationWindow(context.resourceId());
            reader.read(source,name->true,(name,number,cells)->{
                if(number%250==0)context.checkLease();var sheet=book.getSheet(name);if(sheet==null)sheet=book.createSheet(name);var row=sheet.createRow(number-1);
                var marked=annotations.row(name,number);
                for(var sourceCell:cells){var cell=row.createCell(sourceCell.column()-1);String value=sourceCell.value();String note=marked.get(sourceCell.column());
                    if(value!=null&&value.length()<=32767)cell.setCellValue(value);else if(value!=null)note=(note==null?"":note+"\n")+"UNSUPPORTED_CELL_OUTPUT：完整值保留在原件与行证据，未截断。";
                    if(sourceCell.formula()!=null)note=(note==null?"":note+"\n")+"原始公式（仅证据，不执行）："+sourceCell.formula();
                    if(note!=null){cell.setCellStyle(errorStyle);var drawing=sheet.createDrawingPatriarch();var anchor=book.getCreationHelper().createClientAnchor();anchor.setCol1(cell.getColumnIndex());anchor.setCol2(cell.getColumnIndex()+3);anchor.setRow1(number-1);anchor.setRow2(number+3);var comment=drawing.createCellComment(anchor);comment.setString(book.getCreationHelper().createRichTextString(note.substring(0,Math.min(note.length(),32000))));comment.setAuthor("FTS");cell.setCellComment(comment);}
                }
                for(var entry:marked.entrySet())if(row.getCell(entry.getKey()-1)==null){var cell=row.createCell(entry.getKey()-1);cell.setCellValue("");cell.setCellStyle(errorStyle);var anchor=book.getCreationHelper().createClientAnchor();anchor.setCol1(entry.getKey()-1);anchor.setCol2(entry.getKey()+2);anchor.setRow1(number-1);anchor.setRow2(number+3);var comment=sheet.createDrawingPatriarch().createCellComment(anchor);comment.setString(book.getCreationHelper().createRichTextString(entry.getValue()));comment.setAuthor("FTS");cell.setCellComment(comment);}
            });
            int summaryNumber=1;var issues=summarySheet(book,summaryNumber);
            int index=1;String lastSheet="",lastCode="";int lastRow=-1,lastColumn=-1;
            while(true){context.checkLease();var page=jdbc.queryForList("SELECT * FROM fts_import_issue WHERE batch_id=? AND (sheet_name,row_number,column_number,code)>(?,?,?,?) ORDER BY sheet_name,row_number,column_number,code LIMIT 500",context.resourceId(),lastSheet,lastRow,lastColumn,lastCode);if(page.isEmpty())break;
                for(var issue:page){if(index==summaryRows){issues=summarySheet(book,++summaryNumber);index=1;}var row=issues.createRow(index++);String[] fields={"sheet_name","row_number","column_number","severity","code","field","source_value","message","suggestion"};for(int i=0;i<fields.length;i++){Object value=issue.get(fields[i]);if(value!=null){String text=String.valueOf(value);row.createCell(i).setCellValue(text.length()<=32767?text:"超长原值见原件与行证据");}}}
                var last=page.getLast();lastSheet=(String)last.get("sheet_name");lastRow=((Number)last.get("row_number")).intValue();lastColumn=((Number)last.get("column_number")).intValue();lastCode=(String)last.get("code");
            }
            appendFailedRows(book,context.resourceId(),context::checkLease);
            for(int i=0;i<book.getNumberOfSheets();i++)if(book.getSheetName(i).startsWith("_fts_"))book.setSheetHidden(i,true);
            context.checkLease();try(var stream=Files.newOutputStream(output)){book.write(stream);}storage.protect(output,false);return storage.key(output);
        } catch(Exception error){Files.deleteIfExists(output);throw error;}
    }
    private org.apache.poi.xssf.streaming.SXSSFSheet summarySheet(SXSSFWorkbook book,int number){String name="FTS校验问题"+(number==1?"":"_"+number);while(book.getSheet(name)!=null)name+="_";var sheet=book.createSheet(name);String[] labels={"工作表","原始行","原始列","级别","规则","字段","原值","原因","建议"};var header=sheet.createRow(0);for(int i=0;i<labels.length;i++)header.createCell(i).setCellValue(labels[i]);return sheet;}
    public void writeFailedRows(UUID batch,java.io.OutputStream output,Runnable authorize) throws Exception {
        authorize.run();
        try(var book=new SXSSFWorkbook(100)){
            book.setCompressTempFiles(true);
            appendFailedRows(book,batch,authorize);
            authorize.run();book.write(output);
        }
    }
    private void appendFailedRows(SXSSFWorkbook book,UUID batch,Runnable checkpoint) throws Exception {
        var mapper=new com.fasterxml.jackson.databind.ObjectMapper();
        var manifest=mapper.readTree(jdbc.queryForObject("SELECT t.manifest::text FROM fts_import_batch b JOIN fts_template t ON t.id=b.template_id WHERE b.id=?",String.class,batch));
        var fields=new java.util.ArrayList<String>();var labels=new java.util.ArrayList<String>();
        labels.add("来源工作表");labels.add("原始行号");
        for(var field:manifest.path("fields")){fields.add(field.path("key").asText());labels.add(field.path("label").asText()+" ["+field.path("key").asText()+"]");}
        for(String field:jdbc.queryForList("SELECT DISTINCT k FROM fts_import_row r CROSS JOIN LATERAL jsonb_object_keys(r.raw_values->'values') k WHERE r.batch_id=? AND r.has_errors ORDER BY k",String.class,batch)){
            if(!fields.contains(field)){fields.add(field);labels.add((field.matches("sourceC[0-9]+")?"原始第"+field.substring(7)+"列":"原始额外字段")+" ["+field+"]");}
        }
        labels.add("失败原因及修改建议");
        String lastSheet="";int lastRow=-1,index=1,number=0;org.apache.poi.xssf.streaming.SXSSFSheet sheet=null;
        while(true){
            checkpoint.run();
            var page=jdbc.queryForList("""
                SELECT r.sheet_name,r.row_number,r.raw_values->'values' AS source_values,
                  (SELECT string_agg(i.code||'：'||i.message||'；'||i.suggestion,E'\\n' ORDER BY i.column_number,i.code)
                   FROM fts_import_issue i WHERE i.batch_id=r.batch_id AND i.sheet_name=r.sheet_name AND i.row_number=r.row_number AND i.severity='ERROR') reasons
                FROM fts_import_row r WHERE r.batch_id=? AND r.has_errors AND (r.sheet_name,r.row_number)>(?,?) ORDER BY r.sheet_name,r.row_number LIMIT 500
                """,batch,lastSheet,lastRow);
            if(page.isEmpty())break;
            for(var record:page){
                if(sheet==null||index==summaryRows){String name="失败数据"+(++number==1?"":"_"+number);while(book.getSheet(name)!=null)name+="_";sheet=book.createSheet(name);var header=sheet.createRow(0);for(int i=0;i<labels.size();i++)header.createCell(i).setCellValue(labels.get(i));sheet.createFreezePane(2,1);index=1;}
                var source=mapper.readTree(record.get("source_values").toString());var row=sheet.createRow(index++);
                row.createCell(0).setCellValue(record.get("sheet_name").toString());row.createCell(1).setCellValue(record.get("row_number").toString());
                for(int i=0;i<fields.size();i++){var value=source.path(fields.get(i));if(!value.isNull()&&!value.isMissingNode())row.createCell(i+2).setCellValue(excelText(value.asText()));}
                row.createCell(fields.size()+2).setCellValue(excelText(String.valueOf(record.get("reasons"))));
            }
            var last=page.getLast();lastSheet=(String)last.get("sheet_name");lastRow=((Number)last.get("row_number")).intValue();
        }
    }
    private String excelText(String value){return value.length()<=32767?value:"超长内容见原件与校验问题页，未截断";}
    private final class AnnotationWindow {
        private final UUID batch;
        private String sheet;
        private int firstRow=-1;
        private Map<Integer,Map<Integer,String>> rows=Map.of();
        private AnnotationWindow(UUID batch){this.batch=batch;}
        private Map<Integer,String> row(String name,int row){
            int first=(row-1)/250*250+1;
            if(!name.equals(sheet)||first!=firstRow){sheet=name;firstRow=first;rows=new LinkedHashMap<>();
                for(var issue:jdbc.queryForList("SELECT row_number,column_number,code,message,suggestion FROM fts_import_issue WHERE batch_id=? AND sheet_name=? AND row_number>=? AND row_number<? ORDER BY row_number,column_number,code",batch,name,first,first+250)){
                    rows.computeIfAbsent(((Number)issue.get("row_number")).intValue(),key->new LinkedHashMap<>()).merge(Math.max(1,((Number)issue.get("column_number")).intValue()),issue.get("code")+"："+issue.get("message")+"；"+issue.get("suggestion"),(left,right)->left+"\n"+right);
                }
            }
            return rows.getOrDefault(row,Map.of());
        }
    }
}
