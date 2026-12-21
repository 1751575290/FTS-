package com.youzu.fts.storage;

import com.youzu.fts.common.ApiException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;

@Service
public class SourceStorage {
    public static final long MAX_UPLOAD_BYTES=50L*1024*1024;
    public record Stored(String key,String sha256,long size) {}
    private final Path root;
    public SourceStorage(@Qualifier("storageRoot") Path root) {this.root=root;}
    public Stored save(InputStream input,UUID id) throws IOException {
        Path target=output("source",id),temp=Files.createTempFile(target.getParent(),".upload-",".tmp");
        long size=0;MessageDigest digest=sha();
        try {
            try(var output=Files.newOutputStream(temp)) {
                byte[] buffer=new byte[64*1024];int read;
                while((read=input.read(buffer))!=-1) {size+=read;if(size>MAX_UPLOAD_BYTES)throw new ApiException(413,"FILE_TOO_LARGE","文件不能超过50MiB");digest.update(buffer,0,read);output.write(buffer,0,read);}
            }
            if(size==0)throw new ApiException(422,"EMPTY_FILE","文件为空");
            Files.move(temp,target,StandardCopyOption.ATOMIC_MOVE);protect(target,true);
            return new Stored(key(target),HexFormat.of().formatHex(digest.digest()),size);
        } finally {Files.deleteIfExists(temp);}
    }
    public Path output(String category,UUID id) throws IOException {
        if(!Set.of("source","feedback","exports","templates").contains(category))throw new IllegalArgumentException("Unknown storage category");
        Path parent=root.resolve(category);
        if(Files.exists(parent,LinkOption.NOFOLLOW_LINKS) && Files.isSymbolicLink(parent))throw new IOException("Storage directory cannot be a symbolic link");
        Files.createDirectories(parent);protect(parent,false);
        if(!parent.toRealPath().startsWith(root))throw new IOException("Storage path escaped root");
        return parent.resolve(id+".xlsx");
    }
    public Path load(String key) throws IOException {
        if(key==null || !key.matches("(?:source|feedback|exports|templates)/[0-9a-f-]{36}\\.xlsx"))throw new ApiException(404,"FILE_NOT_FOUND","文件不存在");
        Path path=root.resolve(key).normalize();
        if(!path.startsWith(root) || Files.isSymbolicLink(path) || Files.isSymbolicLink(path.getParent()) || !Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS) || !path.toRealPath().startsWith(root))throw new ApiException(404,"FILE_NOT_FOUND","文件不存在");
        return path;
    }
    public Path verify(String key,String expectedSha256,long expectedSize) throws IOException {
        Path path=load(key);MessageDigest digest=sha();long size=0;
        try(var input=Files.newInputStream(path)){byte[] buffer=new byte[64*1024];int count;while((count=input.read(buffer))!=-1){size+=count;if(size>MAX_UPLOAD_BYTES)throw integrity();digest.update(buffer,0,count);}}
        if(size!=expectedSize||!HexFormat.of().formatHex(digest.digest()).equals(expectedSha256))throw integrity();
        return path;
    }
    private static ApiException integrity(){return new ApiException(409,"SOURCE_INTEGRITY","原件完整性校验失败，已阻止处理，请联系管理员");}
    public String key(Path path) {if(!path.toAbsolutePath().normalize().startsWith(root))throw new IllegalArgumentException("Path outside storage");return root.relativize(path).toString().replace('\\','/');}
    public void protect(Path path,boolean immutable) throws IOException {
        if(Files.getFileStore(path).supportsFileAttributeView("posix"))Files.setPosixFilePermissions(path,PosixFilePermissions.fromString(Files.isDirectory(path)?"rwx------":immutable?"r--------":"rw-------"));
    }
    public static MessageDigest sha() {try{return MessageDigest.getInstance("SHA-256");}catch(Exception error){throw new IllegalStateException(error);}}
}
