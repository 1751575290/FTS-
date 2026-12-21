package com.youzu.fts.imports;

import com.youzu.fts.common.ApiException;
import java.io.InputStream;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Predicate;
import java.util.zip.ZipFile;
import org.apache.poi.openxml4j.opc.OPCPackage;
import org.apache.poi.openxml4j.opc.PackageAccess;
import org.apache.poi.openxml4j.util.ZipSecureFile;
import org.apache.poi.ss.util.CellReference;
import org.apache.poi.util.XMLHelper;
import org.apache.poi.xssf.eventusermodel.XSSFReader;
import org.apache.poi.xssf.model.SharedStrings;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.xml.sax.Attributes;
import org.xml.sax.InputSource;
import org.xml.sax.SAXException;
import org.xml.sax.helpers.DefaultHandler;

@Component
public class WorkbookRows {
    public record Cell(int column,String address,String type,String rawValue,String value,String formula,String cachedValue,Map<String,String> formulaAttributes) {}
    @FunctionalInterface public interface Consumer {void row(String sheet,int row,List<Cell> cells) throws Exception;}
    private final long expandedLimit;private final int dataRows;
    public WorkbookRows(@Value("${fts.import.max-expanded-bytes:1073741824}") long expandedLimit,@Value("${fts.import.max-data-rows:100000}") int dataRows){
        this.expandedLimit=expandedLimit;this.dataRows=dataRows;
        ZipSecureFile.setMaxEntrySize(expandedLimit);ZipSecureFile.setMinInflateRatio(0.001);
    }
    public void inspect(Path source) throws Exception {
        try(var archive=new ZipFile(source.toFile())) {
            long total=0;int entries=0;
            for(var iterator=archive.entries();iterator.hasMoreElements();) {var entry=iterator.nextElement();entries++;if(entry.getSize()<0 || entry.getSize()>expandedLimit || entries>1000)throw invalid("ZIP_LIMIT","工作簿压缩条目超出限制");total=Math.addExact(total,entry.getSize());if(total>expandedLimit)throw invalid("ZIP_LIMIT","工作簿展开后超出限制");if(entry.getName().equals("xl/sharedStrings.xml")&&entry.getSize()>64L*1024*1024)throw invalid("SHARED_STRINGS_LIMIT","共享字符串表超过64MiB限制");}
            if(archive.getEntry("xl/workbook.xml")==null)throw invalid("INVALID_XLSX","请上传固定模板XLSX文件");
        } catch(java.util.zip.ZipException error){throw invalid("INVALID_XLSX","文件不是有效XLSX工作簿");}
    }
    public List<String> read(Path source,Predicate<String> select,Consumer consumer) throws Exception {
        return read(source,select,name->name.equals("数据"),consumer);
    }
    public List<String> read(Path source,Predicate<String> select,Predicate<String> factSheet,Consumer consumer) throws Exception {
        inspect(source);List<String> names=new ArrayList<>();
        try(var pack=OPCPackage.open(source.toFile(),PackageAccess.READ)) {
            XSSFReader reader=new XSSFReader(pack);reader.setUseReadOnlySharedStringsTable(true);SharedStrings shared=reader.getSharedStringsTable();
            var sheets=(XSSFReader.SheetIterator)reader.getSheetsData();
            while(sheets.hasNext()) {try(InputStream input=sheets.next()) {String name=sheets.getSheetName();names.add(name);if(!select.test(name))continue;
                var parser=XMLHelper.newXMLReader();parser.setContentHandler(new SheetHandler(name,shared,consumer,factSheet.test(name)));parser.parse(new InputSource(input));
            }}
        } catch(SAXException error){if(error.getException() instanceof RuntimeException runtime)throw runtime;if(error.getCause() instanceof RuntimeException runtime)throw runtime;throw error;}
        return names;
    }
    private final class SheetHandler extends DefaultHandler {
        private final String sheet;private final SharedStrings shared;private final Consumer consumer;
        private int row,column;private String address,type,raw,formula;private Map<String,String> formulaAttributes;private List<Cell> cells;
        private String element;private final StringBuilder text=new StringBuilder(),inline=new StringBuilder();
        private int rows;
        private final boolean factSheet;
        SheetHandler(String sheet,SharedStrings shared,Consumer consumer,boolean factSheet){this.sheet=sheet;this.shared=shared;this.consumer=consumer;this.factSheet=factSheet;}
        @Override public void startElement(String uri,String local,String q,Attributes attrs) throws SAXException {
            switch(local) {
                case "row" -> {row=Integer.parseInt(attrs.getValue("r"));rows++;int maximum=factSheet?dataRows+1:sheet.equals("_fts_evidence")?1_048_576:sheet.equals("_fts_lineage")?dataRows+1:1000;if(row>maximum||rows>maximum)throw new SAXException(invalid("ROW_LIMIT","工作表行数超出限制"));cells=new ArrayList<>();}
                case "c" -> {address=attrs.getValue("r");column=CellReference.convertColStringToIndex(address.replaceAll("[0-9]", ""))+1;if(column>256)throw new SAXException(invalid("COLUMN_LIMIT","工作表列数超出256列限制"));type=attrs.getValue("t");if(type==null)type="n";raw=null;formula=null;formulaAttributes=new LinkedHashMap<>();inline.setLength(0);}
                case "v","t","f" -> {element=local;text.setLength(0);if(local.equals("f"))for(int i=0;i<attrs.getLength();i++)formulaAttributes.put(attrs.getQName(i),attrs.getValue(i));}
                default -> {}
            }
        }
        @Override public void characters(char[] chars,int start,int length) throws SAXException {if(element!=null){if(text.length()+length>1_000_000)throw new SAXException(invalid("CELL_LIMIT","单元格内容超出有界处理限制"));text.append(chars,start,length);}}
        @Override public void endElement(String uri,String local,String q) throws SAXException {
            switch(local) {
                case "v" -> {raw=text.toString();element=null;}
                case "f" -> {formula="="+text;element=null;}
                case "t" -> {inline.append(text);element=null;}
                case "c" -> {String value=raw;if(type.equals("s")&&raw!=null)value=shared.getItemAt(Integer.parseInt(raw)).getString();else if(type.equals("inlineStr"))value=inline.toString();else if(type.equals("b")&&raw!=null)value=raw.equals("1")?"true":"false";cells.add(new Cell(column,address,type,raw,value,formula,formula==null?null:value,formulaAttributes));}
                case "row" -> {try{consumer.row(sheet,row,List.copyOf(cells));}catch(Exception error){throw new SAXException(error);}}
                default -> {}
            }
        }
    }
    static ApiException invalid(String code,String message){return new ApiException(422,code,message);}
}
