package com.youzu.fts.imports;

import java.io.InputStream;
import java.nio.file.Path;
import java.util.Set;
import java.util.zip.ZipFile;
import org.apache.poi.util.XMLHelper;
import org.xml.sax.Attributes;
import org.xml.sax.InputSource;
import org.xml.sax.helpers.DefaultHandler;

/** Non-cell content has no company declaration and is never inferred from its free text. */
final class WorkbookEvidence {
    private WorkbookEvidence() {}
    static boolean hasUnmappedFeatures(Path source) throws Exception {
        try(var zip=new ZipFile(source.toFile())) {
            for(var entries=zip.entries();entries.hasMoreElements();) {
                var entry=entries.nextElement();String name=entry.getName();
                if(name.startsWith("xl/comments")||name.startsWith("xl/threadedComments/")||name.startsWith("xl/drawings/")||name.startsWith("xl/media/")||name.startsWith("xl/embeddings/")||name.startsWith("xl/externalLinks/")||name.startsWith("customXml/")||name.equals("docProps/custom.xml")||name.endsWith("vbaProject.bin"))return true;
                if(name.matches("xl/worksheets/sheet[0-9]+\\.xml")||name.equals("xl/workbook.xml")||name.endsWith(".rels")) {
                    boolean[] extra={false};var parser=XMLHelper.newXMLReader();
                    parser.setContentHandler(new DefaultHandler(){@Override public void startElement(String uri,String local,String q,Attributes attributes){
                        if(Set.of("hyperlink","headerFooter","drawing","legacyDrawing","oleObject","control","definedName").contains(local)||local.equals("Relationship")&&"External".equals(attributes.getValue("TargetMode")))extra[0]=true;
                    }});
                    try(InputStream input=zip.getInputStream(entry)){parser.parse(new InputSource(input));}
                    if(extra[0])return true;
                }
            }
        }
        return false;
    }
}
