package com.youzu.fts.imports;

import com.youzu.fts.common.Paging;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/imports")
public class ImportController {
    private final ImportService imports;private final ImportApplyService apply;private final ImportReviewService review;private final ImportPreviewService preview;private final FeedbackWorkbook feedback;
    public ImportController(ImportService imports,ImportApplyService apply,ImportReviewService review,ImportPreviewService preview,FeedbackWorkbook feedback){this.imports=imports;this.apply=apply;this.review=review;this.preview=preview;this.feedback=feedback;}
    @PostMapping public ResponseEntity<?> upload(@RequestParam MultipartFile file,@RequestParam String templateId,@RequestParam int templateVersion,
        @RequestParam(required=false) String companyId,@RequestParam(required=false) String period,@RequestParam(required=false) UUID revisionOf,
        @RequestHeader(value="Idempotency-Key",required=false) String key,@RequestParam(defaultValue="false") boolean autoApplyNew) throws Exception{
        return ResponseEntity.accepted().body(imports.upload(file,templateId,templateVersion,companyId,period,revisionOf,key,autoApplyNew));
    }
    @GetMapping public Object list(@RequestParam(required=false) String status,@RequestParam(required=false) String module,@RequestParam(required=false) String templateId,@RequestParam(required=false) String companyId,@RequestParam(required=false) String period,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="50") int pageSize){return imports.list(status,module,templateId,companyId,period,new Paging(page,pageSize));}
    @GetMapping("/{id}") public Object detail(@PathVariable UUID id){return imports.detail(id);}
    public record ApplyRequest(String expectedRevision,boolean overwriteConfirmed) {}
    public record ReturnRequest(String reason) {}
    @PostMapping("/{id}/return") public Object returnBatch(@PathVariable UUID id,@RequestBody ReturnRequest request){return review.returnBatch(id,request.reason());}
    @PostMapping("/{id}/apply") public Object apply(@PathVariable UUID id,@RequestBody ApplyRequest request){return apply.apply(id,request.expectedRevision(),request.overwriteConfirmed());}
    @GetMapping("/{id}/preview") public Object preview(@PathVariable UUID id,@RequestParam(required=false) String sheet,@RequestParam(required=false) Integer row,@RequestParam(required=false) String result,@RequestParam(required=false) String change,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="50") int pageSize){return preview.preview(id,sheet,row,result,change,new Paging(page,pageSize));}
    @GetMapping("/{id}/existing") public Object existing(@PathVariable UUID id,@RequestParam(required=false) String partition,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="50") int pageSize){return preview.existing(id,partition,new Paging(page,pageSize));}
    @GetMapping("/{id}/issues") public Object issues(@PathVariable UUID id,@RequestParam(required=false) String severity,@RequestParam(required=false) String code,@RequestParam(required=false) String sheet,@RequestParam(required=false) Integer row,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="50") int pageSize){return imports.issues(id,severity,code,sheet,row,new Paging(page,pageSize));}
    @GetMapping("/{id}/source") public ResponseEntity<?> source(@PathVariable UUID id) throws Exception{return file(id,false);}
    @GetMapping("/{id}/feedback") public ResponseEntity<?> feedback(@PathVariable UUID id) throws Exception{return file(id,true);}
    @GetMapping("/{id}/failures") public void failedRows(@PathVariable UUID id,jakarta.servlet.http.HttpServletResponse response) throws Exception {
        var batch=imports.authorized(id,true);
        if(((Number)batch.get("error_rows")).longValue()==0)throw new com.youzu.fts.common.ApiException(404,"NO_FAILED_ROWS","当前批次没有可下载的失败条目，请查看校验问题");
        response.setContentType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION,ContentDisposition.attachment().filename("失败数据与原因.xlsx",StandardCharsets.UTF_8).build().toString());
        feedback.writeFailedRows(id,response.getOutputStream(),()->imports.authorized(id,true));
    }
    private ResponseEntity<?> file(UUID id,boolean feedback) throws Exception{var path=imports.download(id,feedback);return ResponseEntity.ok().contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).header(HttpHeaders.CONTENT_DISPOSITION,ContentDisposition.attachment().filename(feedback?"校验反馈.xlsx":"来源文件.xlsx",StandardCharsets.UTF_8).build().toString()).body(new FileSystemResource(path));}
}
