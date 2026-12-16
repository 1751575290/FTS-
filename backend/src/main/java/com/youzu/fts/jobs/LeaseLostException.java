package com.youzu.fts.jobs;

public class LeaseLostException extends RuntimeException {
    public LeaseLostException(){super("Durable job lease is no longer owned by this worker");}
}
