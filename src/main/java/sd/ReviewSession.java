package sd;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

final class ReviewSession {
    private static final int WARMUP_LIMIT = 16;
    private final GitRepository repository;
    private final DiffCache cache = new DiffCache();
    private final Map<ComparisonBase, Listing> workingListings = new ConcurrentHashMap<>();
    private volatile Listing commitListing;

    ReviewSession(GitRepository repository) {
        this.repository = repository;
    }

    FilesResponse listFiles(ComparisonBase base) throws IOException, InterruptedException {
        String branch = repository.branch();
        var changes = repository.changes(base);
        var listing = Listing.index(base, changes);
        if (base.commit() == null) workingListings.put(base, listing);
        else commitListing = listing;
        var files = changes.stream().map(GitChange::file).toList();
        return new FilesResponse(repository.name(), branch, files, listing.token());
    }

    DiffResponse openFile(ComparisonBase base, String id, String token) throws IOException, InterruptedException {
        var change = findChange(base, id, token);
        if (change == null) throw new IllegalArgumentException("변경 목록을 새로 고쳐 주세요.");
        return compare(base, change);
    }

    private GitChange findChange(ComparisonBase base, String id, String token) throws IOException, InterruptedException {
        var current = base.commit() == null ? workingListings.get(base) : commitListing;
        if (current != null && current.base().equals(base) && current.token().equals(token)) {
            return current.byId().get(id);
        }
        // A second tab may have refreshed the listing since this link was opened.
        return repository.changes(base).stream().filter(change -> change.id().equals(id)).findFirst().orElse(null);
    }

    void warmUp() {
        try {
            var changes = repository.changes(ComparisonBase.WORK);
            for (var change : changes.stream().limit(WARMUP_LIMIT).toList()) {
                prefetch(change);
            }
        } catch (IOException ignored) {
            // Listing errors are reported by the next explicit request.
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private void prefetch(GitChange change) throws InterruptedException {
        try {
            compare(ComparisonBase.WORK, change);
        } catch (IOException | RuntimeException ignored) {
            // A disappearing file must not stop the rest of the queue.
        }
    }

    private DiffResponse compare(ComparisonBase base, GitChange change) throws IOException, InterruptedException {
        if (change.isConflict()) return DiffResponse.unavailable("병합 충돌을 해결한 뒤 비교할 수 있습니다.");
        if (change.isSubmodule()) return DiffResponse.unavailable("서브모듈 변경입니다.");
        var after = repository.after(base, change);
        return cache.get(change.path(), change.oldHash(), after,
                () -> SourceDiff.compare(change.path(), repository.before(change), after));
    }

    private record Listing(ComparisonBase base, String token, Map<String, GitChange> byId) {
        static Listing index(ComparisonBase base, List<GitChange> changes) {
            var byId = changes.stream().collect(Collectors.toMap(GitChange::id, change -> change, (a, b) -> a));
            return new Listing(base, UUID.randomUUID().toString(), byId);
        }
    }
}
