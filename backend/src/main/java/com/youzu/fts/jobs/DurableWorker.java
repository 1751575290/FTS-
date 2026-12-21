package com.youzu.fts.jobs;

import jakarta.annotation.PreDestroy;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name="fts.worker.enabled",havingValue="true")
public class DurableWorker implements ApplicationRunner {
    private static final Logger LOG=LoggerFactory.getLogger(DurableWorker.class);
    private final JobQueue queue;private final Map<String,JobHandler> handlers;private final long delay;
    private final ScheduledExecutorService runner=Executors.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("fts-worker-").factory());
    private final ScheduledExecutorService heartbeats=Executors.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("fts-heartbeat-").factory());
    public DurableWorker(JobQueue queue,List<JobHandler> handlers,@Value("${fts.worker.poll-delay-ms:1000}") long delay){this.queue=queue;this.handlers=handlers.stream().collect(Collectors.toMap(JobHandler::type,Function.identity()));this.delay=Math.max(50,delay);}
    @Override public void run(ApplicationArguments args){runner.scheduleWithFixedDelay(this::poll,delay,delay,TimeUnit.MILLISECONDS);}
    public void poll(){JobContext context=null;JobHandler handler=null;java.util.concurrent.ScheduledFuture<?> heartbeat=null;try{
        context=queue.claim();if(context==null)return;JobContext claimed=context;heartbeat=heartbeats.scheduleWithFixedDelay(()->{try{claimed.heartbeat();}catch(LeaseLostException ignored){}},1,1,TimeUnit.SECONDS);
        handler=handlers.get(queue.type(context));if(handler==null)throw new IllegalStateException("No handler for durable job type");if(context.exhausted())throw new IllegalStateException("Retries exhausted after interrupted lease");handler.handle(context);queue.succeeded(context);
    }catch(LeaseLostException lost){LOG.info("Worker stopped after losing its lease");}catch(Exception error){LOG.error("Durable job failed: {}",error.getClass().getSimpleName());if(context!=null)try{JobContext failedContext=context;JobHandler failedHandler=handler;queue.failed(context,error,exhausted->{if(failedHandler!=null)failedHandler.onFailure(failedContext,error,exhausted);});}catch(LeaseLostException ignored){}catch(RuntimeException finalization){queue.finalizationFailed(context);LOG.error("Durable resource finalization will be recovered: {}",finalization.getClass().getSimpleName());} }finally{if(heartbeat!=null)heartbeat.cancel(false);}}
    @PreDestroy void stop(){runner.shutdownNow();heartbeats.shutdownNow();}
}
