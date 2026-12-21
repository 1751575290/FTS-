package com.youzu.fts.jobs;

import com.fasterxml.jackson.databind.JsonNode;
import com.youzu.fts.imports.ImportJson;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.function.Consumer;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class JobQueue {
    private final JdbcTemplate jdbc;private final ImportJson json;private final Clock clock;private final TransactionTemplate transaction;private final Duration lease;
    public JobQueue(JdbcTemplate jdbc,ImportJson json,Clock clock,PlatformTransactionManager manager,@Value("${fts.worker.lease-seconds:60}") int seconds){this.jdbc=jdbc;this.json=json;this.clock=clock;this.transaction=new TransactionTemplate(manager);this.lease=Duration.ofSeconds(Math.max(5,seconds));}
    public UUID enqueue(String type,UUID resourceId,UUID ownerId){UUID id=UUID.randomUUID();jdbc.update("INSERT INTO fts_job(id,type,resource_id,owner_id) VALUES (?,?,?,?) ON CONFLICT(type,resource_id) DO NOTHING",id,type,resourceId,ownerId);return jdbc.queryForObject("SELECT id FROM fts_job WHERE type=? AND resource_id=?",UUID.class,type,resourceId);}
    public JobContext claim(){return transaction.execute(status->{
        var rows=jdbc.queryForList("SELECT * FROM fts_job WHERE (status='QUEUED' AND available_at<=now()) OR (status='RUNNING' AND lease_until<now()) ORDER BY available_at,created_at,id FOR UPDATE SKIP LOCKED LIMIT 1");
        if(rows.isEmpty())return null;var row=rows.get(0);UUID id=(UUID)row.get("id");String owner=UUID.randomUUID().toString();boolean exhausted=((Number)row.get("attempts")).intValue()>=((Number)row.get("max_attempts")).intValue();int attempt=((Number)row.get("attempts")).intValue()+(exhausted?0:1);
        jdbc.update("UPDATE fts_job SET status='RUNNING',attempts=?,lease_owner=?,lease_until=?,updated_at=now() WHERE id=?",attempt,owner,Timestamp.from(clock.instant().plus(lease)),id);
        return new JobContext(this,id,(UUID)row.get("resource_id"),(UUID)row.get("owner_id"),owner,attempt,json.read(row.get("checkpoint")),exhausted);
    });}
    public String type(JobContext context){checkLease(context,false);return jdbc.queryForObject("SELECT type FROM fts_job WHERE id=?",String.class,context.jobId());}
    public void heartbeat(JobContext context){int count=jdbc.update("UPDATE fts_job SET lease_until=?,updated_at=now() WHERE id=? AND lease_owner=? AND status='RUNNING' AND lease_until>now()",Timestamp.from(clock.instant().plus(lease)),context.jobId(),context.leaseOwner());if(count!=1)throw new LeaseLostException();}
    void checkLease(JobContext context,boolean lock){var rows=jdbc.queryForList("SELECT id FROM fts_job WHERE id=? AND lease_owner=? AND status='RUNNING' AND lease_until>now()"+(lock?" FOR UPDATE":""),context.jobId(),context.leaseOwner());if(rows.isEmpty())throw new LeaseLostException();}
    public <T>T inLeaseTransaction(JobContext context,Supplier<T> work){return transaction.execute(status->{checkLease(context,true);T result=work.get();heartbeat(context);return result;});}
    void checkpoint(JobContext context,JsonNode checkpoint){inLeaseTransaction(context,()->{jdbc.update("UPDATE fts_job SET checkpoint=?::jsonb WHERE id=?",checkpoint.toString(),context.jobId());return null;});}
    public void succeeded(JobContext context){transaction.executeWithoutResult(status->{checkLease(context,true);jdbc.update("UPDATE fts_job SET status='SUCCEEDED',lease_owner=NULL,lease_until=NULL,error=NULL,updated_at=now() WHERE id=?",context.jobId());});}
    public void failed(JobContext context,Throwable failure){failed(context,failure,exhausted->{});}
    public void failed(JobContext context,Throwable failure,Consumer<Boolean> finalizeResource){transaction.executeWithoutResult(status->{checkLease(context,true);boolean exhausted=jdbc.queryForObject("SELECT attempts>=max_attempts FROM fts_job WHERE id=?",Boolean.class,context.jobId());finalizeResource.accept(exhausted);heartbeat(context);String message=failure.getClass().getSimpleName()+": 后台任务处理失败，可查看任务记录";jdbc.update("UPDATE fts_job SET status=CASE WHEN attempts>=max_attempts THEN 'FAILED' ELSE 'QUEUED' END,available_at=?,lease_owner=NULL,lease_until=NULL,error=?,updated_at=now() WHERE id=?",Timestamp.from(clock.instant().plusSeconds(2)),message,context.jobId());});}
    public void finalizationFailed(JobContext context){jdbc.update("UPDATE fts_job SET error='资源失败终结未完成，将恢复重试',updated_at=now() WHERE id=? AND lease_owner=? AND status='RUNNING' AND lease_until>now()",context.jobId(),context.leaseOwner());}
}
