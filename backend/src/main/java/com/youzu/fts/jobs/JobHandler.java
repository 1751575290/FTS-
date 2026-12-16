package com.youzu.fts.jobs;

public interface JobHandler {
    String type();
    void handle(JobContext context) throws Exception;
    default void onFailure(JobContext context,Throwable failure,boolean exhausted) {}
}
