package sd;

import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import java.io.PrintStream;
import java.util.List;
import java.util.Locale;
import java.util.stream.Collectors;
import sd.DiffOptions.Level;
import sd.DiffReport.Item;
import sd.DiffReport.Span;
import sd.DiffReport.Stats;

record DiffPrinter(DiffOptions options, PrintStream out) {
    void print(DiffReport report) {
        if (options.json()) {
            printJson(report);
            return;
        }
        for (var file : report.files()) {
            switch (options.level()) {
                case NAMES -> out.println(file.path());
                case STAT -> out.println(file.path() + " | " + counts(file.stats()));
                case SUMMARY, DETAIL -> printFile(file);
            }
        }
        if (options.level() == Level.STAT) out.println(report.stats().files + " files | " + counts(report.stats()));
    }

    private void printJson(DiffReport report) {
        var gson = new GsonBuilder().serializeNulls().disableHtmlEscaping().create();
        var root = gson.toJsonTree(report).getAsJsonObject();
        if (options.level() == Level.NAMES) {
            root.getAsJsonObject("stats").keySet().retainAll(List.of("files"));
        }
        for (var element : root.getAsJsonArray("files")) {
            var file = element.getAsJsonObject();
            file.getAsJsonObject("stats").remove("files");
            switch (options.level()) {
                case NAMES -> file.keySet().retainAll(List.of("path", "oldPath", "status"));
                case STAT -> file.remove("changes");
                case SUMMARY -> {
                    for (var item : file.getAsJsonArray("changes")) {
                        stripContext(item.getAsJsonObject().get("before"));
                        stripContext(item.getAsJsonObject().get("after"));
                    }
                }
                case DETAIL -> {}
            }
        }
        out.println(gson.toJson(root));
    }

    private static void stripContext(JsonElement value) {
        if (!value.isJsonNull()) value.getAsJsonObject().keySet().retainAll(List.of("startLine", "endLine"));
    }

    private void printFile(DiffReport.File file) {
        out.println("diff --sd a/" + file.oldPath() + " b/" + file.path());
        String mode = file.mode().equals("ast") ? "semantic java" : file.mode();
        out.println(mode + " " + counts(file.stats()) + " " + file.status());
        if (file.reason() != null) out.println(file.reason());
        var parents = file.changes().stream().map(Item::parentId).collect(Collectors.toSet());
        for (var item : file.changes()) {
            String mark = switch (item.kind()) {
                case "insert" -> paint("32", "+");
                case "update" -> paint("34", "~");
                case "move" -> paint("35", parents.contains(item.id()) ? ">~" : ">");
                case "delete" -> paint("31", "-");
                default -> "=";
            };
            String title = mark + " " + item.node().toUpperCase(Locale.ROOT)
                    + (item.symbol() == null ? "" : " " + item.symbol());
            if (options.level() == Level.SUMMARY) {
                out.println(title + " " + location(item.before()) + " → " + location(item.after()));
            } else if (item.parentId() == null) {
                out.println("@@ " + title + " -" + range(item.before()) + " +" + range(item.after()) + " @@");
                snippet(item.before(), item.after());
            }
        }
    }

    private static String counts(Stats s) {
        return "+" + s.insert + " ~" + s.update + " >" + s.move + " -" + s.delete
                + (s.format == 0 ? "" : " =" + s.format);
    }

    private static String location(Span s) {
        return s == null ? "-" : "L" + s.startLine();
    }

    private static String range(Span s) {
        return s == null ? "0,0" : s.startLine() + "," + (s.endLine() - s.startLine() + 1);
    }

    private void snippet(Span before, Span after) {
        var context = after == null ? before : after;
        if (context == null) return;
        printLines(" ", context.lines().subList(0, context.startLine() - context.contextStartLine()));
        var left = body(before);
        var right = body(after);
        int prefix = 0, suffix = 0;
        int shorter = Math.min(left.size(), right.size());
        while (prefix < shorter && left.get(prefix).equals(right.get(prefix))) prefix++;
        while (suffix < shorter - prefix &&
                left.get(left.size() - suffix - 1).equals(right.get(right.size() - suffix - 1))) suffix++;
        printLines(" ", left.subList(0, prefix));
        printLines("-", left.subList(prefix, left.size() - suffix));
        printLines("+", right.subList(prefix, right.size() - suffix));
        printLines(" ", right.subList(right.size() - suffix, right.size()));
        printLines(" ", context.lines().subList(context.endLine() - context.contextStartLine() + 1, context.lines().size()));
    }

    private static List<String> body(Span s) {
        return s == null ? List.of() : s.lines().subList(s.startLine() - s.contextStartLine(),
                s.endLine() - s.contextStartLine() + 1);
    }

    private void printLines(String sign, List<String> lines) {
        for (String line : lines) {
            String value = sign + line;
            out.println(sign.equals(" ") ? value : paint(sign.equals("+") ? "32" : "31", value));
        }
    }

    private String paint(String code, String value) {
        return options.color() ? "\033[" + code + "m" + value + "\033[0m" : value;
    }
}
