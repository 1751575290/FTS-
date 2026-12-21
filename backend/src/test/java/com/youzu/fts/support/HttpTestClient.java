package com.youzu.fts.support;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;
import static org.assertj.core.api.Assertions.assertThat;

public final class HttpTestClient {
    private final String base;
    private final ObjectMapper mapper;
    private final HttpClient client=HttpClient.newBuilder().cookieHandler(new CookieManager(null,CookiePolicy.ACCEPT_ALL)).build();
    private String csrf;
    public HttpTestClient(int port,ObjectMapper mapper) { this.base="http://127.0.0.1:"+port+"/api"; this.mapper=mapper; }
    public void login(String username,String password) throws Exception {
        refreshCsrf(); var response=send("POST","/auth/login",Map.of("username",username,"password",password));
        assertThat(response.statusCode()).as(response.body()).isEqualTo(200); refreshCsrf();
    }
    public void refreshCsrf() throws Exception { csrf=json(send("GET","/auth/csrf",null)).path("token").asText(); }
    public HttpResponse<String> send(String method,String path,Object body) throws Exception {
        var request=HttpRequest.newBuilder(URI.create(base+path)).timeout(Duration.ofSeconds(20)).header("Content-Type","application/json");
        if(csrf!=null) request.header("X-CSRF-TOKEN",csrf);
        request.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)));
        return client.send(request.build(),HttpResponse.BodyHandlers.ofString());
    }
    public JsonNode json(HttpResponse<String> response) throws Exception { return mapper.readTree(response.body()); }
    public JsonNode ok(String method,String path,Object body) throws Exception {
        var response=send(method,path,body); assertThat(response.statusCode()).as(response.body()).isEqualTo(200); return json(response);
    }
}
