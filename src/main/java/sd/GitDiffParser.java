package sd;

import static java.nio.charset.StandardCharsets.UTF_8;

import java.util.ArrayList;
import java.util.Base64;
import java.util.List;

// With --raw --numstat -z, Git writes all paths first, then counts in the same order.
final class GitDiffParser {
    private final String[] fields;
    private int cursor;

    private GitDiffParser(byte[] output) {
        fields = new String(output, UTF_8).split("\0");
    }

    static List<GitChange> parse(byte[] output) {
        return new GitDiffParser(output).readChanges();
    }

    private List<GitChange> readChanges() {
        var paths = new ArrayList<RawChange>();
        while (cursor < fields.length && fields[cursor].startsWith(":")) {
            paths.add(readPath());
        }
        var changes = new ArrayList<GitChange>();
        for (var path : paths) {
            String[] counts = fields[cursor++].split("\t", 3);
            if (counts[2].isEmpty()) cursor += 2; // rename/copy repeats both paths
            changes.add(path.withCounts(count(counts[0]), count(counts[1])));
        }
        return changes;
    }

    private RawChange readPath() {
        String header = fields[cursor++];
        String[] meta = header.substring(1).split(" ");
        String status = header.startsWith("::") ? "U" : meta[4].substring(0, 1);
        String oldPath = fields[cursor++];
        String path = header.matches(".* [RC][0-9]+") ? fields[cursor++] : oldPath;
        return new RawChange(status, oldPath, path, meta[0], meta[1], meta[2], meta[3]);
    }

    private static int count(String value) {
        return value.equals("-") ? 0 : Integer.parseInt(value);
    }

    private record RawChange(String status, String oldPath, String path,
                             String oldMode, String mode, String oldHash, String hash) {
        GitChange withCounts(int added, int deleted) {
            String id = Base64.getUrlEncoder().withoutPadding().encodeToString((status + path).getBytes(UTF_8));
            var file = new FileResponse(id, path, oldPath, status, added, deleted);
            return new GitChange(file, oldMode, mode, oldHash, hash);
        }
    }
}
