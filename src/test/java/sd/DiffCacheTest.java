package sd;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

class DiffCacheTest {
    @Test
    void reusesEqualContentAndInvalidatesEitherSide() throws Exception {
        var cache = new DiffCache();
        var original = DiffResponse.unavailable("original");
        var changed = DiffResponse.unavailable("changed");
        cache.get("A.java", "a", new byte[]{1}, () -> original);
        assertThat(cache.get("A.java", "a", new byte[]{1}, () -> changed)).isSameAs(original);
        assertThat(cache.get("A.java", "a", new byte[]{2}, () -> changed)).isSameAs(changed);
        assertThat(cache.get("A.java", "b", new byte[]{1}, () -> changed)).isSameAs(changed);
    }

    @Test
    void sharesRunningAnalysisAndRetriesFailures() throws Exception {
        var cache = new DiffCache();
        var started = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var result = DiffResponse.unavailable("done");
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = pool.submit(() -> cache.get("A", "a", new byte[0], () -> {
                started.countDown();
                release.await(5, TimeUnit.SECONDS);
                return result;
            }));
            assertThat(started.await(5, TimeUnit.SECONDS)).isTrue();
            var next = pool.submit(() -> cache.get("A", "a", new byte[0], () -> {
                throw new AssertionError("duplicate analysis");
            }));
            release.countDown();
            assertThat(next.get()).isSameAs(first.get());
        }
        assertThatThrownBy(() -> cache.get("B", "b", new byte[0], () -> {
            throw new IOException();
        })).isInstanceOf(IOException.class);
        assertThat(cache.get("B", "b", new byte[0], () -> result)).isSameAs(result);
    }
}
