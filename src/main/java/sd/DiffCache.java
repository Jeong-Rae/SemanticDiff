package sd;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.LinkedHashMap;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;

final class DiffCache {
    // Git identifies the old blob. Worktree content can change without changing
    // the path, file size, line counts or even the file's timestamp.
    private record Key(String path, String oldHash, ByteBuffer content) {}
    private final LinkedHashMap<Key, FutureTask<DiffResponse>> tasks = new LinkedHashMap<>(32, .75f, true);
    private static final int MAX_ENTRIES = 32;
    private static final int MAX_ROWS = 20_000;
    private static final int MAX_SOURCE_BYTES = 1024 * 1024;

    DiffResponse get(String path, String oldHash, byte[] after, Callable<DiffResponse> compute)
            throws IOException, InterruptedException {
        var key = new Key(path, oldHash, ByteBuffer.wrap(after).asReadOnlyBuffer());
        var task = shareTask(key, compute);
        // FutureTask runs only once. Never hold the cache lock during Git or AST work.
        task.run();
        try {
            var result = task.get();
            if (tooLargeToKeep(after, result)) discard(key, task);
            return result;
        } catch (ExecutionException e) {
            discard(key, task);
            if (e.getCause() instanceof IOException io) throw io;
            if (e.getCause() instanceof InterruptedException interrupted) throw interrupted;
            if (e.getCause() instanceof RuntimeException error) throw error;
            if (e.getCause() instanceof Error error) throw error;
            throw new IOException(e.getCause());
        }
    }

    private FutureTask<DiffResponse> shareTask(Key key, Callable<DiffResponse> compute) {
        synchronized (tasks) {
            var task = tasks.computeIfAbsent(key, ignored -> new FutureTask<>(compute));
            if (tasks.size() > MAX_ENTRIES) tasks.pollFirstEntry();
            return task;
        }
    }

    private static boolean tooLargeToKeep(byte[] after, DiffResponse result) {
        return after.length + (long) result.before().length() > MAX_SOURCE_BYTES
                || result.rows().size() > MAX_ROWS;
    }

    private void discard(Key key, FutureTask<DiffResponse> task) {
        synchronized (tasks) {
            tasks.remove(key, task);
        }
    }
}
