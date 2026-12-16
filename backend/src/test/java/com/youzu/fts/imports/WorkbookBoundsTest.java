package com.youzu.fts.imports;

import com.youzu.fts.common.ApiException;
import com.youzu.fts.storage.SourceStorage;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class WorkbookBoundsTest {
    @TempDir Path root;

    @Test void uploadBoundRejectsEmptyOrOversizedFilesAndCleansTemporaryData() throws Exception {
        SourceStorage storage=new SourceStorage(root.toRealPath());
        assertCode("EMPTY_FILE",()->storage.save(new ByteArrayInputStream(new byte[0]),UUID.randomUUID()));
        try(var tooLarge=new InputStream(){long remaining=SourceStorage.MAX_UPLOAD_BYTES+1;public int read(){return remaining-->0?0:-1;}public int read(byte[] b,int off,int len){if(remaining<=0)return -1;int n=(int)Math.min(remaining,len);remaining-=n;return n;}}){assertCode("FILE_TOO_LARGE",()->storage.save(tooLarge,UUID.randomUUID()));}
        try(var files=Files.list(root.resolve("source"))){assertThat(files.toList()).isEmpty();}
    }

    @Test void generatedStorageKeysAndSymlinksCannotEscapeRoot() throws Exception {
        SourceStorage storage=new SourceStorage(root.toRealPath());Path outside=Files.createTempFile("fts-synthetic-outside-",".xlsx");
        try{assertCode("FILE_NOT_FOUND",()->storage.load("../"+outside.getFileName()));Files.createDirectories(root.resolve("source"));String key="source/"+UUID.randomUUID()+".xlsx";Files.createSymbolicLink(root.resolve(key),outside);assertCode("FILE_NOT_FOUND",()->storage.load(key));}
        finally{Files.deleteIfExists(outside);}
    }

    @Test void invalidZipExpandedSizeRowsAndColumnsAreBounded() throws Exception {
        Path invalid=root.resolve("invalid.xlsx");Files.writeString(invalid,"synthetic non-xlsx");assertCode("INVALID_XLSX",()->new WorkbookRows(1024*1024,100).inspect(invalid));
        Path normal=workbook(2,1);assertCode("ZIP_LIMIT",()->new WorkbookRows(100,100).inspect(normal));
        assertCode("ROW_LIMIT",()->new WorkbookRows(1024*1024,1).read(normal,name->true,(sheet,row,cells)->{}));
        Path wide=workbook(1,257);assertCode("COLUMN_LIMIT",()->new WorkbookRows(1024*1024,100).read(wide,name->true,(sheet,row,cells)->{}));
    }

    @Test void sharedStringTableHasExplicitBoundBeforePoiAllocatesIt() throws Exception {
        Path large=root.resolve("large-shared.xlsx");
        try(var zip=new ZipOutputStream(Files.newOutputStream(large))){zip.putNextEntry(new ZipEntry("xl/workbook.xml"));zip.write("synthetic".getBytes(java.nio.charset.StandardCharsets.UTF_8));zip.closeEntry();zip.putNextEntry(new ZipEntry("xl/sharedStrings.xml"));byte[] chunk=new byte[64*1024];for(int i=0;i<1024;i++)zip.write(chunk);zip.write(0);zip.closeEntry();}
        assertCode("SHARED_STRINGS_LIMIT",()->new WorkbookRows(128L*1024*1024,100).inspect(large));
    }

    Path workbook(int rows,int columns) throws Exception {Path path=root.resolve(UUID.randomUUID()+".xlsx");try(var book=new XSSFWorkbook();var out=Files.newOutputStream(path)){var data=book.createSheet("数据");for(int i=0;i<=rows;i++)data.createRow(i).createCell(columns-1).setCellValue("synthetic");book.write(out);}return path;}
    void assertCode(String code,org.assertj.core.api.ThrowableAssert.ThrowingCallable action){assertThatThrownBy(action).isInstanceOfSatisfying(ApiException.class,error->assertThat(error.code()).isEqualTo(code));}
}
