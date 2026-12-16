package com.youzu.fts.jobs;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.UUID;
import java.util.function.Supplier;

public final class JobContext {
    private final JobQueue queue;
    private final UUID jobId,resourceId,ownerId;
    private final String leaseOwner;
    private final int attempt;
    private final boolean exhausted;
    private final JsonNode initialCheckpoint;
    JobContext(JobQueue queue,UUID jobId,UUID resourceId,UUID ownerId,String leaseOwner,int attempt,JsonNode checkpoint,boolean exhausted){this.queue=queue;this.jobId=jobId;this.resourceId=resourceId;this.ownerId=ownerId;this.leaseOwner=leaseOwner;this.attempt=attempt;this.initialCheckpoint=checkpoint;this.exhausted=exhausted;}
    public UUID jobId(){return jobId;} public UUID resourceId(){return resourceId;} public UUID ownerId(){return ownerId;}
    public String leaseOwner(){return leaseOwner;} public int attempt(){return attempt;} public JsonNode checkpoint(){return initialCheckpoint;}
    public boolean exhausted(){return exhausted;}
    public void heartbeat(){queue.heartbeat(this);} public void checkLease(){queue.checkLease(this,false);}
    public void checkpoint(JsonNode checkpoint){queue.checkpoint(this,checkpoint);}
    public <T>T inLeaseTransaction(Supplier<T> work){return queue.inLeaseTransaction(this,work);}
}
