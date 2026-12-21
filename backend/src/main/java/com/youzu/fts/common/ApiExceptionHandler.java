package com.youzu.fts.common;

import jakarta.validation.ConstraintViolationException;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

@RestControllerAdvice
public class ApiExceptionHandler {
    private static final Logger log=LoggerFactory.getLogger(ApiExceptionHandler.class);
    private final ApiErrors errors;
    public ApiExceptionHandler(ApiErrors errors) { this.errors=errors; }
    @ExceptionHandler(ApiException.class) ResponseEntity<?> api(ApiException error) {
        return ResponseEntity.status(error.status()).body(errors.body(error.status(),error.code(),error.getMessage()));
    }
    @ExceptionHandler(MethodArgumentNotValidException.class) ResponseEntity<?> validation(MethodArgumentNotValidException error) {
        Map<String,Object> body=errors.body(400,"INVALID_INPUT","请检查输入字段");
        body.put("fieldErrors",error.getBindingResult().getFieldErrors().stream().collect(Collectors.toMap(e->e.getField(),e->e.getDefaultMessage()==null?"输入无效":e.getDefaultMessage(),(a,b)->a)));
        return ResponseEntity.badRequest().body(body);
    }
    @ExceptionHandler({HttpMessageNotReadableException.class,MethodArgumentTypeMismatchException.class,ConstraintViolationException.class})
    ResponseEntity<?> malformed(Exception error) { return ResponseEntity.badRequest().body(errors.body(400,"INVALID_INPUT","请求格式或字段类型无效")); }
    @ExceptionHandler(MissingServletRequestParameterException.class) ResponseEntity<?> missing(MissingServletRequestParameterException error) {
        return ResponseEntity.badRequest().body(errors.body(400,"INVALID_REQUEST","请求缺少必要参数"));
    }
    @ExceptionHandler(NoResourceFoundException.class) ResponseEntity<?> notFound(NoResourceFoundException error) {
        return ResponseEntity.status(404).body(errors.body(404,"RESOURCE_NOT_FOUND","请求的资源不存在"));
    }
    @ExceptionHandler(HttpRequestMethodNotSupportedException.class) ResponseEntity<?> method(HttpRequestMethodNotSupportedException error) {
        return ResponseEntity.status(405).body(errors.body(405,"METHOD_NOT_ALLOWED","此资源不支持该请求方法"));
    }
    @ExceptionHandler(DataIntegrityViolationException.class) ResponseEntity<?> conflict(DataIntegrityViolationException error) {
        return ResponseEntity.status(409).body(errors.body(409,"CONFLICT","记录已存在或引用状态发生变化，请刷新后重试"));
    }
    @ExceptionHandler(Exception.class) ResponseEntity<?> unexpected(Exception error) {
        var body=errors.body(500,"INTERNAL_ERROR","系统处理失败，请凭跟踪编号联系管理员");
        log.error("Unhandled request failure, traceId={}",body.get("traceId"),error);
        return ResponseEntity.status(500).body(body);
    }
}
