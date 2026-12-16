package com.youzu.fts.common;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

@Component
public class ApiErrors {
    private final ObjectMapper mapper;
    public ApiErrors(ObjectMapper mapper) { this.mapper=mapper; }
    public Map<String,Object> body(int status,String code,String detail) {
        Map<String,Object> body=new LinkedHashMap<>();
        body.put("status",status); body.put("code",code);
        HttpStatus resolved=HttpStatus.resolve(status);
        body.put("title",resolved==null?"Error":resolved.getReasonPhrase());
        body.put("detail",detail); body.put("traceId",UUID.randomUUID().toString());
        return body;
    }
    public void write(HttpServletResponse response,int status,String code,String detail) throws IOException {
        response.setStatus(status); response.setContentType("application/problem+json"); response.setCharacterEncoding("UTF-8");
        mapper.writeValue(response.getOutputStream(),body(status,code,detail));
    }
}
